package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

const appVersion = "1.4.0"

type HubConfig struct {
	TenantID    string `json:"tenantId"`
	CompanyName string `json:"companyName"`
	Token       string `json:"token"`
	Port        int    `json:"port"`
	HTTPSPort   int    `json:"httpsPort"`
	PairedAt    string `json:"pairedAt,omitempty"`
}

type SnapshotData struct {
	ServiceOrders []map[string]any `json:"serviceOrders"`
	Customers     []map[string]any `json:"customers"`
	Payments      []map[string]any `json:"payments"`
	CashRegisters []map[string]any `json:"cashRegisters"`
}

type MutationEvent struct {
	Revision       int            `json:"revision"`
	Mutation       map[string]any `json:"mutation"`
	EntitySnapshot map[string]any `json:"entitySnapshot,omitempty"`
	TerminalID     string         `json:"terminalId"`
	TerminalLabel  string         `json:"terminalLabel"`
	ReceivedAt     string         `json:"receivedAt"`
}

type HubState struct {
	TenantID          string          `json:"tenantId"`
	CompanyName       string          `json:"companyName"`
	Revision          int             `json:"revision"`
	LastOrderYear     int             `json:"lastOrderYear"`
	LastOrderSequence int             `json:"lastOrderSequence"`
	UpdatedAt         string          `json:"updatedAt"`
	SeenMutationIDs   []string        `json:"seenMutationIds"`
	RecentMutations   []MutationEvent `json:"recentMutations"`
	Snapshot          SnapshotData    `json:"snapshot"`
}

type sseClient struct {
	id            string
	terminalID    string
	terminalLabel string
	connectedAt   string
	ch            chan string
}

type HubServer struct {
	mu                        sync.RWMutex
	dataDir                   string
	config                    HubConfig
	state                     HubState
	seenSet                   map[string]struct{}
	clientsMu                 sync.RWMutex
	clients                   map[string]*sseClient
	ticketsMu                 sync.Mutex
	streamTickets             map[string]time.Time
	startedAt                 time.Time
	httpsReady                bool
	serviceMode               bool
	allowLoopbackPrintForTest bool
	onConfigChanged           func()
}

func (h *HubServer) setOnConfigChanged(cb func()) {
	h.mu.Lock()
	h.onConfigChanged = cb
	h.mu.Unlock()
}

func (h *HubServer) notifyConfigChanged() {
	h.mu.RLock()
	cb := h.onConfigChanged
	h.mu.RUnlock()
	if cb != nil {
		cb()
	}
}

func (h *HubServer) localPort() int {
	h.mu.RLock()
	p := h.config.Port
	h.mu.RUnlock()
	if p <= 0 {
		return 4321
	}
	return p
}

func (h *HubServer) recommendedLanURL() string {
	h.mu.RLock()
	cfg := h.config
	httpsReady := h.httpsReady
	h.mu.RUnlock()

	ips := getLanIPv4Addresses()
	if len(ips) > 0 {
		if httpsReady {
			return fmt.Sprintf("https://%s:%d", ips[0], cfg.HTTPSPort)
		}
		return fmt.Sprintf("http://%s:%d", ips[0], cfg.Port)
	}
	return fmt.Sprintf("http://localhost:%d", cfg.Port)
}

func (h *HubServer) trayStatusLine() string {
	h.mu.RLock()
	cfg := h.config
	h.mu.RUnlock()

	if strings.TrimSpace(cfg.Token) != "" {
		comp := strings.TrimSpace(cfg.CompanyName)
		if comp == "" {
			comp = "Empresa configurada"
		}
		return fmt.Sprintf("Agil OS Hub v%s — Pareado (%s)", appVersion, comp)
	}
	return fmt.Sprintf("Agil OS Hub v%s — Aguardando pareamento", appVersion)
}

func (h *HubServer) trayTooltip() string {
	line := h.trayStatusLine()
	if len(line) > 120 {
		return line[:117] + "..."
	}
	return line
}

func isDirWritable(dir string) bool {
	clean := strings.TrimSpace(dir)
	if clean == "" {
		return false
	}
	if err := os.MkdirAll(clean, 0o755); err != nil {
		return false
	}
	probe := filepath.Join(clean, ".agilos-write-check.tmp")
	if err := os.WriteFile(probe, []byte("ok"), 0o600); err != nil {
		return false
	}
	_ = os.Remove(probe)
	return true
}

func resolveDataDir(goos string, envLookup func(string) string, isWritable func(string) bool) string {
	if env := strings.TrimSpace(envLookup("AGILOS_HUB_DATA_DIR")); env != "" {
		return env
	}
	if goos == "windows" {
		programData := strings.TrimSpace(envLookup("PROGRAMDATA"))
		if programData == "" {
			programData = strings.TrimSpace(envLookup("ALLUSERSPROFILE"))
		}
		if programData != "" {
			candidate := filepath.Join(programData, "AgilOS-Hub")
			if isWritable == nil || isWritable(candidate) {
				return candidate
			}
		}
		if localAppData := strings.TrimSpace(envLookup("LOCALAPPDATA")); localAppData != "" {
			return filepath.Join(localAppData, "AgilOS-Hub")
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "."
	}
	return filepath.Join(home, ".agilos-hub")
}

func defaultDataDir() string {
	return resolveDataDir(runtime.GOOS, os.Getenv, isDirWritable)
}

func migrateLegacyDataDir(legacyDir, targetDir string) (int, error) {
	legacyClean := strings.TrimSpace(legacyDir)
	targetClean := strings.TrimSpace(targetDir)
	if legacyClean == "" || targetClean == "" {
		return 0, nil
	}
	if strings.EqualFold(filepath.Clean(legacyClean), filepath.Clean(targetClean)) {
		return 0, nil
	}

	targetCfg := filepath.Join(targetClean, "hub-config.json")
	if _, err := os.Stat(targetCfg); err == nil {
		return 0, nil
	}
	legacyCfg := filepath.Join(legacyClean, "hub-config.json")
	if _, err := os.Stat(legacyCfg); err != nil {
		return 0, nil
	}

	if err := os.MkdirAll(targetClean, 0o755); err != nil {
		return 0, err
	}

	files := []string{
		"hub-config.json",
		"hub-data.json",
		"hub-mutations.ndjson",
		"hub-cert.pem",
		"hub-key.pem",
	}

	migrated := 0
	for _, name := range files {
		src := filepath.Join(legacyClean, name)
		dst := filepath.Join(targetClean, name)
		if _, err := os.Stat(dst); err == nil {
			continue
		}
		raw, err := os.ReadFile(src)
		if err != nil {
			continue
		}
		if err := writeFileAtomic(dst, raw); err != nil {
			return migrated, err
		}
		migrated++
	}
	return migrated, nil
}

func getEnvInt(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v <= 0 {
		return fallback
	}
	return v
}

func getLanIPv4Addresses() []string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	seen := make(map[string]bool)
	var ips []string
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			var ip net.IP
			switch v := addr.(type) {
			case *net.IPNet:
				ip = v.IP
			case *net.IPAddr:
				ip = v.IP
			}
			if ip == nil || ip.IsLoopback() {
				continue
			}
			v4 := ip.To4()
			if v4 == nil {
				continue
			}
			s := v4.String()
			if !seen[s] {
				seen[s] = true
				ips = append(ips, s)
			}
		}
	}
	return ips
}

func newHubServer(dataDir string) (*HubServer, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, err
	}

	h := &HubServer{
		dataDir:       dataDir,
		seenSet:       make(map[string]struct{}),
		clients:       make(map[string]*sseClient),
		streamTickets: make(map[string]time.Time),
		startedAt:     time.Now(),
	}

	h.loadConfig()
	h.loadState()
	return h, nil
}

