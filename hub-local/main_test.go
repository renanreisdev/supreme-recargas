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

	// 7. /api/config blocks remote requests (403), requires current token when paired (401), and allows localhost with current token
	reqRemoteCfg := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewBufferString(`{"token":"tok_novo","companyName":"Nova Loja"}`))
	reqRemoteCfg.RemoteAddr = "192.168.1.50:12345"
	recRemoteCfg := httptest.NewRecorder()
	hub.ServeHTTP(recRemoteCfg, reqRemoteCfg)
	if recRemoteCfg.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for remote /api/config, got %d", recRemoteCfg.Code)
	}

	reqUnauthCfg := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewBufferString(`{"token":"tok_novo","companyName":"Nova Loja"}`))
	reqUnauthCfg.RemoteAddr = "127.0.0.1:54322"
	recUnauthCfg := httptest.NewRecorder()
	hub.ServeHTTP(recUnauthCfg, reqUnauthCfg)
	if recUnauthCfg.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for /api/config without current token, got %d", recUnauthCfg.Code)
	}

	reqLocalCfg := httptest.NewRequest(http.MethodPost, "/api/config", bytes.NewBufferString(`{"token":"tok_novo","companyName":"Nova Loja"}`))
	reqLocalCfg.RemoteAddr = "127.0.0.1:54322"
	reqLocalCfg.Header.Set("X-AgilOS-Token", "tok_abc")
	recLocalCfg := httptest.NewRecorder()
	hub.ServeHTTP(recLocalCfg, reqLocalCfg)
	if recLocalCfg.Code != http.StatusOK {
		t.Fatalf("expected 200 for local /api/config with current token, got %d (%s)", recLocalCfg.Code, recLocalCfg.Body.String())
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

	// 8. Local status page exposes form (without secret token value!) on localhost, and sets anti-clickjacking headers
	reqLocalPage := httptest.NewRequest(http.MethodGet, "/", nil)
	reqLocalPage.RemoteAddr = "127.0.0.1:54323"
	recLocalPage := httptest.NewRecorder()
	hub.ServeHTTP(recLocalPage, reqLocalPage)
	localHTML := recLocalPage.Body.String()
	if !strings.Contains(localHTML, "Configurar / Alterar Token") || strings.Contains(localHTML, "tok_novo") {
		t.Fatalf("expected localhost status page to render token form WITHOUT exposing secret tok_novo")
	}
	if recLocalPage.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("expected X-Frame-Options: DENY on status page")
	}

	reqRemotePage := httptest.NewRequest(http.MethodGet, "/", nil)
	reqRemotePage.RemoteAddr = "192.168.1.50:12345"
	recRemotePage := httptest.NewRecorder()
	hub.ServeHTTP(recRemotePage, reqRemotePage)
	if recRemotePage.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for remote unauthenticated GET /, got %d", recRemotePage.Code)
	}
	remoteHTML := recRemotePage.Body.String()
	if strings.Contains(remoteHTML, "Configurar / Alterar Token") || strings.Contains(remoteHTML, "tok_novo") || strings.Contains(remoteHTML, "Nova Loja") {
		t.Fatalf("expected remote status page NOT to expose token, form, or company metadata")
	}
	if !strings.Contains(recLocalPage.Header().Get("Content-Security-Policy"), "default-src 'self'") {
		t.Fatalf("expected full CSP header on status page")
	}
}

