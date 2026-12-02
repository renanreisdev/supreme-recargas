package main

import (
	"bytes"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestHubNativeFlowPairingAuthSequenceAndTLS(t *testing.T) {
	tmpDir := t.TempDir()
	hub, err := newHubServer(tmpDir)
	if err != nil {
		t.Fatalf("newHubServer failed: %v", err)
	}

	// 1. Before pairing: /api/health returns paired=false, /api/sync/state returns 401
	reqHealth := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	recHealth := httptest.NewRecorder()
	hub.ServeHTTP(recHealth, reqHealth)
	if recHealth.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/health, got %d", recHealth.Code)
	}
	var healthBody map[string]any
	_ = json.Unmarshal(recHealth.Body.Bytes(), &healthBody)
	if paired, _ := healthBody["paired"].(bool); paired {
		t.Fatalf("expected paired=false initially")
	}

	reqUnauth := httptest.NewRequest(http.MethodGet, "/api/sync/state", nil)
	recUnauth := httptest.NewRecorder()
	hub.ServeHTTP(recUnauth, reqUnauth)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 from unauth /api/sync/state, got %d", recUnauth.Code)
	}

	// 2. Non-localhost /api/pair must be rejected (403 Forbidden)
	pairPayload := `{"tenantId":"t-1","companyName":"Loja Teste","token":"tok_abc"}`
	reqRemotePair := httptest.NewRequest(http.MethodPost, "/api/pair", bytes.NewBufferString(pairPayload))
	reqRemotePair.RemoteAddr = "192.168.1.44:54321"
	recRemotePair := httptest.NewRecorder()
	hub.ServeHTTP(recRemotePair, reqRemotePair)
	if recRemotePair.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for remote /api/pair, got %d", recRemotePair.Code)
	}

	// 3. Localhost /api/pair succeeds and persists hub-config.json
	reqLocalPair := httptest.NewRequest(http.MethodPost, "/api/pair", bytes.NewBufferString(pairPayload))
	reqLocalPair.RemoteAddr = "127.0.0.1:54321"
	recLocalPair := httptest.NewRecorder()
	hub.ServeHTTP(recLocalPair, reqLocalPair)
	if recLocalPair.Code != http.StatusOK {
		t.Fatalf("expected 200 for local /api/pair, got %d (%s)", recLocalPair.Code, recLocalPair.Body.String())
	}

	// 4. Reserve sequential order numbers without collision
	reserve := func() string {
		req := httptest.NewRequest(http.MethodPost, "/api/sync/reserve-order-number", bytes.NewBufferString(`{"year":2026}`))
		req.Header.Set("X-AgilOS-Token", "tok_abc")
		rec := httptest.NewRecorder()
		hub.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 reserve, got %d", rec.Code)
		}
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out["orderNumber"].(string)
	}
	if n1, n2 := reserve(), reserve(); n1 != "2026-000001" || n2 != "2026-000002" {
		t.Fatalf("unexpected sequence numbers: %s, %s", n1, n2)
	}

	// 5. Mutate + deduplicate + read state
	mutBody := `{
	  "terminalId":"balcao-1",
	  "terminalLabel":"Balcão 1",
	  "mutation":{"id":"mut-1","table":"service_orders","action":"INSERT","payload":{"id":"os-1","order_number":"2026-000002"}},
	  "entitySnapshot":{"serviceOrder":{"id":"os-1","tenant_id":"t-1","order_number":"2026-000002","order_sequence":2,"order_year":2026}}
	}`
	reqMut := httptest.NewRequest(http.MethodPost, "/api/sync/mutate", bytes.NewBufferString(mutBody))
	reqMut.Header.Set("X-AgilOS-Token", "tok_abc")
	recMut := httptest.NewRecorder()
	hub.ServeHTTP(recMut, reqMut)
	if recMut.Code != http.StatusOK {
		t.Fatalf("expected 200 mutate, got %d", recMut.Code)
	}

	reqDup := httptest.NewRequest(http.MethodPost, "/api/sync/mutate", bytes.NewBufferString(mutBody))
	reqDup.Header.Set("X-AgilOS-Token", "tok_abc")
	recDup := httptest.NewRecorder()
	hub.ServeHTTP(recDup, reqDup)
	var dupOut map[string]any
	_ = json.Unmarshal(recDup.Body.Bytes(), &dupOut)
	if dedup, _ := dupOut["deduplicated"].(bool); !dedup {
		t.Fatalf("expected duplicate mutation to return deduplicated=true")
	}

	// 6. Native HTTPS certificate generation validation
	if _, err := ensureSelfSignedCert(tmpDir); err != nil {
		t.Fatalf("ensureSelfSignedCert failed: %v", err)
	}
	certBytes, err := os.ReadFile(filepath.Join(tmpDir, "hub-cert.pem"))
	if err != nil {
		t.Fatalf("missing hub-cert.pem: %v", err)
	}
	block, _ := pem.Decode(certBytes)
	parsedCert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatalf("ParseCertificate failed: %v", err)
	}
	if err := parsedCert.VerifyHostname("localhost"); err != nil {
		t.Fatalf("cert failed localhost SAN check: %v", err)
	}
	if err := parsedCert.VerifyHostname("127.0.0.1"); err != nil {
		t.Fatalf("cert failed 127.0.0.1 SAN check: %v", err)
	}
	if !certCoversAllIPs(parsedCert, []string{"127.0.0.1"}) {
		t.Fatalf("expected certCoversAllIPs to accept 127.0.0.1")
	}
	if certCoversAllIPs(parsedCert, []string{"192.168.99.200"}) {
		t.Fatalf("expected certCoversAllIPs to reject missing LAN IP 192.168.99.200")
	}

	// 7. /api/config blocks remote requests (403) and allows localhost to update token live
	reqRemoteCfg := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewBufferString(`{"token":"tok_novo","companyName":"Nova Loja"}`))
	reqRemoteCfg.RemoteAddr = "192.168.1.50:12345"
	recRemoteCfg := httptest.NewRecorder()
	hub.ServeHTTP(recRemoteCfg, reqRemoteCfg)
	if recRemoteCfg.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for remote /api/config, got %d", recRemoteCfg.Code)
	}

	reqLocalCfg := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewBufferString(`{"token":"tok_novo","companyName":"Nova Loja"}`))
	reqLocalCfg.RemoteAddr = "127.0.0.1:54322"
	recLocalCfg := httptest.NewRecorder()
	hub.ServeHTTP(recLocalCfg, reqLocalCfg)
	if recLocalCfg.Code != http.StatusOK {
		t.Fatalf("expected 200 for local /api/config, got %d (%s)", recLocalCfg.Code, recLocalCfg.Body.String())
	}

	reqHealthNew := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	reqHealthNew.Header.Set("X-AgilOS-Token", "tok_novo")
	recHealthNew := httptest.NewRecorder()
	hub.ServeHTTP(recHealthNew, reqHealthNew)
	var healthNew map[string]any
	_ = json.Unmarshal(recHealthNew.Body.Bytes(), &healthNew)
	if ok, _ := healthNew["tokenValid"].(bool); !ok {
		t.Fatalf("expected updated token to validate immediately")
	}

	// 8. Local status page exposes token form only on localhost, never to remote LAN IPs
	reqLocalPage := httptest.NewRequest(http.MethodGet, "/", nil)
	reqLocalPage.RemoteAddr = "127.0.0.1:54323"
	recLocalPage := httptest.NewRecorder()
	hub.ServeHTTP(recLocalPage, reqLocalPage)
	localHTML := recLocalPage.Body.String()
	if !strings.Contains(localHTML, "Configurar / Alterar Token") || !strings.Contains(localHTML, "tok_novo") {
		t.Fatalf("expected localhost status page to render token form")
	}

	reqRemotePage := httptest.NewRequest(http.MethodGet, "/", nil)
	reqRemotePage.RemoteAddr = "192.168.1.50:12345"
	recRemotePage := httptest.NewRecorder()
	hub.ServeHTTP(recRemotePage, reqRemotePage)
	remoteHTML := recRemotePage.Body.String()
	if strings.Contains(remoteHTML, "Configurar / Alterar Token") || strings.Contains(remoteHTML, "tok_novo") {
		t.Fatalf("expected remote status page NOT to expose token or form")
	}
}