func (h *HubServer) configPath() string {
	return filepath.Join(h.dataDir, "hub-config.json")
}

func (h *HubServer) statePath() string {
	return filepath.Join(h.dataDir, "hub-data.json")
}

func (h *HubServer) mutationLogPath() string {
	return filepath.Join(h.dataDir, "hub-mutations.ndjson")
}

func (h *HubServer) loadConfig() {
	cfg := HubConfig{
		CompanyName: "Agil OS",
		Port:        4321,
		HTTPSPort:   4322,
	}
	if raw, err := os.ReadFile(h.configPath()); err == nil {
		_ = json.Unmarshal(raw, &cfg)
	}
	if cfg.Port <= 0 {
		cfg.Port = 4321
	}
	if cfg.HTTPSPort <= 0 {
		cfg.HTTPSPort = cfg.Port + 1
	}
	if envPort := getEnvInt("AGILOS_HUB_PORT", 0); envPort > 0 {
		cfg.Port = envPort
	}
	if envHTTPS := getEnvInt("AGILOS_HUB_HTTPS_PORT", 0); envHTTPS > 0 {
		cfg.HTTPSPort = envHTTPS
	}
	if envTok := strings.TrimSpace(os.Getenv("AGILOS_HUB_TOKEN")); envTok != "" {
		cfg.Token = envTok
	}
	h.config = cfg
}

func writeFileAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (h *HubServer) saveConfigLocked() error {
	raw, err := json.MarshalIndent(h.config, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(h.configPath(), raw)
}

func defaultSnapshot() SnapshotData {
	return SnapshotData{
		ServiceOrders: []map[string]any{},
		Customers:     []map[string]any{},
		Payments:      []map[string]any{},
		CashRegisters: []map[string]any{},
	}
}

func (h *HubServer) loadState() {
	st := HubState{
		TenantID:      h.config.TenantID,
		CompanyName:   h.config.CompanyName,
		LastOrderYear: time.Now().Year(),
		Snapshot:      defaultSnapshot(),
	}
	if raw, err := os.ReadFile(h.statePath()); err == nil {
		if err := json.Unmarshal(raw, &st); err == nil {
			if st.Snapshot.ServiceOrders == nil {
				st.Snapshot.ServiceOrders = []map[string]any{}
			}
			if st.Snapshot.Customers == nil {
				st.Snapshot.Customers = []map[string]any{}
			}
			if st.Snapshot.Payments == nil {
				st.Snapshot.Payments = []map[string]any{}
			}
			if st.Snapshot.CashRegisters == nil {
				st.Snapshot.CashRegisters = []map[string]any{}
			}
		}
	}
	for _, id := range st.SeenMutationIDs {
		h.seenSet[id] = struct{}{}
	}
	h.state = st
}

func (h *HubServer) saveStateLocked() error {
	h.state.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	ids := make([]string, 0, len(h.seenSet))
	for id := range h.seenSet {
		ids = append(ids, id)
	}
	if len(ids) > 1000 {
		ids = ids[len(ids)-1000:]
	}
	h.state.SeenMutationIDs = ids

	raw, err := json.MarshalIndent(h.state, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(h.statePath(), raw)
}

func (h *HubServer) appendMutationLog(ev MutationEvent) {
	line, err := json.Marshal(ev)
	if err != nil {
		return
	}
	f, err := os.OpenFile(h.mutationLogPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = f.Write(append(line, '\n'))
}

func certCoversAllIPs(cert *x509.Certificate, requiredIPs []string) bool {
	if cert == nil {
		return false
	}
	if time.Now().After(cert.NotAfter.Add(-7 * 24 * time.Hour)) {
		return false
	}
	present := make(map[string]bool, len(cert.IPAddresses)+1)
	for _, ip := range cert.IPAddresses {
		if v4 := ip.To4(); v4 != nil {
			present[v4.String()] = true
		} else {
			present[ip.String()] = true
		}
	}
	if !present["127.0.0.1"] {
		return false
	}
	for _, req := range requiredIPs {
		if req != "" && !present[req] {
			return false
		}
	}
	return true
}

func ensureSelfSignedCert(dataDir string) (tls.Certificate, error) {
	return ensureSelfSignedCertWithIPs(dataDir, getLanIPv4Addresses())
}

func ensureSelfSignedCertWithIPs(dataDir string, lanIPs []string) (tls.Certificate, error) {
	keyPath := filepath.Join(dataDir, "hub-key.pem")
	certPath := filepath.Join(dataDir, "hub-cert.pem")

	if _, err := os.Stat(keyPath); err == nil {
		if _, err2 := os.Stat(certPath); err2 == nil {
			if cert, errLoad := tls.LoadX509KeyPair(certPath, keyPath); errLoad == nil && len(cert.Certificate) > 0 {
				if leaf, errParse := x509.ParseCertificate(cert.Certificate[0]); errParse == nil && certCoversAllIPs(leaf, lanIPs) {
					return cert, nil
				}
			}
		}
	}

	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return tls.Certificate{}, err
	}

	serialLimit := new(big.Int).Lsh(big.NewInt(1), 96)
	serial, err := rand.Int(rand.Reader, serialLimit)
	if err != nil {
		return tls.Certificate{}, err
	}

	ipAddrs := []net.IP{net.ParseIP("127.0.0.1")}
	for _, s := range lanIPs {
		if parsed := net.ParseIP(s); parsed != nil {
			ipAddrs = append(ipAddrs, parsed)
		}
	}

	tmpl := x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   "Agil OS LAN Hub",
			Organization: []string{"Agil OS"},
		},
		NotBefore:             time.Now().Add(-24 * time.Hour),
		NotAfter:              time.Now().Add(820 * 24 * time.Hour),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		IsCA:                  false,
		DNSNames:              []string{"localhost"},
		IPAddresses:           ipAddrs,
	}

	derBytes, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		return tls.Certificate{}, err
	}

	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: derBytes})
	keyDER, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		return tls.Certificate{}, err
	}
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER})

	_ = writeFileAtomic(keyPath, keyPEM)
	_ = writeFileAtomic(certPath, certPEM)

	return tls.X509KeyPair(certPEM, keyPEM)
}

type dynamicCertManager struct {
	mu        sync.Mutex
	dataDir   string
	cert      *tls.Certificate
	leaf      *x509.Certificate
	lastCheck time.Time
	getIPs    func() []string
}

func newDynamicCertManager(dataDir string) (*dynamicCertManager, error) {
	return newDynamicCertManagerWithIPs(dataDir, getLanIPv4Addresses)
}

func newDynamicCertManagerWithIPs(dataDir string, getIPs func() []string) (*dynamicCertManager, error) {
	if getIPs == nil {
		getIPs = getLanIPv4Addresses
	}
	initialIPs := getIPs()
	cert, err := ensureSelfSignedCertWithIPs(dataDir, initialIPs)
	if err != nil {
		return nil, err
	}
	var leaf *x509.Certificate
	if len(cert.Certificate) > 0 {
		leaf, _ = x509.ParseCertificate(cert.Certificate[0])
	}
	certCopy := cert
	return &dynamicCertManager{
		dataDir:   dataDir,
		cert:      &certCopy,
		leaf:      leaf,
		lastCheck: time.Now(),
		getIPs:    getIPs,
	}, nil
}