func TestHubDirectPrintingEscPosNetworkAndAuth(t *testing.T) {
	tmpDir := t.TempDir()
	hub, err := newHubServer(tmpDir)
	if err != nil {
		t.Fatalf("newHubServer failed: %v", err)
	}
	hub.allowLoopbackPrintForTest = true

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

func TestReceiptLayoutOrderAlignAndStyle(t *testing.T) {
	doc := PrintDocumentPayload{
		OrderNumber: "2026-000777",
		DocType:     "entry",
		Style: &PrintStyleConfig{
			FontFamily:     "courier",
			FontSizePx:     9,
			LineHeight:     1.2,
			MarginTopMm:    7,
			MarginBottomMm: 10,
			MarginLeftMm:   5,
			MarginRightMm:  4,
		},
		Copies: []PrintCopyPayload{
			{
				CopyNumber:   1,
				BannerTitle:  "VIA CLIENTE",
				SectionOrder: []string{"qr_code", "company_header", "order_meta", "customer", "notes"},
				SectionAlign: map[string]string{
					"company_header": "right",
					"order_meta":     "center",
					"qr_code":        "left",
				},
				CompanyName:    "Oficina Alpha",
				OrderNumber:    "2026-000777",
				OrderDateLabel: "Data:",
				OrderDateValue: "03/12/2026 09:00",
				CustomerName:   "Carlos Eduardo",
				OrderNotes:     "Urgente",
				QRUrl:          "https://agilos.supremeapps.com.br/acompanhar/TRK777",
				TrackingToken:  "TRK777",
			},
		},
	}

	raw := buildEscPosReceipt(doc, 80, true)
	// Must enable Font B (ESC M 1 = 0x1B 0x4D 0x01) because FontSizePx <= 10
	if !bytes.Contains(raw, []byte{0x1B, 0x4D, 0x01}) {
		t.Fatalf("expected ESC M 1 (Font B) for compact fontSizePx=9")
	}
	// Must emit GS L left margin command (0x1D 0x4C) for MarginLeftMm=5 (40 dots)
	if !bytes.Contains(raw, []byte{0x1D, 0x4C, 40, 0}) {
		t.Fatalf("expected GS L 40 dots for marginLeftMm=5")
	}
	// Verify custom SectionOrder put QR Code BEFORE Company Name
	qrIdx := bytes.Index(raw, []byte("ACOMPANHE O STATUS ONLINE:"))
	compIdx := bytes.Index(raw, []byte("OFICINA ALPHA"))
	if qrIdx == -1 || compIdx == -1 || qrIdx > compIdx {
		t.Fatalf("expected qr_code before company_header per custom SectionOrder (qrIdx=%d, compIdx=%d)", qrIdx, compIdx)
	}
	// Verify right alignment ESC a 2 (0x1B 0x61 0x02) applied
	if !bytes.Contains(raw, []byte{0x1B, 0x61, 0x02}) {
		t.Fatalf("expected ESC a 2 right-align instruction")
	}

	// Verify buildPlainTextPages honors custom SectionOrder too
	pages := buildPlainTextPages(doc, 60)
	if len(pages) != 1 {
		t.Fatalf("expected 1 page, got %d", len(pages))
	}
	joined := strings.Join(pages[0], "\n")
	if strings.Index(joined, "ACOMPANHE ONLINE:") > strings.Index(joined, "OFICINA ALPHA") {
		t.Fatalf("expected GDI plain text page to follow custom SectionOrder")
	}
}

func TestRenderedRowsSideBySideAndPerElementFontSize(t *testing.T) {
	doc := PrintDocumentPayload{
		OrderNumber: "2026-000888",
		DocType:     "entry",
		Style: &PrintStyleConfig{
			FontFamily:     "courier",
			FontSizePx:     11,
			LineHeight:     1.35,
			MarginTopMm:    4,
			MarginBottomMm: 6,
			MarginLeftMm:   3,
			MarginRightMm:  3,
		},
		Copies: []PrintCopyPayload{
			{
				CopyNumber:  1,
				BannerTitle: "1ª VIA - CLIENTE",
				CompanyName: "Oficina Modular",
				OrderNumber: "2026-000888",
				RenderedRows: []PrintRenderedRow{
					{
						ID:            "row-company",
						DividerBottom: true,
						Cells: []PrintRenderedCell{
							{
								ElementID:  "company_name",
								Kind:       "text",
								Text:       "Oficina Modular",
								Align:      "center",
								Bold:       true,
								Uppercase:  true,
								FontSizePx: 18,
							},
						},
					},
					{
						ID:            "row-os-date",
						DividerBottom: true,
						Cells: []PrintRenderedCell{
							{
								ElementID:  "order_number",
								Kind:       "text",
								Text:       "OS: 2026-000888",
								Align:      "left",
								Bold:       true,
								FontSizePx: 12,
								WidthPct:   45,
							},
							{
								ElementID:  "order_date",
								Kind:       "text",
								Text:       "Ent.: 03/12/2026 09:45",
								Align:      "right",
								FontSizePx: 12,
								WidthPct:   55,
							},
						},
					},
					{
						ID: "row-footer",
						Cells: []PrintRenderedCell{
							{
								ElementID:  "footer_terms",
								Kind:       "text",
								Text:       "Garantia 90 dias",
								Align:      "center",
								FontSizePx: 9,
							},
						},
					},
				},
			},
		},
	}

	raw := buildEscPosReceipt(doc, 80, true)
	// FontSizePx=18 -> GS ! 0x11 (0x1D 0x21 0x11)
	if !bytes.Contains(raw, []byte{0x1D, 0x21, 0x11}) {
		t.Fatalf("expected GS ! 0x11 for 18px element")
	}
	// FontSizePx=9 -> ESC M 1 (0x1B 0x4D 0x01)
	if !bytes.Contains(raw, []byte{0x1B, 0x4D, 0x01}) {
		t.Fatalf("expected ESC M 1 for 9px element")
	}

	// Both side-by-side elements must share the SAME single line in plain text and ESC/POS
	pages := buildPlainTextPages(doc, 48)
	if len(pages) != 1 {
		t.Fatalf("expected 1 page, got %d", len(pages))
	}
	foundSameLine := false
	for _, ln := range pages[0] {
		if strings.Contains(ln, "OS: 2026-000888") && strings.Contains(ln, "Ent.: 03/12/2026 09:45") {
			foundSameLine = true
			break
		}
	}
	if !foundSameLine {
		t.Fatalf("expected order_number and order_date side by side on the same line, got lines: %#v", pages[0])
	}
}

func TestHubSecurityCORSAndPrinterSSRF(t *testing.T) {
	tmpDir := t.TempDir()
	hub, err := newHubServer(tmpDir)
	if err != nil {
		t.Fatalf("newHubServer failed: %v", err)
	}

	pairReq := httptest.NewRequest(http.MethodPost, "/api/pair", bytes.NewBufferString(`{"tenantId":"t-sec","companyName":"Loja Segura","token":"tok_sec_123"}`))
	pairReq.RemoteAddr = "127.0.0.1:50001"
	pairRec := httptest.NewRecorder()
	hub.ServeHTTP(pairRec, pairReq)
	if pairRec.Code != http.StatusOK {
		t.Fatalf("initial pair failed: %d", pairRec.Code)
	}

	// 1. Disallowed Origin rejected with 403 and zero ACAO header
	for _, tc := range []struct {
		method string
		path   string
	}{
		{http.MethodOptions, "/api/health"},
		{http.MethodGet, "/api/health"},
		{http.MethodGet, "/api/sync/state"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		req.Header.Set("Origin", "https://evil.com")
		req.Header.Set("X-AgilOS-Token", "tok_sec_123")
		rec := httptest.NewRecorder()
		hub.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s %s with evil origin: expected 403, got %d", tc.method, tc.path, rec.Code)
		}
		if acao := rec.Header().Get("Access-Control-Allow-Origin"); acao != "" {
			t.Fatalf("%s %s with evil origin: expected empty ACAO, got %q", tc.method, tc.path, acao)
		}
	}

	// 2. Allowed Origin echoed cleanly with Private-Network header
	reqGood := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	reqGood.Header.Set("Origin", "https://agilos.supremeapps.com.br")
	reqGood.Header.Set("X-AgilOS-Token", "tok_sec_123")
	recGood := httptest.NewRecorder()
	hub.ServeHTTP(recGood, reqGood)
	if recGood.Code != http.StatusOK {
		t.Fatalf("expected 200 for allowed origin, got %d", recGood.Code)
	}
	if recGood.Header().Get("Access-Control-Allow-Origin") != "https://agilos.supremeapps.com.br" {
		t.Fatalf("unexpected ACAO: %q", recGood.Header().Get("Access-Control-Allow-Origin"))
	}
	if recGood.Header().Get("Access-Control-Allow-Private-Network") != "true" {
		t.Fatalf("expected Access-Control-Allow-Private-Network=true")
	}

	// 3. Re-pair with different token without current token returns 401
	rePairReq := httptest.NewRequest(http.MethodPost, "/api/pair", bytes.NewBufferString(`{"tenantId":"t-sec","companyName":"Loja Segura","token":"tok_hijack"}`))
	rePairReq.RemoteAddr = "127.0.0.1:50002"
	rePairRec := httptest.NewRecorder()
	hub.ServeHTTP(rePairRec, rePairReq)
	if rePairRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for re-pair hijack without current token, got %d", rePairRec.Code)
	}

	// 4. SSRF printer targets rejected with 400 Bad Request
	for _, target := range []struct {
		host string
		port int
	}{
		{"169.254.169.254", 80},
		{"8.8.8.8", 9100},
		{"127.0.0.1", 6379},
		{"192.168.1.50", 445},
	} {
		payload, _ := json.Marshal(PrintRequest{
			Mode:        "ESC_POS_NETWORK",
			NetworkHost: target.host,
			NetworkPort: target.port,
			Document: PrintDocumentPayload{
				Copies: []PrintCopyPayload{{CopyNumber: 1, BannerTitle: "TESTE", CompanyName: "Loja", OrderNumber: "1", CustomerName: "C"}},
			},
		})
		req := httptest.NewRequest(http.MethodPost, "/api/print", bytes.NewReader(payload))
		req.Header.Set("X-AgilOS-Token", "tok_sec_123")
		rec := httptest.NewRecorder()
		hub.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for SSRF printer target %s:%d, got %d (%s)", target.host, target.port, rec.Code, rec.Body.String())
		}
	}

	// 5. Cross-tenant mutation/snapshot rejected with 403 and empty wipe rejected with 409
	crossMut := httptest.NewRequest(http.MethodPost, "/api/sync/mutate", bytes.NewBufferString(`{"mutation":{"id":"m-x","table":"service_orders","action":"INSERT","tenant_id":"other-tenant","payload":{"id":"os-x","tenant_id":"other-tenant"}}}`))
	crossMut.Header.Set("X-AgilOS-Token", "tok_sec_123")
	recCrossMut := httptest.NewRecorder()
	hub.ServeHTTP(recCrossMut, crossMut)
	if recCrossMut.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant mutate, got %d", recCrossMut.Code)
	}

	crossSnap := httptest.NewRequest(http.MethodPost, "/api/sync/snapshot", bytes.NewBufferString(`{"snapshot":{"serviceOrders":[{"id":"os-x","tenant_id":"other-tenant"}]}}`))
	crossSnap.Header.Set("X-AgilOS-Token", "tok_sec_123")
	recCrossSnap := httptest.NewRecorder()
	hub.ServeHTTP(recCrossSnap, crossSnap)
	if recCrossSnap.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant snapshot, got %d", recCrossSnap.Code)
	}

	seedSnap := httptest.NewRequest(http.MethodPost, "/api/sync/snapshot", bytes.NewBufferString(`{"snapshot":{"serviceOrders":[{"id":"os-1","tenant_id":"t-sec","order_year":2026,"order_sequence":1}]}}`))
	seedSnap.Header.Set("X-AgilOS-Token", "tok_sec_123")
	recSeedSnap := httptest.NewRecorder()
	hub.ServeHTTP(recSeedSnap, seedSnap)
	if recSeedSnap.Code != http.StatusOK {
		t.Fatalf("expected 200 seeding snapshot, got %d", recSeedSnap.Code)
	}

	wipeSnap := httptest.NewRequest(http.MethodPost, "/api/sync/snapshot", bytes.NewBufferString(`{"snapshot":{"serviceOrders":[]}}`))
	wipeSnap.Header.Set("X-AgilOS-Token", "tok_sec_123")
	recWipeSnap := httptest.NewRecorder()
	hub.ServeHTTP(recWipeSnap, wipeSnap)
	if recWipeSnap.Code != http.StatusConflict {
		t.Fatalf("expected 409 blocking unexpected empty snapshot wipe, got %d", recWipeSnap.Code)
	}

	spoofedWipe := httptest.NewRequest(http.MethodPost, "/api/sync/snapshot", bytes.NewBufferString(`{"allowEmptyOverwrite":true,"snapshot":{"serviceOrders":[]}}`))
	spoofedWipe.RemoteAddr = "192.168.1.50:43210"
	spoofedWipe.Header.Set("X-AgilOS-Token", "tok_sec_123")
	spoofedWipe.Header.Set("X-AgilOS-Role", "ADMINISTRADOR")
	recSpoofedWipe := httptest.NewRecorder()
	hub.ServeHTTP(recSpoofedWipe, spoofedWipe)
	if recSpoofedWipe.Code != http.StatusConflict {
		t.Fatalf("expected 409 blocking remote wipe even with spoofed X-AgilOS-Role, got %d", recSpoofedWipe.Code)
	}

	// 6. Single-use SSE stream ticket
	ticketReq := httptest.NewRequest(http.MethodPost, "/api/sync/stream-ticket", nil)
	ticketReq.Header.Set("X-AgilOS-Token", "tok_sec_123")
	ticketRec := httptest.NewRecorder()
	hub.ServeHTTP(ticketRec, ticketReq)
	if ticketRec.Code != http.StatusOK {
		t.Fatalf("expected 200 issuing stream ticket, got %d", ticketRec.Code)
	}
	var ticketOut map[string]any
	_ = json.Unmarshal(ticketRec.Body.Bytes(), &ticketOut)
	ticket, _ := ticketOut["ticket"].(string)
	if len(ticket) < 16 {
		t.Fatalf("expected hex ticket, got %q", ticket)
	}
	if !hub.consumeStreamTicket(ticket) {
		t.Fatalf("expected first consumeStreamTicket to succeed")
	}
	if hub.consumeStreamTicket(ticket) {
		t.Fatalf("expected second consumeStreamTicket to fail (single-use)")
	}
}