func TestHubDirectPrintingEscPosNetworkAndAuth(t *testing.T) {
	tmpDir := t.TempDir()
	hub, err := newHubServer(tmpDir)
	if err != nil {
		t.Fatalf("newHubServer failed: %v", err)
	}

	// Pair Hub first
	pairReq := httptest.NewRequest(http.MethodPost, "/api/pair", bytes.NewBufferString(`{"tenantId":"t-print","companyName":"WorkPrint","token":"tok_print"}`))
	pairReq.RemoteAddr = "127.0.0.1:50000"
	pairRec := httptest.NewRecorder()
	hub.ServeHTTP(pairRec, pairReq)
	if pairRec.Code != http.StatusOK {
		t.Fatalf("pair failed: %d", pairRec.Code)
	}

	// 1. Verify CP850 accent encoding
	cp := encodeCP850("Recarga & Verificação Nº 1º")
	if len(cp) == 0 || !bytes.Contains(cp, []byte{0x87, 0xC6}) { // ç=0x87, ã=0xC6
		t.Fatalf("expected CP850 encoding for ç and ã, got %x", cp)
	}

	// 2. Verify ESC/POS builder for 80mm & 58mm, QR code & cut bytes
	doc := PrintDocumentPayload{
		OrderNumber: "2026-000099",
		DocType:     "entry",
		Copies: []PrintCopyPayload{
			{
				CopyNumber:     1,
				BannerTitle:    "1ª VIA - OFICINA",
				CompanyName:    "WorkPrint",
				OrderNumber:    "2026-000099",
				OrderDateLabel: "Data:",
				OrderDateValue: "02/12/2026 16:30",
				CustomerName:   "João da Silva",
				Items: []PrintCopyItem{
					{Title: "#1 HP 664 Preto XL", Total: "R$ 40,00", Services: []string{"Recarga (R$ 40,00)"}},
				},
				ShowPrices:    true,
				SubtotalText:  "R$ 40,00",
				SurchargeText: "R$ 10,00",
				TotalLabel:    "VALOR TOTAL:",
				TotalText:     "R$ 50,00",
				QRUrl:         "https://agilos.supremeapps.com.br/acompanhar/TRK99",
				TrackingToken: "TRK99",
			},
		},
	}
	esc80 := buildEscPosReceipt(doc, 80, true)
	if !bytes.Contains(esc80, []byte("WORKPRINT")) || !bytes.Contains(esc80, []byte("Taxa Extra:")) {
		t.Fatalf("expected company name and surcharge line in ESC/POS bytes")
	}
	if !bytes.Contains(esc80, []byte{0x1D, 0x28, 0x6B}) { // GS ( k QR Code
		t.Fatalf("expected native ESC/POS QR code command bytes")
	}
	if !bytes.Contains(esc80, []byte{0x1D, 0x56, 0x42, 0x03}) { // GS V 66 3 auto cut
		t.Fatalf("expected auto-cut command bytes")
	}
	esc58 := buildEscPosReceipt(doc, 58, false)
	if bytes.Contains(esc58, []byte{0x1D, 0x56, 0x42, 0x03}) {
		t.Fatalf("did not expect auto-cut bytes when autoCut=false")
	}

	// 3. Auth check on GET /api/printers
	unauthPrinters := httptest.NewRequest(http.MethodGet, "/api/printers", nil)
	recUnauth := httptest.NewRecorder()
	hub.ServeHTTP(recUnauth, unauthPrinters)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token on /api/printers, got %d", recUnauth.Code)
	}

	authPrinters := httptest.NewRequest(http.MethodGet, "/api/printers", nil)
	authPrinters.Header.Set("X-AgilOS-Token", "tok_print")
	recAuth := httptest.NewRecorder()
	hub.ServeHTTP(recAuth, authPrinters)
	if recAuth.Code != http.StatusOK {
		t.Fatalf("expected 200 with token on /api/printers, got %d (%s)", recAuth.Code, recAuth.Body.String())
	}

	// 4. Real loopback TCP raw printer server for POST /api/print and POST /api/print/test
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("net.Listen failed: %v", err)
	}
	defer ln.Close()
	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	var tcpPort int
	_, _ = fmt.Sscanf(portStr, "%d", &tcpPort)

	receivedCh := make(chan []byte, 4)
	go func() {
		for {
			c, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
				b, _ := io.ReadAll(conn)
				receivedCh <- b
			}(c)
		}
	}()

	reqPayload, _ := json.Marshal(PrintRequest{
		Mode:         "ESC_POS_NETWORK",
		NetworkHost:  "127.0.0.1",
		NetworkPort:  tcpPort,
		PaperWidthMm: 80,
		Document:     doc,
	})
	reqPrint := httptest.NewRequest(http.MethodPost, "/api/print", bytes.NewReader(reqPayload))
	reqPrint.Header.Set("X-AgilOS-Token", "tok_print")
	recPrint := httptest.NewRecorder()
	hub.ServeHTTP(recPrint, reqPrint)
	if recPrint.Code != http.StatusOK {
		t.Fatalf("expected 200 from POST /api/print, got %d (%s)", recPrint.Code, recPrint.Body.String())
	}
	gotBytes := <-receivedCh
	if !bytes.Contains(gotBytes, []byte("2026-000099")) || !bytes.Contains(gotBytes, []byte("TRK99")) {
		t.Fatalf("expected raw ESC/POS stream on TCP socket to contain order number and tracking token")
	}

	testPayload, _ := json.Marshal(PrintRequest{
		Mode:         "ESC_POS_NETWORK",
		NetworkHost:  "127.0.0.1",
		NetworkPort:  tcpPort,
		PaperWidthMm: 80,
	})
	reqTest := httptest.NewRequest(http.MethodPost, "/api/print/test", bytes.NewReader(testPayload))
	reqTest.Header.Set("X-AgilOS-Token", "tok_print")
	recTest := httptest.NewRecorder()
	hub.ServeHTTP(recTest, reqTest)
	if recTest.Code != http.StatusOK {
		t.Fatalf("expected 200 from POST /api/print/test, got %d (%s)", recTest.Code, recTest.Body.String())
	}
	testBytes := <-receivedCh
	if !bytes.Contains(testBytes, []byte("TESTE DE IMPRESS")) {
		t.Fatalf("expected test print payload on TCP socket")
	}
}