func (m *dynamicCertManager) GetCertificate(_ *tls.ClientHelloInfo) (*tls.Certificate, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.cert != nil && time.Since(m.lastCheck) < 15*time.Second {
		return m.cert, nil
	}

	lanIPs := m.getIPs()
	if m.cert != nil && m.leaf != nil && certCoversAllIPs(m.leaf, lanIPs) {
		m.lastCheck = time.Now()
		return m.cert, nil
	}

	refreshed, err := ensureSelfSignedCertWithIPs(m.dataDir, lanIPs)
	if err != nil {
		if m.cert != nil {
			return m.cert, nil
		}
		return nil, err
	}
	var leaf *x509.Certificate
	if len(refreshed.Certificate) > 0 {
		leaf, _ = x509.ParseCertificate(refreshed.Certificate[0])
	}
	certCopy := refreshed
	m.cert = &certCopy
	m.leaf = leaf
	m.lastCheck = time.Now()
	log.Printf("[Hub LAN] Certificado HTTPS atualizado para IPs da rede: %v", lanIPs)
	return m.cert, nil
}

func constantTimeEqual(a, b string) bool {
	if a == "" || b == "" || len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func (h *HubServer) isAllowedOrigin(origin string) bool {
	clean := strings.TrimSpace(origin)
	if clean == "" {
		return false
	}

	h.mu.RLock()
	port := h.config.Port
	httpsPort := h.config.HTTPSPort
	h.mu.RUnlock()
	if port <= 0 {
		port = 4321
	}
	if httpsPort <= 0 {
		httpsPort = port + 1
	}

	allowed := map[string]bool{
		"https://agilos.supremeapps.com.br":         true,
		"http://localhost:3000":                     true,
		"http://127.0.0.1:3000":                     true,
		fmt.Sprintf("http://localhost:%d", port):    true,
		fmt.Sprintf("http://127.0.0.1:%d", port):    true,
		fmt.Sprintf("https://localhost:%d", httpsPort): true,
		fmt.Sprintf("https://127.0.0.1:%d", httpsPort): true,
	}

	if extra := strings.TrimSpace(os.Getenv("AGILOS_HUB_ALLOWED_ORIGINS")); extra != "" {
		for _, item := range strings.Split(extra, ",") {
			candidate := strings.TrimSpace(item)
			if candidate == "*" || candidate == "" {
				continue
			}
			if strings.HasPrefix(candidate, "https://") || strings.HasPrefix(candidate, "http://") {
				allowed[candidate] = true
			}
		}
	}

	return allowed[clean]
}

func (h *HubServer) setCORSHeaders(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Vary", "Origin")
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin != "" && h.isAllowedOrigin(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-AgilOS-Token, X-AgilOS-Role, Authorization")
		w.Header().Set("Access-Control-Allow-Private-Network", "true")
	}
}

func (h *HubServer) sendJSON(w http.ResponseWriter, r *http.Request, status int, payload any) {
	h.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func extractToken(r *http.Request) string {
	if hdr := strings.TrimSpace(r.Header.Get("X-AgilOS-Token")); hdr != "" {
		return hdr
	}
	return strings.TrimSpace(r.URL.Query().Get("token"))
}

func isLoopbackRemote(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	host = strings.Trim(host, "[]")
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func upsertByID(list []map[string]any, incoming map[string]any) []map[string]any {
	idVal, _ := incoming["id"].(string)
	if idVal == "" {
		return list
	}
	for i, existing := range list {
		if curID, _ := existing["id"].(string); curID == idVal {
			merged := make(map[string]any, len(existing)+len(incoming))
			for k, v := range existing {
				merged[k] = v
			}
			for k, v := range incoming {
				merged[k] = v
			}
			next := make([]map[string]any, len(list))
			copy(next, list)
			next[i] = merged
			return next
		}
	}
	return append([]map[string]any{incoming}, list...)
}

func toInt(v any) int {
	switch t := v.(type) {
	case float64:
		return int(t)
	case int:
		return t
	case int64:
		return int(t)
	case json.Number:
		n, _ := t.Int64()
		return int(n)
	}
	return 0
}

func (h *HubServer) applyMutationLocked(mutation map[string]any, entitySnapshot map[string]any) {
	if entitySnapshot != nil {
		if so, ok := entitySnapshot["serviceOrder"].(map[string]any); ok {
			h.state.Snapshot.ServiceOrders = upsertByID(h.state.Snapshot.ServiceOrders, so)
			seq := toInt(so["order_sequence"])
			yr := toInt(so["order_year"])
			if yr == 0 {
				yr = time.Now().Year()
			}
			if yr > h.state.LastOrderYear {
				h.state.LastOrderYear = yr
				h.state.LastOrderSequence = seq
			} else if yr == h.state.LastOrderYear && seq > h.state.LastOrderSequence {
				h.state.LastOrderSequence = seq
			}
		}
		if cust, ok := entitySnapshot["customer"].(map[string]any); ok {
			h.state.Snapshot.Customers = upsertByID(h.state.Snapshot.Customers, cust)
		}
		if pay, ok := entitySnapshot["payment"].(map[string]any); ok {
			h.state.Snapshot.Payments = upsertByID(h.state.Snapshot.Payments, pay)
		}
		if reg, ok := entitySnapshot["cashRegister"].(map[string]any); ok {
			h.state.Snapshot.CashRegisters = upsertByID(h.state.Snapshot.CashRegisters, reg)
		}
	}

	table, _ := mutation["table"].(string)
	action, _ := mutation["action"].(string)
	matchVal, _ := mutation["matchValue"].(string)
	payload, _ := mutation["payload"].(map[string]any)

	switch table {
	case "service_orders":
		if action == "INSERT" && payload != nil {
			h.state.Snapshot.ServiceOrders = upsertByID(h.state.Snapshot.ServiceOrders, payload)
		} else if action == "UPDATE" && matchVal != "" && payload != nil {
			for i, ord := range h.state.Snapshot.ServiceOrders {
				if id, _ := ord["id"].(string); id == matchVal {
					if curTenant, _ := ord["tenant_id"].(string); curTenant != "" && h.config.TenantID != "" && curTenant != h.config.TenantID {
						return
					}
					for k, v := range payload {
						h.state.Snapshot.ServiceOrders[i][k] = v
					}
					break
				}
			}
		} else if action == "DELETE" && matchVal != "" {
			filtered := make([]map[string]any, 0, len(h.state.Snapshot.ServiceOrders))
			for _, ord := range h.state.Snapshot.ServiceOrders {
				id, _ := ord["id"].(string)
				curTenant, _ := ord["tenant_id"].(string)
				if id == matchVal && (curTenant == "" || h.config.TenantID == "" || curTenant == h.config.TenantID) {
					continue
				}
				filtered = append(filtered, ord)
			}
			h.state.Snapshot.ServiceOrders = filtered
		}
	case "service_order_items":
		if action == "UPDATE" && matchVal != "" && payload != nil {
			for _, ord := range h.state.Snapshot.ServiceOrders {
				if curTenant, _ := ord["tenant_id"].(string); curTenant != "" && h.config.TenantID != "" && curTenant != h.config.TenantID {
					continue
				}
				items, ok := ord["items"].([]any)
				if !ok {
					continue
				}
				for _, rawIt := range items {
					it, ok := rawIt.(map[string]any)
					if !ok {
						continue
					}
					if id, _ := it["id"].(string); id == matchVal {
						for k, v := range payload {
							it[k] = v
						}
						return
					}
				}
			}
		}
	case "customers":
		if action == "INSERT" && payload != nil {
			h.state.Snapshot.Customers = upsertByID(h.state.Snapshot.Customers, payload)
		} else if action == "UPDATE" && matchVal != "" && payload != nil {
			for i, c := range h.state.Snapshot.Customers {
				if id, _ := c["id"].(string); id == matchVal {
					if curTenant, _ := c["tenant_id"].(string); curTenant != "" && h.config.TenantID != "" && curTenant != h.config.TenantID {
						return
					}
					for k, v := range payload {
						h.state.Snapshot.Customers[i][k] = v
					}
					break
				}
			}
		}
	case "payments":
		if action == "INSERT" && payload != nil {
			h.state.Snapshot.Payments = upsertByID(h.state.Snapshot.Payments, payload)
		}
	case "cash_registers":
		if action == "INSERT" && payload != nil {
			if _, ok := payload["movements"]; !ok {
				payload["movements"] = []any{}
			}
			h.state.Snapshot.CashRegisters = upsertByID(h.state.Snapshot.CashRegisters, payload)
		} else if action == "UPDATE" && matchVal != "" && payload != nil {
			for i, r := range h.state.Snapshot.CashRegisters {
				if id, _ := r["id"].(string); id == matchVal {
					if curTenant, _ := r["tenant_id"].(string); curTenant != "" && h.config.TenantID != "" && curTenant != h.config.TenantID {
						return
					}
					for k, v := range payload {
						h.state.Snapshot.CashRegisters[i][k] = v
					}
					break
				}
			}
		}
	case "cash_register_movements":
		if action == "INSERT" && payload != nil {
			regID, _ := payload["register_id"].(string)
			for i, r := range h.state.Snapshot.CashRegisters {
				if id, _ := r["id"].(string); id == regID {
					if curTenant, _ := r["tenant_id"].(string); curTenant != "" && h.config.TenantID != "" && curTenant != h.config.TenantID {
						return
					}
					movs, _ := r["movements"].([]any)
					h.state.Snapshot.CashRegisters[i]["movements"] = append(movs, payload)
					break
				}
			}
		}
	}
}

func (h *HubServer) broadcastEvent(eventName string, payload any) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	msg := fmt.Sprintf("event: %s\ndata: %s\n\n", eventName, string(raw))

	h.clientsMu.RLock()
	defer h.clientsMu.RUnlock()
	for _, c := range h.clients {
		select {
		case c.ch <- msg:
		default:
		}
	}
}

func (h *HubServer) listConnectedClients() []map[string]string {
	h.clientsMu.RLock()
	defer h.clientsMu.RUnlock()
	out := make([]map[string]string, 0, len(h.clients))
	for _, c := range h.clients {
		out = append(out, map[string]string{
			"terminalId":    c.terminalID,
			"terminalLabel": c.terminalLabel,
			"connectedAt":   c.connectedAt,
		})
	}
	return out
}

func (h *HubServer) checkAuthorized(r *http.Request) (bool, string) {
	h.mu.RLock()
	expected := strings.TrimSpace(h.config.Token)
	h.mu.RUnlock()

	if expected == "" {
		return false, "Hub Local ainda nao foi pareado. Abra Empresa > Sincronizacao no navegador deste PC e clique em Parear Hub Local."
	}
	if !constantTimeEqual(extractToken(r), expected) {
		return false, "Token invalido ou ausente."
	}
	return true, ""
}

func readJSONBody(r *http.Request, limit int64) (map[string]any, error) {
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, limit))
	if err != nil {
		return nil, err
	}
	if len(strings.TrimSpace(string(body))) == 0 {
		return map[string]any{}, nil
	}
	var parsed map[string]any
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	return parsed, nil
}