func TestResolveDataDirAndLegacyMigration(t *testing.T) {
	// 1. AGILOS_HUB_DATA_DIR override wins over everything
	overrideDir := resolveDataDir("windows", func(k string) string {
		if k == "AGILOS_HUB_DATA_DIR" {
			return `C:\CustomHub`
		}
		return `C:\ProgramData`
	}, nil)
	if overrideDir != `C:\CustomHub` {
		t.Fatalf("expected AGILOS_HUB_DATA_DIR override, got %q", overrideDir)
	}

	// 2. Windows prefers PROGRAMDATA\AgilOS-Hub when writable
	pdDir := resolveDataDir("windows", func(k string) string {
		switch k {
		case "PROGRAMDATA":
			return `C:\ProgramData`
		case "LOCALAPPDATA":
			return `C:\Users\Admin\AppData\Local`
		default:
			return ""
		}
	}, func(dir string) bool { return true })
	if pdDir != filepath.Join(`C:\ProgramData`, "AgilOS-Hub") {
		t.Fatalf("expected ProgramData path, got %q", pdDir)
	}

	// 3. Windows falls back to ALLUSERSPROFILE if PROGRAMDATA is empty
	allUsersDir := resolveDataDir("windows", func(k string) string {
		if k == "ALLUSERSPROFILE" {
			return `C:\ProgramDataAlt`
		}
		return ""
	}, func(dir string) bool { return true })
	if allUsersDir != filepath.Join(`C:\ProgramDataAlt`, "AgilOS-Hub") {
		t.Fatalf("expected ALLUSERSPROFILE path, got %q", allUsersDir)
	}

	// 4. Windows falls back to LOCALAPPDATA if ProgramData is not writable (non-admin portable)
	fallbackDir := resolveDataDir("windows", func(k string) string {
		switch k {
		case "PROGRAMDATA":
			return `C:\ProgramData`
		case "LOCALAPPDATA":
			return `C:\Users\User\AppData\Local`
		default:
			return ""
		}
	}, func(dir string) bool { return false })
	if fallbackDir != filepath.Join(`C:\Users\User\AppData\Local`, "AgilOS-Hub") {
		t.Fatalf("expected LOCALAPPDATA fallback path, got %q", fallbackDir)
	}

	// 5. Legacy migration copies files cleanly and never overwrites an existing target config
	root := t.TempDir()
	legacy := filepath.Join(root, "legacy")
	target := filepath.Join(root, "target")
	if err := os.MkdirAll(legacy, 0o755); err != nil {
		t.Fatal(err)
	}
	legacyFiles := map[string]string{
		"hub-config.json":      `{"token":"tok_legacy","tenantId":"t1"}`,
		"hub-data.json":        `{"revision":42}`,
		"hub-mutations.ndjson": "{\"revision\":42}\n",
		"hub-cert.pem":         "CERT",
		"hub-key.pem":          "KEY",
	}
	for name, content := range legacyFiles {
		if err := os.WriteFile(filepath.Join(legacy, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	count, err := migrateLegacyDataDir(legacy, target)
	if err != nil {
		t.Fatalf("migrateLegacyDataDir failed: %v", err)
	}
	if count != len(legacyFiles) {
		t.Fatalf("expected %d migrated files, got %d", len(legacyFiles), count)
	}
	for name, expected := range legacyFiles {
		got, err := os.ReadFile(filepath.Join(target, name))
		if err != nil {
			t.Fatalf("missing migrated file %s: %v", name, err)
		}
		if string(got) != expected {
			t.Fatalf("unexpected content for %s: got %q want %q", name, string(got), expected)
		}
	}

	// Modify target config and verify re-running migration does not overwrite it
	if err := os.WriteFile(filepath.Join(target, "hub-config.json"), []byte(`{"token":"tok_new"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	secondCount, err := migrateLegacyDataDir(legacy, target)
	if err != nil {
		t.Fatalf("second migrateLegacyDataDir failed: %v", err)
	}
	if secondCount != 0 {
		t.Fatalf("expected 0 migrated files when target config exists, got %d", secondCount)
	}
	afterRaw, _ := os.ReadFile(filepath.Join(target, "hub-config.json"))
	if string(afterRaw) != `{"token":"tok_new"}` {
		t.Fatalf("expected target config to be preserved, got %q", string(afterRaw))
	}
}

func TestDynamicCertManagerRefreshesWhenLanIPAppearsAfterBoot(t *testing.T) {
	tmpDir := t.TempDir()
	currentIPs := []string{}

	mgr, err := newDynamicCertManagerWithIPs(tmpDir, func() []string {
		return currentIPs
	})
	if err != nil {
		t.Fatalf("newDynamicCertManagerWithIPs failed: %v", err)
	}

	cert1, err := mgr.GetCertificate(nil)
	if err != nil || cert1 == nil {
		t.Fatalf("initial GetCertificate failed: %v", err)
	}
	leaf1, err := x509.ParseCertificate(cert1.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	if certCoversAllIPs(leaf1, []string{"192.168.50.10"}) {
		t.Fatalf("initial cert should not yet cover 192.168.50.10 before DHCP assigns it")
	}

	// Simulate DHCP assigning a LAN IP after service started at boot
	currentIPs = []string{"192.168.50.10"}
	mgr.mu.Lock()
	mgr.lastCheck = time.Now().Add(-1 * time.Minute)
	mgr.mu.Unlock()

	cert2, err := mgr.GetCertificate(nil)
	if err != nil || cert2 == nil {
		t.Fatalf("refreshed GetCertificate failed: %v", err)
	}
	leaf2, err := x509.ParseCertificate(cert2.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	if !certCoversAllIPs(leaf2, []string{"192.168.50.10"}) {
		t.Fatalf("expected refreshed cert to include SAN IP 192.168.50.10, got %v", leaf2.IPAddresses)
	}
}

func TestHealthAndStatusPageExposeServiceMode(t *testing.T) {
	tmpDir := t.TempDir()
	hub, err := newHubServer(tmpDir)
	if err != nil {
		t.Fatal(err)
	}
	hub.serviceMode = true
	hub.config.Token = "tok_svc_123"

	// Unauthenticated /api/health
	reqUnauth := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	recUnauth := httptest.NewRecorder()
	hub.ServeHTTP(recUnauth, reqUnauth)
	var outUnauth map[string]any
	if err := json.Unmarshal(recUnauth.Body.Bytes(), &outUnauth); err != nil {
		t.Fatal(err)
	}
	if svc, ok := outUnauth["serviceMode"].(bool); !ok || !svc {
		t.Fatalf("expected serviceMode=true on unauth /api/health, got %#v", outUnauth["serviceMode"])
	}

	// Authenticated /api/health
	reqAuth := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	reqAuth.Header.Set("X-AgilOS-Token", "tok_svc_123")
	recAuth := httptest.NewRecorder()
	hub.ServeHTTP(recAuth, reqAuth)
	var outAuth map[string]any
	if err := json.Unmarshal(recAuth.Body.Bytes(), &outAuth); err != nil {
		t.Fatal(err)
	}
	if svc, ok := outAuth["serviceMode"].(bool); !ok || !svc {
		t.Fatalf("expected serviceMode=true on auth /api/health, got %#v", outAuth["serviceMode"])
	}

	// Local status page badge
	reqStatus := httptest.NewRequest(http.MethodGet, "/", nil)
	reqStatus.RemoteAddr = "127.0.0.1:51234"
	recStatus := httptest.NewRecorder()
	hub.ServeHTTP(recStatus, reqStatus)
	if !strings.Contains(recStatus.Body.String(), "SERVIÇO WINDOWS") {
		t.Fatalf("expected status page to display SERVIÇO WINDOWS badge")
	}
}