func (h *HubServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" && !h.isAllowedOrigin(origin) {
		h.sendJSON(w, r, http.StatusForbidden, map[string]any{"ok": false, "error": "Origem nao autorizada"})
		return
	}

	if r.Method == http.MethodOptions {
		h.setCORSHeaders(w, r)
		w.WriteHeader(http.StatusNoContent)
		return
	}

	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/":
		h.handleStatusPage(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/api/health":
		h.handleHealth(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/pair":
		h.handlePair(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/config":
		h.handleConfig(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/api/sync/state":
		h.handleGetState(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/sync/snapshot":
		h.handlePostSnapshot(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/sync/reserve-order-number":
		h.handleReserveOrderNumber(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/sync/mutate":
		h.handleMutate(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/sync/stream-ticket":
		h.handleStreamTicket(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/api/sync/stream":
		h.handleStream(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/api/printers":
		h.handleListPrinters(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/print":
		h.handlePrint(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/print/test":
		h.handlePrintTest(w, r)
	default:
		h.sendJSON(w, r, http.StatusNotFound, map[string]any{"ok": false, "error": "Endpoint nao encontrado"})
	}
}

func (h *HubServer) issueStreamTicket() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	ticket := hex.EncodeToString(raw)
	now := time.Now()
	h.ticketsMu.Lock()
	for k, exp := range h.streamTickets {
		if now.After(exp) {
			delete(h.streamTickets, k)
		}
	}
	h.streamTickets[ticket] = now.Add(60 * time.Second)
	h.ticketsMu.Unlock()
	return ticket, nil
}

func (h *HubServer) consumeStreamTicket(ticket string) bool {
	clean := strings.TrimSpace(ticket)
	if clean == "" {
		return false
	}
	now := time.Now()
	h.ticketsMu.Lock()
	defer h.ticketsMu.Unlock()
	exp, ok := h.streamTickets[clean]
	if ok {
		delete(h.streamTickets, clean)
		return !now.After(exp)
	}
	return false
}

func (h *HubServer) validateTenantIDValue(val any) bool {
	h.mu.RLock()
	configuredTenant := strings.TrimSpace(h.config.TenantID)
	h.mu.RUnlock()
	if configuredTenant == "" {
		return true
	}
	s, ok := val.(string)
	if !ok || strings.TrimSpace(s) == "" {
		return true
	}
	return strings.TrimSpace(s) == configuredTenant
}

func (h *HubServer) handleStatusPage(w http.ResponseWriter, r *http.Request) {
	isLocal := isLoopbackRemote(r.RemoteAddr)
	if !isLocal {
		if ok, _ := h.checkAuthorized(r); !ok {
			h.setCORSHeaders(w, r)
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = fmt.Fprintf(w, `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Agil OS Hub Local</title></head><body style="font-family:system-ui,sans-serif;background:#0b0f19;color:#e2e8f0;padding:32px;max-width:560px;margin:auto"><h2>Agil OS Hub Local</h2><p>Autenticacao necessaria para visualizar o painel remoto. Acesse pelo computador servidor (localhost) ou forneca o header <code>X-AgilOS-Token</code>.</p></body></html>`)
			return
		}
	}

	h.mu.RLock()
	cfg := h.config
	st := h.state
	httpsReady := h.httpsReady
	serviceMode := h.serviceMode
	h.mu.RUnlock()

	ips := getLanIPv4Addresses()
	clients := h.listConnectedClients()
	paired := strings.TrimSpace(cfg.Token) != ""

	var ipHtml strings.Builder
	ipHtml.WriteString(fmt.Sprintf("<li>Este computador (HTTP): <code>http://localhost:%d</code></li>", cfg.Port))
	for _, ip := range ips {
		if httpsReady {
			escapedURL := html.EscapeString(fmt.Sprintf("https://%s:%d", ip, cfg.HTTPSPort))
			ipHtml.WriteString(fmt.Sprintf(`<li>Outros PCs na rede (HTTPS): <code>%s</code> <button type="button" class="btn-mini" onclick="copyText('%s', this)">Copiar</button></li>`, escapedURL, escapedURL))
		} else {
			escapedURL := html.EscapeString(fmt.Sprintf("http://%s:%d", ip, cfg.Port))
			ipHtml.WriteString(fmt.Sprintf(`<li>Outros PCs na rede (HTTP): <code>%s</code> <button type="button" class="btn-mini" onclick="copyText('%s', this)">Copiar</button></li>`, escapedURL, escapedURL))
		}
	}

	var clientsHtml strings.Builder
	if len(clients) == 0 {
		clientsHtml.WriteString("<li>Nenhum navegador conectado ao stream SSE no momento.</li>")
	} else {
		for _, c := range clients {
			clientsHtml.WriteString(fmt.Sprintf("<li><strong>%s</strong> (%s)</li>", html.EscapeString(c["terminalLabel"]), html.EscapeString(c["terminalId"])))
		}
	}

	statusBadge := `<span style="background:#f59e0b;color:#0b0f19;padding:3px 10px;border-radius:999px;font-weight:700;font-size:12px;">AGUARDANDO PAREAMENTO</span>`
	if paired {
		statusBadge = `<span style="background:#10b981;color:#052e16;padding:3px 10px;border-radius:999px;font-weight:700;font-size:12px;">PAREADO & ATIVO</span>`
	}
	modeBadge := `<span style="background:#334155;color:#e2e8f0;padding:3px 10px;border-radius:999px;font-weight:700;font-size:12px;margin-left:6px;">MODO DESKTOP</span>`
	if serviceMode {
		modeBadge = `<span style="background:#6366f1;color:#ffffff;padding:3px 10px;border-radius:999px;font-weight:700;font-size:12px;margin-left:6px;">SERVIÇO WINDOWS (ATIVO NO BOOT)</span>`
	}

	tokenCardHtml := fmt.Sprintf(`<div class="card" style="font-size:13px;color:#94a3b8;">
  Alterações manuais de token devem ser feitas no próprio computador servidor acessando <code>http://localhost:%d</code> no navegador.
</div>`, cfg.Port)

	if isLocal {
		currentTokenFieldHtml := ""
		if paired {
			currentTokenFieldHtml = `
    <label for="currentTokenInput" style="margin-bottom:4px;">Token atual do Hub (obrigatório para alterar)</label>
    <input id="currentTokenInput" type="password" value="" placeholder="Digite o token atual" autocomplete="off" style="margin-bottom:12px;" required />`
		}
		tokenCardHtml = fmt.Sprintf(`<div class="card">
  <h3 style="margin-top:0;">Configurar / Alterar Token do Hub</h3>
  <p style="font-size:13px;color:#94a3b8;margin-top:0;">Cole aqui o <strong>Token de Segurança da Rede</strong> exibido no Agil OS em <em>Minha Empresa &amp; Ajustes → Sincronização</em> (ou use o botão Parear Hub Local 1-Clique lá no sistema).</p>
  <form id="tokenForm" onsubmit="saveTokenConfig(event)">%s
    <label for="tokenInput">Novo Token de Segurança da Rede</label>
    <div class="row">
      <input id="tokenInput" type="password" value="" placeholder="Ex.: agilos_hub_..." autocomplete="off" required />
      <button type="button" class="btn-secondary" onclick="toggleTokenVis()">Mostrar/Ocultar</button>
    </div>
    <label for="companyInput" style="margin-top:12px;">Nome da Empresa (opcional)</label>
    <input id="companyInput" type="text" value="%s" placeholder="Ex.: WorkPrint" />
    <div style="margin-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
      <button type="submit" class="btn-primary">Salvar Token no Hub</button>
      <span id="saveMsg" style="font-size:13px;"></span>
    </div>
  </form>
</div>`, currentTokenFieldHtml, html.EscapeString(cfg.CompanyName))
	}

	h.setCORSHeaders(w, r)
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = fmt.Fprintf(w, `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agil OS - Hub Local LAN v%s</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;background:#0b0f19;color:#e2e8f0;padding:32px;max-width:760px;margin:auto;line-height:1.5}
.card{background:#111827;border:1px solid #1f2937;border-radius:16px;padding:24px;margin-bottom:16px}
code{background:#1e293b;padding:3px 8px;border-radius:6px;color:#34d399;font-size:13px}
h1{color:#34d399;margin:0 0 8px 0;font-size:22px}
ul{margin:8px 0 0 18px;padding:0}
li{margin-bottom:6px}
label{display:block;font-size:12px;font-weight:700;color:#cbd5e1;margin-bottom:6px}
input{width:100%%;box-sizing:border-box;background:#0f172a;border:1px solid #334155;border-radius:10px;padding:10px 12px;color:#f8fafc;font-family:monospace;font-size:13px}
.row{display:flex;gap:8px;align-items:center}
.btn-primary{background:#10b981;color:#052e16;border:none;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;font-size:13px}
.btn-primary:hover{background:#34d399}
.btn-secondary{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:10px;padding:10px 12px;font-weight:600;cursor:pointer;font-size:12px;white-space:nowrap}
.btn-mini{background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer;margin-left:6px}
</style></head>
<body>
<div class="card">
  <h1>Agil OS — Hub Local LAN v%s</h1>
  <div style="margin-bottom:12px;">%s%s</div>
  <p>Empresa: <strong>%s</strong></p>
  <p>Revisão atual: <code>#%d</code> • Última OS sequencial: <code>%d-%06d</code></p>
  <p><strong>Endereços de acesso:</strong></p>
  <ul>%s</ul>
</div>
%s
<div class="card">
  <h3 style="margin-top:0;">Terminais Conectados (%d)</h3>
  <ul>%s</ul>
</div>
<div class="card" style="font-size:13px;color:#94a3b8;">
  Pareamento automático: abra <strong>https://agilos.supremeapps.com.br/empresa?tab=sincronizacao</strong> neste computador e clique em <strong>Parear Hub Local (1 Clique)</strong>.
</div>
<script>
function copyText(txt, btn) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(txt).then(function(){
      var orig = btn.textContent;
      btn.textContent = 'Copiado!';
      setTimeout(function(){ btn.textContent = orig; }, 1600);
    });
  }
}
function toggleTokenVis() {
  var inp = document.getElementById('tokenInput');
  if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
}
function saveTokenConfig(e) {
  e.preventDefault();
  var currentInp = document.getElementById('currentTokenInput');
  var currentToken = currentInp ? (currentInp.value || '').trim() : '';
  var token = (document.getElementById('tokenInput').value || '').trim();
  var companyName = (document.getElementById('companyInput').value || '').trim();
  var msg = document.getElementById('saveMsg');
  msg.style.color = '#94a3b8';
  msg.textContent = 'Salvando...';
  fetch('/api/config', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ currentToken: currentToken, token: token, companyName: companyName })
  }).then(function(r){ return r.json(); }).then(function(data){
    if (data && data.ok) {
      msg.style.color = '#34d399';
      msg.textContent = 'Token salvo e ativo imediatamente!';
      setTimeout(function(){ window.location.reload(); }, 900);
    } else {
      msg.style.color = '#f87171';
      msg.textContent = (data && data.error) || 'Erro ao salvar token.';
    }
  }).catch(function(err){
    msg.style.color = '#f87171';
    msg.textContent = 'Falha na comunicação local: ' + err.message;
  });
}
</script>
</body></html>`,
		appVersion,
		appVersion,
		statusBadge,
		modeBadge,
		html.EscapeString(cfg.CompanyName),
		st.Revision,
		st.LastOrderYear,
		st.LastOrderSequence,
		ipHtml.String(),
		tokenCardHtml,
		len(clients),
		clientsHtml.String(),
	)
}

func (h *HubServer) handleHealth(w http.ResponseWriter, r *http.Request) {
	h.mu.RLock()
	cfg := h.config
	st := h.state
	httpsReady := h.httpsReady
	serviceMode := h.serviceMode
	h.mu.RUnlock()

	paired := strings.TrimSpace(cfg.Token) != ""
	tokenProvided := extractToken(r)
	tokenValid := paired && constantTimeEqual(tokenProvided, cfg.Token)

	if !tokenValid {
		h.sendJSON(w, r, http.StatusOK, map[string]any{
			"ok":                true,
			"app":               "Agil OS LAN Hub",
			"version":           appVersion,
			"engine":            "go-native",
			"paired":            paired,
			"printingSupported": true,
			"serviceMode":       serviceMode,
			"port":              cfg.Port,
			"httpsPort":         cfg.HTTPSPort,
			"httpsEnabled":      httpsReady,
			"tokenValid":        false,
		})
		return
	}

	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":                true,
		"app":               "Agil OS LAN Hub",
		"version":           appVersion,
		"engine":            "go-native",
		"paired":            paired,
		"printingSupported": true,
		"serviceMode":       serviceMode,
		"tenantId":          cfg.TenantID,
		"companyName":       cfg.CompanyName,
		"port":              cfg.Port,
		"httpsPort":         cfg.HTTPSPort,
		"httpsEnabled":      httpsReady,
		"lanIps":            getLanIPv4Addresses(),
		"connectedClients":  h.listConnectedClients(),
		"revision":          st.Revision,
		"mutationsCount":    len(st.RecentMutations),
		"lastOrderSequence": st.LastOrderSequence,
		"tokenValid":        true,
		"uptimeSeconds":     int(time.Since(h.startedAt).Seconds()),
	})
}

func (h *HubServer) handleConfig(w http.ResponseWriter, r *http.Request) {
	if !isLoopbackRemote(r.RemoteAddr) {
		h.sendJSON(w, r, http.StatusForbidden, map[string]any{
			"ok":    false,
			"error": "Configuração de token permitida apenas a partir do próprio computador servidor (localhost).",
		})
		return
	}

	body, err := readJSONBody(r, 1<<20)
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido"})
		return
	}

	token, _ := body["token"].(string)
	companyName, _ := body["companyName"].(string)
	tenantID, _ := body["tenantId"].(string)
	currentTokenBody, _ := body["currentToken"].(string)

	token = strings.TrimSpace(token)
	companyName = strings.TrimSpace(companyName)
	tenantID = strings.TrimSpace(tenantID)
	providedCurrent := strings.TrimSpace(r.Header.Get("X-AgilOS-Token"))
	if providedCurrent == "" {
		providedCurrent = strings.TrimSpace(currentTokenBody)
	}

	if token == "" {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{
			"ok":    false,
			"error": "O Token de Segurança não pode ficar vazio.",
		})
		return
	}

	h.mu.Lock()
	existingTok := strings.TrimSpace(h.config.Token)
	if existingTok != "" && !constantTimeEqual(providedCurrent, existingTok) {
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{
			"ok":    false,
			"error": "Token atual inválido ou ausente para alterar configuração.",
		})
		return
	}

	h.config.Token = token
	if companyName != "" {
		h.config.CompanyName = companyName
		h.state.CompanyName = companyName
	}
	if tenantID != "" {
		h.config.TenantID = tenantID
		h.state.TenantID = tenantID
	}
	h.config.PairedAt = time.Now().UTC().Format(time.RFC3339)
	if err := h.saveConfigLocked(); err != nil {
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	_ = h.saveStateLocked()
	cfg := h.config
	h.mu.Unlock()

	h.notifyConfigChanged()

	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":                true,
		"paired":            true,
		"tokenUpdated":      true,
		"tenantId":          cfg.TenantID,
		"companyName":       cfg.CompanyName,
		"recommendedLanUrl": h.recommendedLanURL(),
	})
}

func (h *HubServer) handlePair(w http.ResponseWriter, r *http.Request) {
	if !isLoopbackRemote(r.RemoteAddr) {
		h.sendJSON(w, r, http.StatusForbidden, map[string]any{
			"ok":    false,
			"error": "Pareamento permitido apenas a partir do proprio computador servidor (localhost).",
		})
		return
	}

	body, err := readJSONBody(r, 1<<20)
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido"})
		return
	}

	tenantID, _ := body["tenantId"].(string)
	companyName, _ := body["companyName"].(string)
	token, _ := body["token"].(string)
	currentTokenBody, _ := body["currentToken"].(string)
	force, _ := body["force"].(bool)

	tenantID = strings.TrimSpace(tenantID)
	companyName = strings.TrimSpace(companyName)
	token = strings.TrimSpace(token)
	providedCurrent := strings.TrimSpace(r.Header.Get("X-AgilOS-Token"))
	if providedCurrent == "" {
		providedCurrent = strings.TrimSpace(currentTokenBody)
	}

	if tenantID == "" || token == "" {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{
			"ok":    false,
			"error": "tenantId e token sao obrigatorios para parear o Hub Local.",
		})
		return
	}
	if companyName == "" {
		companyName = "Agil OS"
	}

	h.mu.Lock()
	existingTok := strings.TrimSpace(h.config.Token)
	if existingTok != "" && !constantTimeEqual(token, existingTok) && !constantTimeEqual(providedCurrent, existingTok) {
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{
			"ok":    false,
			"error": "Hub já pareado: informe o token atual para re-parear.",
		})
		return
	}

	tenantChanged := h.config.TenantID != "" && h.config.TenantID != tenantID
	if tenantChanged && !force {
		prevName := h.config.CompanyName
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusConflict, map[string]any{
			"ok":    false,
			"error": fmt.Sprintf("Este Hub ja esta pareado com '%s'. Confirme para trocar de empresa.", prevName),
		})
		return
	}

	h.config.TenantID = tenantID
	h.config.CompanyName = companyName
	h.config.Token = token
	h.config.PairedAt = time.Now().UTC().Format(time.RFC3339)

	if tenantChanged {
		h.state = HubState{
			TenantID:      tenantID,
			CompanyName:   companyName,
			LastOrderYear: time.Now().Year(),
			Snapshot:      defaultSnapshot(),
		}
		h.seenSet = make(map[string]struct{})
	} else {
		h.state.TenantID = tenantID
		h.state.CompanyName = companyName
	}

	if err := h.saveConfigLocked(); err != nil {
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	_ = h.saveStateLocked()
	cfg := h.config
	httpsReady := h.httpsReady
	h.mu.Unlock()

	ips := getLanIPv4Addresses()
	recommended := h.recommendedLanURL()
	h.notifyConfigChanged()

	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":                true,
		"paired":            true,
		"tenantId":          cfg.TenantID,
		"companyName":       cfg.CompanyName,
		"port":              cfg.Port,
		"httpsPort":         cfg.HTTPSPort,
		"httpsEnabled":      httpsReady,
		"lanIps":            ips,
		"recommendedLanUrl": recommended,
	})
}

func (h *HubServer) handleGetState(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}

	h.mu.RLock()
	resp := map[string]any{
		"ok":                true,
		"revision":          h.state.Revision,
		"lastOrderYear":     h.state.LastOrderYear,
		"lastOrderSequence": h.state.LastOrderSequence,
		"snapshot":          h.state.Snapshot,
		"recentMutations":   h.state.RecentMutations,
	}
	h.mu.RUnlock()
	h.sendJSON(w, r, http.StatusOK, resp)
}

func (h *HubServer) handlePostSnapshot(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}

	body, err := readJSONBody(r, 15<<20)
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "Payload JSON invalido"})
		return
	}

	snapMap := body
	if nested, ok := body["snapshot"].(map[string]any); ok {
		snapMap = nested
	}

	if !h.validateTenantIDValue(body["tenantId"]) || !h.validateTenantIDValue(snapMap["tenantId"]) {
		h.sendJSON(w, r, http.StatusForbidden, map[string]any{"ok": false, "error": "Snapshot cross-tenant bloqueado."})
		return
	}
	for _, listKey := range []string{"serviceOrders", "customers", "payments", "cashRegisters"} {
		if rawList, ok := snapMap[listKey].([]any); ok {
			for _, item := range rawList {
				if m, ok := item.(map[string]any); ok {
					if !h.validateTenantIDValue(m["tenant_id"]) {
						h.sendJSON(w, r, http.StatusForbidden, map[string]any{"ok": false, "error": "Registro cross-tenant detectado no snapshot."})
						return
					}
				}
			}
		}
	}

	allowEmptyOverwrite, _ := body["allowEmptyOverwrite"].(bool)
	isLocalAdminConsole := isLoopbackRemote(r.RemoteAddr)

	h.mu.Lock()
	if rawOrders, ok := snapMap["serviceOrders"].([]any); ok {
		if len(rawOrders) == 0 && len(h.state.Snapshot.ServiceOrders) > 0 && !(allowEmptyOverwrite && isLocalAdminConsole) {
			h.mu.Unlock()
			h.sendJSON(w, r, http.StatusConflict, map[string]any{
				"ok":    false,
				"error": "Sobrescrita vazia de snapshot bloqueada por proteção.",
			})
			return
		}
		orders := make([]map[string]any, 0, len(rawOrders))
		yr := time.Now().Year()
		maxSeq := 0
		for _, item := range rawOrders {
			if m, ok := item.(map[string]any); ok {
				orders = append(orders, m)
				if toInt(m["order_year"]) == yr {
					if seq := toInt(m["order_sequence"]); seq > maxSeq {
						maxSeq = seq
					}
				}
			}
		}
		h.state.Snapshot.ServiceOrders = orders
		if yr > h.state.LastOrderYear || maxSeq > h.state.LastOrderSequence {
			h.state.LastOrderYear = yr
			if maxSeq > h.state.LastOrderSequence {
				h.state.LastOrderSequence = maxSeq
			}
		}
	}
	if rawCust, ok := snapMap["customers"].([]any); ok {
		list := make([]map[string]any, 0, len(rawCust))
		for _, item := range rawCust {
			if m, ok := item.(map[string]any); ok {
				list = append(list, m)
			}
		}
		h.state.Snapshot.Customers = list
	}
	if rawPay, ok := snapMap["payments"].([]any); ok {
		list := make([]map[string]any, 0, len(rawPay))
		for _, item := range rawPay {
			if m, ok := item.(map[string]any); ok {
				list = append(list, m)
			}
		}
		h.state.Snapshot.Payments = list
	}
	if rawRegs, ok := snapMap["cashRegisters"].([]any); ok {
		list := make([]map[string]any, 0, len(rawRegs))
		for _, item := range rawRegs {
			if m, ok := item.(map[string]any); ok {
				list = append(list, m)
			}
		}
		h.state.Snapshot.CashRegisters = list
	}

	h.state.Revision++
	_ = h.saveStateLocked()
	rev := h.state.Revision
	lastSeq := h.state.LastOrderSequence
	updatedAt := h.state.UpdatedAt
	h.mu.Unlock()

	h.broadcastEvent("snapshot", map[string]any{
		"revision":  rev,
		"updatedAt": updatedAt,
	})
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":                true,
		"revision":          rev,
		"lastOrderSequence": lastSeq,
	})
}

func (h *HubServer) handleReserveOrderNumber(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}

	body, err := readJSONBody(r, 1<<20)
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido"})
		return
	}

	yr := toInt(body["year"])
	if yr == 0 {
		yr = time.Now().Year()
	}
	minSeq := toInt(body["minSequence"])

	h.mu.Lock()
	if yr > h.state.LastOrderYear {
		h.state.LastOrderYear = yr
		h.state.LastOrderSequence = minSeq
	}
	maxFromSnap := 0
	for _, ord := range h.state.Snapshot.ServiceOrders {
		if toInt(ord["order_year"]) == yr {
			if seq := toInt(ord["order_sequence"]); seq > maxFromSnap {
				maxFromSnap = seq
			}
		}
	}
	base := h.state.LastOrderSequence
	if maxFromSnap > base {
		base = maxFromSnap
	}
	if minSeq > base {
		base = minSeq
	}
	nextSeq := base + 1
	h.state.LastOrderSequence = nextSeq
	h.state.LastOrderYear = yr
	_ = h.saveStateLocked()
	h.mu.Unlock()

	orderNumber := fmt.Sprintf("%d-%06d", yr, nextSeq)
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":            true,
		"orderNumber":   orderNumber,
		"orderSequence": nextSeq,
		"orderYear":     yr,
	})
}

func (h *HubServer) handleMutate(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}

	body, err := readJSONBody(r, 15<<20)
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido"})
		return
	}

	mutation, _ := body["mutation"].(map[string]any)
	mutID, _ := mutation["id"].(string)
	if mutation == nil || mutID == "" {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "Mutation invalida (id obrigatorio)"})
		return
	}

	entitySnap, _ := body["entitySnapshot"].(map[string]any)
	if !h.validateTenantIDValue(body["tenantId"]) ||
		!h.validateTenantIDValue(mutation["tenant_id"]) ||
		(func() bool {
			if p, ok := mutation["payload"].(map[string]any); ok {
				return !h.validateTenantIDValue(p["tenant_id"])
			}
			return false
		}()) {
		h.sendJSON(w, r, http.StatusForbidden, map[string]any{"ok": false, "error": "Mutação cross-tenant bloqueada."})
		return
	}
	if entitySnap != nil {
		for _, snapKey := range []string{"serviceOrder", "customer", "payment", "cashRegister"} {
			if sub, ok := entitySnap[snapKey].(map[string]any); ok {
				if !h.validateTenantIDValue(sub["tenant_id"]) {
					h.sendJSON(w, r, http.StatusForbidden, map[string]any{"ok": false, "error": "Snapshot cross-tenant bloqueado."})
					return
				}
			}
		}
	}
	terminalID, _ := body["terminalId"].(string)
	if terminalID == "" {
		terminalID = "unknown"
	}
	terminalLabel, _ := body["terminalLabel"].(string)
	if terminalLabel == "" {
		terminalLabel = "Terminal LAN"
	}

	h.mu.Lock()
	if _, exists := h.seenSet[mutID]; exists {
		rev := h.state.Revision
		h.mu.Unlock()
		h.sendJSON(w, r, http.StatusOK, map[string]any{
			"ok":           true,
			"deduplicated": true,
			"revision":     rev,
		})
		return
	}

	h.seenSet[mutID] = struct{}{}
	h.applyMutationLocked(mutation, entitySnap)
	h.state.Revision++

	ev := MutationEvent{
		Revision:       h.state.Revision,
		Mutation:       mutation,
		EntitySnapshot: entitySnap,
		TerminalID:     terminalID,
		TerminalLabel:  terminalLabel,
		ReceivedAt:     time.Now().UTC().Format(time.RFC3339),
	}
	h.state.RecentMutations = append(h.state.RecentMutations, ev)
	if len(h.state.RecentMutations) > 250 {
		h.state.RecentMutations = h.state.RecentMutations[len(h.state.RecentMutations)-250:]
	}
	_ = h.saveStateLocked()
	rev := h.state.Revision
	h.mu.Unlock()

	h.appendMutationLog(ev)
	h.broadcastEvent("mutation", ev)

	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":           true,
		"deduplicated": false,
		"revision":     rev,
	})
}

func (h *HubServer) handleStreamTicket(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}
	ticket, err := h.issueStreamTicket()
	if err != nil {
		h.sendJSON(w, r, http.StatusInternalServerError, map[string]any{"ok": false, "error": "Falha ao emitir ticket SSE"})
		return
	}
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":               true,
		"ticket":           ticket,
		"expiresInSeconds": 60,
	})
}

func (h *HubServer) handleStream(w http.ResponseWriter, r *http.Request) {
	ticket := strings.TrimSpace(r.URL.Query().Get("ticket"))
	if ticket != "" {
		if !h.consumeStreamTicket(ticket) {
			h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": "Ticket SSE inválido ou expirado."})
			return
		}
	} else if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		h.sendJSON(w, r, http.StatusInternalServerError, map[string]any{"ok": false, "error": "Streaming SSE nao suportado"})
		return
	}

	h.setCORSHeaders(w, r)
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")

	clientID := fmt.Sprintf("cli_%d", time.Now().UnixNano())
	terminalID := strings.TrimSpace(r.URL.Query().Get("terminalId"))
	if terminalID == "" {
		terminalID = clientID
	}
	terminalLabel := strings.TrimSpace(r.URL.Query().Get("terminalLabel"))
	if terminalLabel == "" {
		terminalLabel = "Terminal"
	}

	client := &sseClient{
		id:            clientID,
		terminalID:    terminalID,
		terminalLabel: terminalLabel,
		connectedAt:   time.Now().UTC().Format(time.RFC3339),
		ch:            make(chan string, 32),
	}

	h.clientsMu.Lock()
	h.clients[clientID] = client
	count := len(h.clients)
	h.clientsMu.Unlock()

	h.mu.RLock()
	rev := h.state.Revision
	h.mu.RUnlock()

	initPayload, _ := json.Marshal(map[string]any{
		"ok":               true,
		"clientId":         clientID,
		"revision":         rev,
		"connectedClients": count,
	})
	_, _ = fmt.Fprintf(w, "event: connected\ndata: %s\n\n", string(initPayload))
	flusher.Flush()

	defer func() {
		h.clientsMu.Lock()
		delete(h.clients, clientID)
		h.clientsMu.Unlock()
	}()

	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case msg := <-client.ch:
			_, _ = io.WriteString(w, msg)
			flusher.Flush()
		case <-ticker.C:
			_, _ = io.WriteString(w, ": keepalive\n\n")
			flusher.Flush()
		}
	}
}

func setupFileLogger(dataDir string) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return
	}
	logPath := filepath.Join(dataDir, "hub.log")
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	log.SetOutput(io.MultiWriter(os.Stderr, f))
}

type portBusyError struct {
	port int
	err  error
}

func (e *portBusyError) Error() string {
	return fmt.Sprintf("porta %d em uso: %v", e.port, e.err)
}

type hubRuntime struct {
	hub      *HubServer
	httpSrv  *http.Server
	httpsSrv *http.Server
}

func startHubRuntime(dataDir string, serviceMode bool) (*hubRuntime, error) {
	hub, err := newHubServer(dataDir)
	if err != nil {
		return nil, fmt.Errorf("falha ao iniciar diretorio de dados %s: %w", dataDir, err)
	}
	hub.mu.Lock()
	hub.serviceMode = serviceMode
	hub.mu.Unlock()

	httpAddr := fmt.Sprintf("0.0.0.0:%d", hub.config.Port)
	lnHTTP, errHTTP := net.Listen("tcp", httpAddr)
	if errHTTP != nil {
		return nil, &portBusyError{port: hub.config.Port, err: errHTTP}
	}

	httpSrv := &http.Server{
		Addr:    httpAddr,
		Handler: hub,
	}

	var httpsSrv *http.Server
	if strings.TrimSpace(os.Getenv("AGILOS_DISABLE_HTTPS")) != "1" {
		certMgr, errCert := newDynamicCertManager(dataDir)
		if errCert != nil {
			log.Printf("[Hub LAN] Aviso ao gerar certificado HTTPS: %v", errCert)
		} else {
			httpsAddr := fmt.Sprintf("0.0.0.0:%d", hub.config.HTTPSPort)
			httpsSrv = &http.Server{
				Addr:    httpsAddr,
				Handler: hub,
				TLSConfig: &tls.Config{
					GetCertificate: certMgr.GetCertificate,
					MinVersion:     tls.VersionTLS12,
				},
			}
			lnTLS, errListen := net.Listen("tcp", httpsAddr)
			if errListen != nil {
				log.Printf("[Hub LAN] Nao foi possivel abrir HTTPS em %s: %v", httpsAddr, errListen)
			} else {
				hub.mu.Lock()
				hub.httpsReady = true
				hub.mu.Unlock()
				go func() {
					log.Printf("[Hub LAN] HTTPS ativo em https://0.0.0.0:%d", hub.config.HTTPSPort)
					if errServe := httpsSrv.ServeTLS(lnTLS, "", ""); errServe != nil && !errors.Is(errServe, http.ErrServerClosed) {
						log.Printf("[Hub LAN] Erro no servidor HTTPS: %v", errServe)
					}
				}()
			}
		}
	}

	go func() {
		log.Printf("[Hub LAN] HTTP ativo em http://localhost:%d (Dados: %s, ServiceMode: %t)", hub.config.Port, dataDir, serviceMode)
		if errServe := httpSrv.Serve(lnHTTP); errServe != nil && !errors.Is(errServe, http.ErrServerClosed) {
			log.Printf("[Hub LAN] Erro no servidor HTTP (%s): %v", httpAddr, errServe)
		}
	}()

	return &hubRuntime{
		hub:      hub,
		httpSrv:  httpSrv,
		httpsSrv: httpsSrv,
	}, nil
}

func (rt *hubRuntime) stop() {
	if rt == nil {
		return
	}
	if rt.hub != nil {
		rt.hub.mu.Lock()
		_ = rt.hub.saveStateLocked()
		rt.hub.mu.Unlock()
	}

	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()

	if rt.httpSrv != nil {
		if err := rt.httpSrv.Shutdown(ctx); err != nil {
			_ = rt.httpSrv.Close()
		}
	}
	if rt.httpsSrv != nil {
		if err := rt.httpsSrv.Shutdown(ctx); err != nil {
			_ = rt.httpsSrv.Close()
		}
	}
}

func main() {
	dataDir := defaultDataDir()
	setupFileLogger(dataDir)

	if runtime.GOOS == "windows" && strings.TrimSpace(os.Getenv("AGILOS_HUB_DATA_DIR")) == "" {
		if localAppData := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); localAppData != "" {
			legacyDir := filepath.Join(localAppData, "AgilOS-Hub")
			if count, err := migrateLegacyDataDir(legacyDir, dataDir); err != nil {
				log.Printf("[Hub LAN] Aviso na migração de dados de %s para %s: %v", legacyDir, dataDir, err)
			} else if count > 0 {
				log.Printf("[Hub LAN] %d arquivo(s) migrado(s) de %s para %s", count, legacyDir, dataDir)
			}
		}
	}

	if shouldRunAsWindowsService(os.Args) {
		log.Printf("[Hub LAN] Iniciando como Serviço do Windows (AgilOSLanHub)...")
		if err := runAsWindowsService(dataDir); err != nil {
			log.Fatalf("[Hub LAN] Falha no Serviço do Windows: %v", err)
		}
		return
	}

	rt, err := startHubRuntime(dataDir, false)
	if err != nil {
		var busy *portBusyError
		if errors.As(err, &busy) {
			log.Printf("[Hub LAN] Hub ja esta rodando na porta %d (%v) — abrindo painel local.", busy.port, busy.err)
			openInBrowser(fmt.Sprintf("http://localhost:%d", busy.port))
			return
		}
		log.Fatalf("[Hub LAN] %v", err)
	}

	stopCh := make(chan struct{})
	runTrayOrWait(rt.hub, stopCh)
	rt.stop()
}
