package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type PrinterInfo struct {
	Name       string `json:"name"`
	IsDefault  bool   `json:"isDefault"`
	IsNetwork  bool   `json:"isNetwork"`
	IsShared   bool   `json:"isShared"`
	ServerName string `json:"serverName,omitempty"`
}

type PrintCopyItem struct {
	Title         string   `json:"title"`
	Total         string   `json:"total,omitempty"`
	Identifier    string   `json:"identifier,omitempty"`
	Services      []string `json:"services,omitempty"`
	ReportedIssue string   `json:"reportedIssue,omitempty"`
	Checklist     string   `json:"checklist,omitempty"`
	Accessories   string   `json:"accessories,omitempty"`
}

type PrintStyleConfig struct {
	FontFamily     string  `json:"fontFamily"`
	FontSizePx     float64 `json:"fontSizePx"`
	LineHeight     float64 `json:"lineHeight"`
	MarginTopMm    float64 `json:"marginTopMm"`
	MarginBottomMm float64 `json:"marginBottomMm"`
	MarginLeftMm   float64 `json:"marginLeftMm"`
	MarginRightMm  float64 `json:"marginRightMm"`
}

type PrintRenderedCell struct {
	ElementID     string   `json:"elementId"`
	Kind          string   `json:"kind,omitempty"`
	Text          string   `json:"text,omitempty"`
	Label         string   `json:"label,omitempty"`
	Value         string   `json:"value,omitempty"`
	SubLines      []string `json:"subLines,omitempty"`
	Align         string   `json:"align"`
	Bold          bool     `json:"bold,omitempty"`
	Uppercase     bool     `json:"uppercase,omitempty"`
	FontSizePx    float64  `json:"fontSizePx"`
	WidthPct      float64  `json:"widthPct,omitempty"`
	QRUrl         string   `json:"qrUrl,omitempty"`
	TrackingToken string   `json:"trackingToken,omitempty"`
}

type PrintRenderedRow struct {
	ID            string              `json:"id"`
	DividerBottom bool                `json:"dividerBottom,omitempty"`
	Cells         []PrintRenderedCell `json:"cells"`
}

type PrintCopyPayload struct {
	CopyNumber             int                `json:"copyNumber"`
	BannerTitle            string             `json:"bannerTitle"`
	SectionOrder           []string           `json:"sectionOrder,omitempty"`
	SectionAlign           map[string]string  `json:"sectionAlign,omitempty"`
	RenderedRows           []PrintRenderedRow `json:"renderedRows,omitempty"`
	CompanyName            string            `json:"companyName"`
	Slogan                 string          `json:"slogan,omitempty"`
	CompanyCNPJ            string          `json:"companyCnpj,omitempty"`
	CompanyContact         string          `json:"companyContact,omitempty"`
	CompanyAddress         string          `json:"companyAddress,omitempty"`
	OrderNumber            string          `json:"orderNumber"`
	OrderDateLabel         string          `json:"orderDateLabel"`
	OrderDateValue         string          `json:"orderDateValue"`
	AttendantLabel         string          `json:"attendantLabel,omitempty"`
	AttendantName          string          `json:"attendantName,omitempty"`
	TechnicianName         string          `json:"technicianName,omitempty"`
	CustomerName           string          `json:"customerName"`
	CustomerPhone          string          `json:"customerPhone,omitempty"`
	CustomerDocument       string          `json:"customerDocument,omitempty"`
	ReceiverLine           string          `json:"receiverLine,omitempty"`
	Items                  []PrintCopyItem `json:"items,omitempty"`
	OrderNotes             string          `json:"orderNotes,omitempty"`
	DeliveryNotes          string          `json:"deliveryNotes,omitempty"`
	ShowPrices             bool            `json:"showPrices"`
	SubtotalText           string          `json:"subtotalText,omitempty"`
	DiscountText           string          `json:"discountText,omitempty"`
	SurchargeText          string          `json:"surchargeText,omitempty"`
	TotalLabel             string          `json:"totalLabel,omitempty"`
	TotalText              string          `json:"totalText,omitempty"`
	ShowPaymentDetails     bool            `json:"showPaymentDetails"`
	PaidLabel              string          `json:"paidLabel,omitempty"`
	PaidText               string          `json:"paidText,omitempty"`
	RemainingText          string          `json:"remainingText,omitempty"`
	DeliveryStatusText     string          `json:"deliveryStatusText,omitempty"`
	QRUrl                  string          `json:"qrUrl,omitempty"`
	TrackingToken          string          `json:"trackingToken,omitempty"`
	FooterTerms            string          `json:"footerTerms,omitempty"`
	ShowCustomerSignature  bool            `json:"showCustomerSignature"`
	CustomerSignatureLabel string          `json:"customerSignatureLabel,omitempty"`
	ShowAttendantSignature bool            `json:"showAttendantSignature"`
}

type PrintDocumentPayload struct {
	OrderNumber string             `json:"orderNumber,omitempty"`
	DocType     string             `json:"docType,omitempty"`
	Style       *PrintStyleConfig  `json:"style,omitempty"`
	Copies      []PrintCopyPayload `json:"copies"`
}

type PrintRequest struct {
	Mode         string               `json:"mode"`         // ESC_POS_NETWORK | ESC_POS_WINDOWS | WINDOWS_GDI
	PrinterName  string               `json:"printerName"`  // Windows spooler name
	NetworkHost  string               `json:"networkHost"`  // IP / hostname for RAW TCP 9100
	NetworkPort  int                  `json:"networkPort"`  // Default 9100
	PaperWidthMm int                  `json:"paperWidthMm"` // 58 or 80
	AutoCut      *bool                `json:"autoCut"`      // Default true
	Document     PrintDocumentPayload `json:"document"`
}

// encodeCP850 converts UTF-8 Portuguese/Latin-1 text to IBM CP850 bytes for ESC/POS printers.
func encodeCP850(s string) []byte {
	cpMap := map[rune]byte{
		'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87,
		'ê': 0x88, 'ë': 0x89, 'è': 0x8A, 'ï': 0x8B, 'î': 0x8C, 'ì': 0x8D, 'Ä': 0x8E, 'Å': 0x8F,
		'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
		'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9A, 'ø': 0x9B, '£': 0x9C, 'Ø': 0x9D, '×': 0x9E, 'ƒ': 0x9F,
		'á': 0xA0, 'í': 0xA1, 'ó': 0xA2, 'ú': 0xA3, 'ñ': 0xA4, 'Ñ': 0xA5, 'ª': 0xA6, 'º': 0xA7,
		'¿': 0xA8, '®': 0xA9, '¬': 0xAA, '½': 0xAB, '¼': 0xAC, '¡': 0xAD, '«': 0xAE, '»': 0xAF,
		'Á': 0xB5, 'Â': 0xB6, 'À': 0xB7, '©': 0xB8, '¢': 0xBD, '¥': 0xBE,
		'ã': 0xC6, 'Ã': 0xC7,
		'ð': 0xD0, 'Ð': 0xD1, 'Ê': 0xD2, 'Ë': 0xD3, 'È': 0xD4,
		'Í': 0xD6, 'Î': 0xD7, 'Ï': 0xD8,
		'Ó': 0xE0, 'ß': 0xE1, 'Ô': 0xE2, 'Ò': 0xE3, 'õ': 0xE4, 'Õ': 0xE5, 'µ': 0xE6,
		'Ú': 0xE9, 'Û': 0xEA, 'Ù': 0xEB, 'ý': 0xEC, 'Ý': 0xED,
		'°': 0xF8, '¨': 0xF9, '·': 0xFA, '•': 0xF9, '—': '-', '–': '-', '€': 'E',
	}
	out := make([]byte, 0, len(s))
	for _, r := range s {
		if r == '\r' || r == '\n' || r == '\t' || (r >= 0x20 && r <= 0x7E) {
			out = append(out, byte(r))
			continue
		}
		if b, ok := cpMap[r]; ok {
			out = append(out, b)
			continue
		}
		out = append(out, '?')
	}
	return out
}

func wrapReceiptText(text string, width int) []string {
	if width <= 4 {
		width = 32
	}
	var result []string
	paragraphs := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	for _, para := range paragraphs {
		para = strings.TrimSpace(para)
		if para == "" {
			continue
		}
		words := strings.Fields(para)
		var line strings.Builder
		for _, w := range words {
			wLen := utf8.RuneCountInString(w)
			lLen := utf8.RuneCountInString(line.String())
			if lLen == 0 {
				if wLen > width {
					runes := []rune(w)
					for len(runes) > width {
						result = append(result, string(runes[:width]))
						runes = runes[width:]
					}
					line.WriteString(string(runes))
				} else {
					line.WriteString(w)
				}
			} else if lLen+1+wLen <= width {
				line.WriteByte(' ')
				line.WriteString(w)
			} else {
				result = append(result, line.String())
				line.Reset()
				if wLen > width {
					runes := []rune(w)
					for len(runes) > width {
						result = append(result, string(runes[:width]))
						runes = runes[width:]
					}
					line.WriteString(string(runes))
				} else {
					line.WriteString(w)
				}
			}
		}
		if line.Len() > 0 {
			result = append(result, line.String())
		}
	}
	return result
}

func formatLRLine(left, right string, width int) string {
	l := strings.TrimSpace(left)
	r := strings.TrimSpace(right)
	lLen := utf8.RuneCountInString(l)
	rLen := utf8.RuneCountInString(r)
	if r == "" {
		return l
	}
	if lLen+1+rLen <= width {
		return l + strings.Repeat(" ", width-lLen-rLen) + r
	}
	maxLeft := width - rLen - 1
	if maxLeft > 3 && lLen > maxLeft {
		runes := []rune(l)
		l = string(runes[:maxLeft-1]) + "."
		lLen = utf8.RuneCountInString(l)
	}
	spaces := width - lLen - rLen
	if spaces < 1 {
		spaces = 1
	}
	return l + strings.Repeat(" ", spaces) + r
}

func appendEscPosQRCode(buf *bytes.Buffer, content string) {
	raw := []byte(strings.TrimSpace(content))
	if len(raw) == 0 {
		return
	}
	// Select Model 2: GS ( k pL pH cn fn n1 n2 (fn=65, n1=50, n2=0)
	buf.Write([]byte{0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00})
	// Module size 6: GS ( k 03 00 31 43 06
	buf.Write([]byte{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x06})
	// Error correction M (49): GS ( k 03 00 31 45 31
	buf.Write([]byte{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31})
	// Store data: GS ( k pL pH 31 50 30 data...
	pLen := len(raw) + 3
	pL := byte(pLen & 0xFF)
	pH := byte((pLen >> 8) & 0xFF)
	buf.Write([]byte{0x1D, 0x28, 0x6B, pL, pH, 0x31, 0x50, 0x30})
	buf.Write(raw)
	// Print QR symbol: GS ( k 03 00 31 51 30
	buf.Write([]byte{0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30})
}

func applyEscPosStyle(buf *bytes.Buffer, fontSizePx float64, bold bool, defaultFontB bool) {
	if fontSizePx > 0 && fontSizePx <= 9 {
		buf.Write([]byte{0x1B, 0x4D, 0x01}) // Font B compact
		buf.Write([]byte{0x1D, 0x21, 0x00})
	} else if fontSizePx >= 18 {
		buf.Write([]byte{0x1B, 0x4D, 0x00})
		buf.Write([]byte{0x1D, 0x21, 0x11}) // Double width + height
	} else if fontSizePx >= 14 {
		buf.Write([]byte{0x1B, 0x4D, 0x00})
		buf.Write([]byte{0x1D, 0x21, 0x01}) // Double height
	} else {
		if defaultFontB {
			buf.Write([]byte{0x1B, 0x4D, 0x01})
		} else {
			buf.Write([]byte{0x1B, 0x4D, 0x00})
		}
		buf.Write([]byte{0x1D, 0x21, 0x00})
	}
	if bold {
		buf.Write([]byte{0x1B, 0x45, 0x01})
	} else {
		buf.Write([]byte{0x1B, 0x45, 0x00})
	}
}

func padCellText(text string, width int, align string) string {
	if width <= 0 {
		return ""
	}
	runes := []rune(strings.TrimSpace(text))
	if len(runes) > width {
		if width > 2 {
			runes = append(runes[:width-1], '.')
		} else {
			runes = runes[:width]
		}
	}
	rLen := len(runes)
	if rLen == width {
		return string(runes)
	}
	gap := width - rLen
	switch align {
	case "right":
		return strings.Repeat(" ", gap) + string(runes)
	case "center":
		leftPad := gap / 2
		rightPad := gap - leftPad
		return strings.Repeat(" ", leftPad) + string(runes) + strings.Repeat(" ", rightPad)
	default:
		return string(runes) + strings.Repeat(" ", gap)
	}
}

func formatCellRawText(c PrintRenderedCell) string {
	var raw string
	switch c.Kind {
	case "kv":
		raw = strings.TrimSpace(strings.TrimSpace(c.Label) + " " + strings.TrimSpace(c.Value))
	default:
		raw = strings.TrimSpace(c.Text)
	}
	if c.Uppercase {
		raw = strings.ToUpper(raw)
	}
	return raw
}

func formatSideBySideLine(cells []PrintRenderedCell, totalCols int) string {
	n := len(cells)
	if n == 0 {
		return ""
	}
	if n == 1 {
		return formatCellRawText(cells[0])
	}
	gutters := n - 1
	availCols := totalCols - gutters
	if availCols < n*4 {
		availCols = n * 4
	}

	var sumExplicit float64
	explicitCount := 0
	for _, c := range cells {
		if c.WidthPct > 0 {
			sumExplicit += c.WidthPct
			explicitCount++
		}
	}

	widths := make([]int, n)
	usedCols := 0
	for i, c := range cells {
		var share float64
		if sumExplicit > 0 && explicitCount == n {
			share = c.WidthPct / sumExplicit
		} else if c.WidthPct > 0 && sumExplicit < 100 {
			share = c.WidthPct / 100.0
		} else if explicitCount > 0 && explicitCount < n && sumExplicit < 100 {
			share = ((100.0 - sumExplicit) / float64(n-explicitCount)) / 100.0
		} else {
			share = 1.0 / float64(n)
		}
		if i == n-1 {
			widths[i] = availCols - usedCols
		} else {
			w := int(math.Round(float64(availCols) * share))
			if w < 4 {
				w = 4
			}
			widths[i] = w
			usedCols += w
		}
	}

	var sb strings.Builder
	for i, c := range cells {
		if i > 0 {
			sb.WriteByte(' ')
		}
		sb.WriteString(padCellText(formatCellRawText(c), widths[i], c.Align))
	}
	return sb.String()
}

var defaultReceiptSections = []string{
	"company_header",
	"copy_badge",
	"order_meta",
	"customer",
	"items",
	"notes",
	"financial",
	"qr_code",
	"footer_terms",
	"signatures",
}

func normalizeReceiptSections(order []string) []string {
	valid := make(map[string]bool, len(defaultReceiptSections))
	for _, id := range defaultReceiptSections {
		valid[id] = true
	}
	seen := make(map[string]bool, len(defaultReceiptSections))
	out := make([]string, 0, len(defaultReceiptSections))
	for _, id := range order {
		if valid[id] && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	for _, id := range defaultReceiptSections {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func resolveSectionAlign(alignMap map[string]string, secID string) string {
	if alignMap != nil {
		switch strings.ToLower(strings.TrimSpace(alignMap[secID])) {
		case "left", "center", "right":
			return strings.ToLower(strings.TrimSpace(alignMap[secID]))
		}
	}
	switch secID {
	case "company_header", "copy_badge", "qr_code", "footer_terms", "signatures":
		return "center"
	default:
		return "left"
	}
}

func escPosAlignByte(align string) byte {
	switch align {
	case "center":
		return 0x01
	case "right":
		return 0x02
	default:
		return 0x00
	}
}

func buildEscPosReceipt(doc PrintDocumentPayload, paperWidthMm int, autoCut bool) []byte {
	fontB := false
	marginTopMm := 4.0
	marginBottomMm := 6.0
	marginLeftMm := 0.0
	marginRightMm := 0.0
	if doc.Style != nil {
		if (doc.Style.FontSizePx > 0 && doc.Style.FontSizePx <= 10) || strings.EqualFold(doc.Style.FontFamily, "condensed") {
			fontB = true
		}
		if doc.Style.MarginTopMm >= 0 {
			marginTopMm = doc.Style.MarginTopMm
		}
		if doc.Style.MarginBottomMm >= 0 {
			marginBottomMm = doc.Style.MarginBottomMm
		}
		if doc.Style.MarginLeftMm >= 0 {
			marginLeftMm = doc.Style.MarginLeftMm
		}
		if doc.Style.MarginRightMm >= 0 {
			marginRightMm = doc.Style.MarginRightMm
		}
	}

	cols := 48
	if paperWidthMm > 0 && paperWidthMm <= 60 {
		if fontB {
			cols = 40
		} else {
			cols = 32
		}
	} else if fontB {
		cols = 56
	}

	// Reduce available columns proportionally when horizontal margins exceed standard thermal padding (~3mm per side)
	extraMarginMm := (marginLeftMm + marginRightMm) - 6.0
	if extraMarginMm > 0 {
		cols -= int(math.Round(extraMarginMm / 2.2))
		if cols < 20 {
			cols = 20
		}
	}
	divider := strings.Repeat("-", cols) + "\n"

	var buf bytes.Buffer
	writeLine := func(s string) {
		buf.Write(encodeCP850(s))
		buf.WriteByte('\n')
	}
	writeWrapped := func(s string) {
		for _, ln := range wrapReceiptText(s, cols) {
			writeLine(ln)
		}
	}
	writeKV := func(align, left, right string) {
		if align == "left" {
			writeLine(formatLRLine(left, right, cols))
		} else {
			writeWrapped(strings.TrimSpace(left) + " " + strings.TrimSpace(right))
		}
	}

	for idx, cp := range doc.Copies {
		if idx > 0 {
			buf.WriteString("\n")
		}
		// Init printer & select CP850
		buf.Write([]byte{0x1B, 0x40})       // ESC @
		buf.Write([]byte{0x1B, 0x74, 0x02}) // ESC t 2 (CP850)
		if fontB {
			buf.Write([]byte{0x1B, 0x4D, 0x01}) // ESC M 1 (Font B compact)
		} else {
			buf.Write([]byte{0x1B, 0x4D, 0x00}) // ESC M 0 (Font A normal)
		}
		if marginLeftMm > 0 {
			dots := int(math.Round(marginLeftMm * 8.0))
			if dots < 0 {
				dots = 0
			} else if dots > 240 {
				dots = 240
			}
			buf.Write([]byte{0x1D, 0x4C, byte(dots & 0xFF), byte((dots >> 8) & 0xFF)}) // GS L nL nH
		}

		topLines := int(math.Round(marginTopMm / 3.5))
		if topLines > 10 {
			topLines = 10
		}
		for i := 0; i < topLines; i++ {
			buf.WriteByte('\n')
		}

		if len(cp.RenderedRows) > 0 {
			for _, row := range cp.RenderedRows {
				if len(row.Cells) == 0 {
					continue
				}
				if len(row.Cells) > 1 {
					maxFont := 0.0
					anyBold := false
					for _, c := range row.Cells {
						if c.FontSizePx > maxFont {
							maxFont = c.FontSizePx
						}
						if c.Bold {
							anyBold = true
						}
					}
					lineCols := cols
					if maxFont >= 18 {
						lineCols = cols / 2
						if lineCols < 12 {
							lineCols = 12
						}
					}
					buf.Write([]byte{0x1B, 0x61, 0x00})
					applyEscPosStyle(&buf, maxFont, anyBold, fontB)
					writeLine(formatSideBySideLine(row.Cells, lineCols))
					applyEscPosStyle(&buf, 11, false, fontB)
				} else {
					c := row.Cells[0]
					aByte := escPosAlignByte(c.Align)
					buf.Write([]byte{0x1B, 0x61, aByte})
					effCols := cols
					if c.FontSizePx >= 18 {
						effCols = cols / 2
						if effCols < 12 {
							effCols = 12
						}
					}
					switch c.Kind {
					case "badge":
						buf.Write([]byte{0x1D, 0x42, 0x01})
						applyEscPosStyle(&buf, c.FontSizePx, true, fontB)
						txt := strings.TrimSpace(c.Text)
						if c.Uppercase {
							txt = strings.ToUpper(txt)
						}
						writeLine(" " + txt + " ")
						applyEscPosStyle(&buf, 11, false, fontB)
						buf.Write([]byte{0x1D, 0x42, 0x00})

					case "kv":
						applyEscPosStyle(&buf, c.FontSizePx, c.Bold, fontB)
						lbl := c.Label
						val := c.Value
						if c.Uppercase {
							lbl = strings.ToUpper(lbl)
							val = strings.ToUpper(val)
						}
						if c.Align == "left" {
							writeLine(formatLRLine(lbl, val, effCols))
						} else {
							for _, ln := range wrapReceiptText(strings.TrimSpace(lbl+" "+val), effCols) {
								writeLine(ln)
							}
						}
						applyEscPosStyle(&buf, 11, false, fontB)

					case "items":
						applyEscPosStyle(&buf, c.FontSizePx, true, fontB)
						for _, ln := range wrapReceiptText(c.Text, effCols) {
							writeLine(ln)
						}
						applyEscPosStyle(&buf, c.FontSizePx, c.Bold, fontB)
						for _, sl := range c.SubLines {
							for _, ln := range wrapReceiptText(sl, effCols) {
								writeLine(ln)
							}
						}
						applyEscPosStyle(&buf, 11, false, fontB)

					case "qr":
						applyEscPosStyle(&buf, c.FontSizePx, true, fontB)
						if c.Text != "" {
							writeLine(c.Text)
						}
						applyEscPosStyle(&buf, 11, false, fontB)
						if c.QRUrl != "" {
							appendEscPosQRCode(&buf, c.QRUrl)
							buf.WriteByte('\n')
						}
						if c.TrackingToken != "" {
							writeLine("Token: " + c.TrackingToken)
						}
						writeLine("Aponte a camera para consultar")

					case "signature":
						sigWidth := effCols - 6
						if sigWidth < 16 {
							sigWidth = 16
						}
						buf.WriteString("\n\n")
						applyEscPosStyle(&buf, c.FontSizePx, c.Bold, fontB)
						writeLine(strings.Repeat("_", sigWidth))
						if c.Text != "" {
							writeWrapped(c.Text)
						}
						applyEscPosStyle(&buf, 11, false, fontB)

					default:
						applyEscPosStyle(&buf, c.FontSizePx, c.Bold, fontB)
						txt := c.Text
						if c.Uppercase {
							txt = strings.ToUpper(txt)
						}
						for _, ln := range wrapReceiptText(txt, effCols) {
							writeLine(ln)
						}
						applyEscPosStyle(&buf, 11, false, fontB)
					}
				}
				if row.DividerBottom {
					buf.Write([]byte{0x1B, 0x61, 0x00})
					applyEscPosStyle(&buf, 11, false, fontB)
					buf.WriteString(divider)
				}
			}

			buf.Write([]byte{0x1B, 0x61, 0x00})
			bottomLines := int(math.Round(marginBottomMm/3.5)) + 2
			if bottomLines < 3 {
				bottomLines = 3
			} else if bottomLines > 14 {
				bottomLines = 14
			}
			buf.WriteString(strings.Repeat("\n", bottomLines))
			if autoCut {
				buf.Write([]byte{0x1D, 0x56, 0x42, 0x03})
			}
			continue
		}

		sections := normalizeReceiptSections(cp.SectionOrder)
		renderedSections := 0
		emitDividerIfNeeded := func() {
			if renderedSections > 0 {
				buf.Write([]byte{0x1B, 0x61, 0x00})
				buf.WriteString(divider)
			}
		}

		for _, secID := range sections {
			align := resolveSectionAlign(cp.SectionAlign, secID)
			aByte := escPosAlignByte(align)

			switch secID {
			case "copy_badge":
				if strings.TrimSpace(cp.BannerTitle) == "" {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1D, 0x42, 0x01}) // White/Black reverse ON
				buf.Write([]byte{0x1B, 0x45, 0x01}) // Bold ON
				writeLine(" " + strings.ToUpper(strings.TrimSpace(cp.BannerTitle)) + " ")
				buf.Write([]byte{0x1B, 0x45, 0x00}) // Bold OFF
				buf.Write([]byte{0x1D, 0x42, 0x00}) // Reverse OFF
				renderedSections++

			case "company_header":
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1B, 0x45, 0x01}) // Bold ON
				buf.Write([]byte{0x1D, 0x21, 0x01}) // Double height
				writeLine(strings.ToUpper(cp.CompanyName))
				buf.Write([]byte{0x1D, 0x21, 0x00}) // Normal size
				buf.Write([]byte{0x1B, 0x45, 0x00}) // Bold OFF
				if cp.Slogan != "" {
					writeWrapped(cp.Slogan)
				}
				if cp.CompanyCNPJ != "" {
					writeLine("CNPJ: " + cp.CompanyCNPJ)
				}
				if cp.CompanyContact != "" {
					writeWrapped(cp.CompanyContact)
				}
				if cp.CompanyAddress != "" {
					writeWrapped(cp.CompanyAddress)
				}
				renderedSections++

			case "order_meta":
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1B, 0x45, 0x01})
				writeKV(align, "ORDEM DE SERVIÇO:", cp.OrderNumber)
				buf.Write([]byte{0x1B, 0x45, 0x00})
				if cp.OrderDateValue != "" {
					label := cp.OrderDateLabel
					if label == "" {
						label = "Data:"
					}
					writeKV(align, label, cp.OrderDateValue)
				}
				if cp.AttendantName != "" {
					label := cp.AttendantLabel
					if label == "" {
						label = "Atendente:"
					}
					writeKV(align, label, cp.AttendantName)
				}
				if cp.TechnicianName != "" {
					writeKV(align, "Técnico:", cp.TechnicianName)
				}
				renderedSections++

			case "customer":
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1B, 0x45, 0x01})
				writeWrapped("CLIENTE: " + strings.ToUpper(cp.CustomerName))
				buf.Write([]byte{0x1B, 0x45, 0x00})
				if cp.CustomerPhone != "" {
					writeLine("Fone: " + cp.CustomerPhone)
				}
				if cp.CustomerDocument != "" {
					writeLine("Doc: " + cp.CustomerDocument)
				}
				if cp.ReceiverLine != "" {
					writeWrapped(cp.ReceiverLine)
				}
				renderedSections++

			case "items":
				if len(cp.Items) == 0 {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1B, 0x45, 0x01})
				writeLine(fmt.Sprintf("ITENS / EQUIPAMENTOS (%d):", len(cp.Items)))
				buf.Write([]byte{0x1B, 0x45, 0x00})
				for _, it := range cp.Items {
					buf.Write([]byte{0x1B, 0x45, 0x01})
					if cp.ShowPrices && it.Total != "" {
						writeKV(align, it.Title, it.Total)
					} else {
						writeWrapped(it.Title)
					}
					buf.Write([]byte{0x1B, 0x45, 0x00})
					if it.Identifier != "" {
						writeWrapped("  " + it.Identifier)
					}
					for _, srv := range it.Services {
						writeWrapped("  - " + srv)
					}
					if it.ReportedIssue != "" {
						writeWrapped("  Defeito: " + it.ReportedIssue)
					}
					if it.Checklist != "" {
						writeWrapped("  Checklist: " + it.Checklist)
					}
					if it.Accessories != "" {
						writeWrapped("  Acessórios: " + it.Accessories)
					}
				}
				renderedSections++

			case "notes":
				if cp.OrderNotes == "" && cp.DeliveryNotes == "" {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				if cp.OrderNotes != "" {
					writeWrapped("Obs. OS: " + cp.OrderNotes)
				}
				if cp.DeliveryNotes != "" {
					writeWrapped("Obs. Entrega: " + cp.DeliveryNotes)
				}
				renderedSections++

			case "financial":
				if !cp.ShowPrices && !cp.ShowPaymentDetails {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				if cp.ShowPrices {
					if cp.SubtotalText != "" {
						writeKV(align, "Subtotal:", cp.SubtotalText)
					}
					if cp.DiscountText != "" {
						writeKV(align, "Desconto:", "- "+cp.DiscountText)
					}
					if cp.SurchargeText != "" {
						writeKV(align, "Acréscimo / Taxa Extra:", "+ "+cp.SurchargeText)
					}
					buf.Write([]byte{0x1B, 0x45, 0x01})
					totLabel := cp.TotalLabel
					if totLabel == "" {
						totLabel = "VALOR TOTAL:"
					}
					writeKV(align, totLabel, cp.TotalText)
					buf.Write([]byte{0x1B, 0x45, 0x00})
				}
				if cp.ShowPaymentDetails {
					if cp.PaidText != "" {
						pLabel := cp.PaidLabel
						if pLabel == "" {
							pLabel = "Valor Pago:"
						}
						writeKV(align, pLabel, cp.PaidText)
					}
					if cp.RemainingText != "" {
						buf.Write([]byte{0x1B, 0x45, 0x01})
						writeKV(align, "Saldo na Retirada:", cp.RemainingText)
						buf.Write([]byte{0x1B, 0x45, 0x00})
					}
					if cp.DeliveryStatusText != "" {
						buf.Write([]byte{0x1B, 0x45, 0x01})
						writeKV(align, "STATUS:", cp.DeliveryStatusText)
						buf.Write([]byte{0x1B, 0x45, 0x00})
					}
				}
				renderedSections++

			case "qr_code":
				if cp.QRUrl == "" {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				buf.Write([]byte{0x1B, 0x45, 0x01})
				writeLine("ACOMPANHE O STATUS ONLINE:")
				buf.Write([]byte{0x1B, 0x45, 0x00})
				appendEscPosQRCode(&buf, cp.QRUrl)
				buf.WriteByte('\n')
				if cp.TrackingToken != "" {
					writeLine("Token: " + cp.TrackingToken)
				}
				writeLine("Aponte a camera para consultar")
				renderedSections++

			case "footer_terms":
				if cp.FooterTerms == "" {
					continue
				}
				emitDividerIfNeeded()
				buf.Write([]byte{0x1B, 0x61, aByte})
				writeWrapped(cp.FooterTerms)
				renderedSections++

			case "signatures":
				if !cp.ShowCustomerSignature && !cp.ShowAttendantSignature {
					continue
				}
				buf.WriteString("\n")
				buf.Write([]byte{0x1B, 0x61, aByte})
				sigWidth := cols - 6
				if sigWidth < 20 {
					sigWidth = 20
				}
				sigLine := strings.Repeat("_", sigWidth)
				if cp.ShowCustomerSignature {
					buf.WriteString("\n\n")
					writeLine(sigLine)
					sigLabel := cp.CustomerSignatureLabel
					if sigLabel == "" {
						sigLabel = "Assinatura do Cliente"
					}
					writeWrapped(sigLabel)
				}
				if cp.ShowAttendantSignature {
					buf.WriteString("\n\n")
					writeLine(sigLine)
					writeLine("Responsavel / Oficina")
				}
				renderedSections++
			}
		}

		buf.Write([]byte{0x1B, 0x61, 0x00})
		bottomLines := int(math.Round(marginBottomMm/3.5)) + 2
		if bottomLines < 3 {
			bottomLines = 3
		} else if bottomLines > 14 {
			bottomLines = 14
		}
		buf.WriteString(strings.Repeat("\n", bottomLines))
		if autoCut {
			buf.Write([]byte{0x1D, 0x56, 0x42, 0x03}) // GS V 66 3 (partial cut with feed)
		}
	}

	return buf.Bytes()
}

// buildPlainTextPages creates formatted monospace lines per copy for any Windows GDI printer (A4/Laser/Inkjet/Thermal driver).
func buildPlainTextPages(doc PrintDocumentPayload, cols int) [][]string {
	if cols < 40 {
		cols = 58
	}
	divider := strings.Repeat("-", cols)
	pages := make([][]string, 0, len(doc.Copies))

	for _, cp := range doc.Copies {
		var lines []string
		addWrapped := func(s string) {
			lines = append(lines, wrapReceiptText(s, cols)...)
		}

		if len(cp.RenderedRows) > 0 {
			for _, row := range cp.RenderedRows {
				if len(row.Cells) == 0 {
					continue
				}
				if len(row.Cells) > 1 {
					lines = append(lines, formatSideBySideLine(row.Cells, cols))
				} else {
					c := row.Cells[0]
					switch c.Kind {
					case "badge":
						txt := strings.TrimSpace(c.Text)
						if c.Uppercase {
							txt = strings.ToUpper(txt)
						}
						lines = append(lines, "[ "+txt+" ]")
					case "kv":
						lbl := c.Label
						val := c.Value
						if c.Uppercase {
							lbl = strings.ToUpper(lbl)
							val = strings.ToUpper(val)
						}
						lines = append(lines, formatLRLine(lbl, val, cols))
					case "items":
						lines = append(lines, c.Text)
						for _, sl := range c.SubLines {
							addWrapped(sl)
						}
					case "qr":
						if c.QRUrl != "" {
							lines = append(lines, "ACOMPANHE ONLINE: "+c.QRUrl)
						}
						if c.TrackingToken != "" {
							lines = append(lines, "Token: "+c.TrackingToken)
						}
					case "signature":
						lines = append(lines, "", "", strings.Repeat("_", 42), c.Text)
					default:
						txt := c.Text
						if c.Uppercase {
							txt = strings.ToUpper(txt)
						}
						addWrapped(txt)
					}
				}
				if row.DividerBottom {
					lines = append(lines, divider)
				}
			}
			pages = append(pages, lines)
			continue
		}

		renderedSections := 0
		emitDividerIfNeeded := func() {
			if renderedSections > 0 {
				lines = append(lines, divider)
			}
		}

		for _, secID := range normalizeReceiptSections(cp.SectionOrder) {
			switch secID {
			case "copy_badge":
				if cp.BannerTitle != "" {
					emitDividerIfNeeded()
					lines = append(lines, "[ "+strings.ToUpper(cp.BannerTitle)+" ]")
					renderedSections++
				}

			case "company_header":
				emitDividerIfNeeded()
				lines = append(lines, strings.ToUpper(cp.CompanyName))
				if cp.Slogan != "" {
					addWrapped(cp.Slogan)
				}
				if cp.CompanyCNPJ != "" {
					lines = append(lines, "CNPJ: "+cp.CompanyCNPJ)
				}
				if cp.CompanyContact != "" {
					addWrapped(cp.CompanyContact)
				}
				if cp.CompanyAddress != "" {
					addWrapped(cp.CompanyAddress)
				}
				renderedSections++

			case "order_meta":
				emitDividerIfNeeded()
				lines = append(lines, formatLRLine("ORDEM DE SERVICO:", cp.OrderNumber, cols))
				if cp.OrderDateValue != "" {
					lines = append(lines, formatLRLine(cp.OrderDateLabel, cp.OrderDateValue, cols))
				}
				if cp.AttendantName != "" {
					lines = append(lines, formatLRLine(cp.AttendantLabel, cp.AttendantName, cols))
				}
				if cp.TechnicianName != "" {
					lines = append(lines, formatLRLine("Tecnico Responsavel:", cp.TechnicianName, cols))
				}
				renderedSections++

			case "customer":
				emitDividerIfNeeded()
				addWrapped("CLIENTE: " + strings.ToUpper(cp.CustomerName))
				if cp.CustomerPhone != "" {
					lines = append(lines, "Fone: "+cp.CustomerPhone)
				}
				if cp.CustomerDocument != "" {
					lines = append(lines, "Doc: "+cp.CustomerDocument)
				}
				if cp.ReceiverLine != "" {
					addWrapped(cp.ReceiverLine)
				}
				renderedSections++

			case "items":
				if len(cp.Items) > 0 {
					emitDividerIfNeeded()
					lines = append(lines, fmt.Sprintf("ITENS / EQUIPAMENTOS (%d):", len(cp.Items)))
					for _, it := range cp.Items {
						if cp.ShowPrices && it.Total != "" {
							lines = append(lines, formatLRLine(it.Title, it.Total, cols))
						} else {
							addWrapped(it.Title)
						}
						if it.Identifier != "" {
							addWrapped("  " + it.Identifier)
						}
						for _, srv := range it.Services {
							addWrapped("  - " + srv)
						}
						if it.ReportedIssue != "" {
							addWrapped("  Defeito: " + it.ReportedIssue)
						}
						if it.Checklist != "" {
							addWrapped("  Checklist: " + it.Checklist)
						}
						if it.Accessories != "" {
							addWrapped("  Acessorios: " + it.Accessories)
						}
					}
					renderedSections++
				}

			case "notes":
				if cp.OrderNotes != "" || cp.DeliveryNotes != "" {
					emitDividerIfNeeded()
					if cp.OrderNotes != "" {
						addWrapped("Obs. OS: " + cp.OrderNotes)
					}
					if cp.DeliveryNotes != "" {
						addWrapped("Obs. Entrega: " + cp.DeliveryNotes)
					}
					renderedSections++
				}

			case "financial":
				if cp.ShowPrices || cp.ShowPaymentDetails {
					emitDividerIfNeeded()
					if cp.ShowPrices {
						if cp.SubtotalText != "" {
							lines = append(lines, formatLRLine("Subtotal:", cp.SubtotalText, cols))
						}
						if cp.DiscountText != "" {
							lines = append(lines, formatLRLine("Desconto:", "- "+cp.DiscountText, cols))
						}
						if cp.SurchargeText != "" {
							lines = append(lines, formatLRLine("Acrescimo / Taxa Extra:", "+ "+cp.SurchargeText, cols))
						}
						lines = append(lines, formatLRLine(cp.TotalLabel, cp.TotalText, cols))
					}
					if cp.ShowPaymentDetails {
						if cp.PaidText != "" {
							lines = append(lines, formatLRLine(cp.PaidLabel, cp.PaidText, cols))
						}
						if cp.RemainingText != "" {
							lines = append(lines, formatLRLine("Saldo na Retirada:", cp.RemainingText, cols))
						}
						if cp.DeliveryStatusText != "" {
							lines = append(lines, formatLRLine("STATUS:", cp.DeliveryStatusText, cols))
						}
					}
					renderedSections++
				}

			case "qr_code":
				if cp.QRUrl != "" {
					emitDividerIfNeeded()
					lines = append(lines, "ACOMPANHE ONLINE: "+cp.QRUrl)
					if cp.TrackingToken != "" {
						lines = append(lines, "Token: "+cp.TrackingToken)
					}
					renderedSections++
				}

			case "footer_terms":
				if cp.FooterTerms != "" {
					emitDividerIfNeeded()
					addWrapped(cp.FooterTerms)
					renderedSections++
				}

			case "signatures":
				if cp.ShowCustomerSignature || cp.ShowAttendantSignature {
					if cp.ShowCustomerSignature {
						lines = append(lines, "", "", strings.Repeat("_", 42), cp.CustomerSignatureLabel)
					}
					if cp.ShowAttendantSignature {
						lines = append(lines, "", "", strings.Repeat("_", 42), "Responsavel / Oficina")
					}
					renderedSections++
				}
			}
		}

		pages = append(pages, lines)
	}
	return pages
}

type printerValidationError struct {
	msg string
}

func (e *printerValidationError) Error() string {
	return e.msg
}

func isPrivateRFC1918(ip net.IP) bool {
	if ip == nil {
		return false
	}
	v4 := ip.To4()
	if v4 == nil {
		return false
	}
	if v4[0] == 10 {
		return true
	}
	if v4[0] == 172 && v4[1] >= 16 && v4[1] <= 31 {
		return true
	}
	if v4[0] == 192 && v4[1] == 168 {
		return true
	}
	return false
}

func (h *HubServer) validatePrinterNetworkTarget(host string, port int) (string, error) {
	cleanHost := strings.TrimSpace(host)
	if cleanHost == "" {
		return "", &printerValidationError{msg: "IP ou hostname da impressora de rede nao informado"}
	}
	if h.allowLoopbackPrintForTest && cleanHost == "127.0.0.1" {
		if port <= 0 || port > 65535 {
			return "", &printerValidationError{msg: "Porta TCP de impressora invalida"}
		}
		return "127.0.0.1", nil
	}
	if port != 9100 && (port < 9101 || port > 9109) {
		return "", &printerValidationError{msg: "Porta de impressora de rede nao permitida (use apenas 9100-9109)"}
	}
	if ip := net.ParseIP(cleanHost); ip != nil {
		if !isPrivateRFC1918(ip) {
			return "", &printerValidationError{msg: "Endereco da impressora fora da rede local privada RFC1918"}
		}
		return ip.To4().String(), nil
	}
	ips, err := net.LookupIP(cleanHost)
	if err != nil || len(ips) == 0 {
		return "", &printerValidationError{msg: "Nao foi possivel resolver hostname da impressora na rede local"}
	}
	var chosen string
	for _, resolved := range ips {
		if !isPrivateRFC1918(resolved) {
			return "", &printerValidationError{msg: "Hostname resolveu para IP fora da rede local privada RFC1918"}
		}
		if chosen == "" {
			chosen = resolved.To4().String()
		}
	}
	if chosen == "" {
		return "", &printerValidationError{msg: "Nenhum IPv4 privado valido encontrado para a impressora"}
	}
	return chosen, nil
}

func printRawNetwork(resolvedIP string, port int, data []byte) error {
	cleanHost := strings.TrimSpace(resolvedIP)
	if cleanHost == "" {
		return &printerValidationError{msg: "IP da impressora de rede nao informado"}
	}
	if port <= 0 {
		port = 9100
	}
	addr := net.JoinHostPort(cleanHost, fmt.Sprintf("%d", port))
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		return fmt.Errorf("nao foi possivel conectar na impressora %s: %w", addr, err)
	}
	defer conn.Close()
	_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))

	written := 0
	for written < len(data) {
		n, err := conn.Write(data[written:])
		if err != nil {
			return fmt.Errorf("erro ao enviar dados para impressora %s: %w", addr, err)
		}
		written += n
	}
	return nil
}

func (h *HubServer) dispatchPrintRequest(req PrintRequest) (string, int, error) {
	if len(req.Document.Copies) == 0 {
		return "", 0, fmt.Errorf("nenhuma via para imprimir")
	}
	mode := strings.ToUpper(strings.TrimSpace(req.Mode))
	if mode == "" {
		mode = "ESC_POS_NETWORK"
	}
	paperMm := req.PaperWidthMm
	if paperMm != 58 && paperMm != 80 {
		paperMm = 80
	}
	autoCut := true
	if req.AutoCut != nil {
		autoCut = *req.AutoCut
	}
	docTitle := "AgilOS Comanda"
	if strings.TrimSpace(req.Document.OrderNumber) != "" {
		docTitle = "AgilOS OS #" + strings.TrimSpace(req.Document.OrderNumber)
	}

	switch mode {
	case "ESC_POS_NETWORK":
		port := req.NetworkPort
		if port <= 0 {
			port = 9100
		}
		resolvedIP, valErr := h.validatePrinterNetworkTarget(req.NetworkHost, port)
		if valErr != nil {
			return "", 0, valErr
		}
		raw := buildEscPosReceipt(req.Document, paperMm, autoCut)
		target := fmt.Sprintf("%s:%d", strings.TrimSpace(req.NetworkHost), port)
		if err := printRawNetwork(resolvedIP, port, raw); err != nil {
			return target, 0, err
		}
		return target, len(raw), nil

	case "ESC_POS_WINDOWS":
		printerName := strings.TrimSpace(req.PrinterName)
		if printerName == "" {
			return "", 0, fmt.Errorf("nome da impressora Windows nao informado")
		}
		raw := buildEscPosReceipt(req.Document, paperMm, autoCut)
		if err := printRawWindows(printerName, raw, docTitle); err != nil {
			return printerName, 0, err
		}
		return printerName, len(raw), nil

	case "WINDOWS_GDI":
		printerName := strings.TrimSpace(req.PrinterName)
		if printerName == "" {
			return "", 0, fmt.Errorf("nome da impressora Windows nao informado")
		}
		pages := buildPlainTextPages(req.Document, 64)
		if err := printTextGDIWindows(printerName, docTitle, pages, req.Document.Style); err != nil {
			return printerName, 0, err
		}
		totalChars := 0
		for _, p := range pages {
			for _, ln := range p {
				totalChars += len(ln)
			}
		}
		return printerName, totalChars, nil

	default:
		return "", 0, fmt.Errorf("modo de impressao nao suportado: %s", mode)
	}
}

func (h *HubServer) handleListPrinters(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}
	printers, defName, err := listSystemPrinters()
	if err != nil {
		log.Printf("[Hub LAN] listSystemPrinters erro: %v", err)
		h.sendJSON(w, r, http.StatusInternalServerError, map[string]any{
			"ok":    false,
			"error": "Falha ao consultar impressoras locais.",
		})
		return
	}
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":             true,
		"printers":       printers,
		"defaultPrinter": defName,
	})
}

func (h *HubServer) handlePrint(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "Falha ao ler payload de impressao"})
		return
	}
	var req PrintRequest
	if err := json.Unmarshal(body, &req); err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido para impressao"})
		return
	}

	target, bytesWritten, err := h.dispatchPrintRequest(req)
	if err != nil {
		status := http.StatusBadGateway
		clientMsg := "Falha ao comunicar com a impressora."
		var valErr *printerValidationError
		if errors.As(err, &valErr) {
			status = http.StatusBadRequest
			clientMsg = err.Error()
		} else {
			log.Printf("[Hub LAN] erro na impressao (%s): %v", req.Mode, err)
		}
		h.sendJSON(w, r, status, map[string]any{
			"ok":    false,
			"error": clientMsg,
		})
		return
	}
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":           true,
		"mode":         req.Mode,
		"target":       target,
		"bytesWritten": bytesWritten,
	})
}

func (h *HubServer) handlePrintTest(w http.ResponseWriter, r *http.Request) {
	if ok, msg := h.checkAuthorized(r); !ok {
		h.sendJSON(w, r, http.StatusUnauthorized, map[string]any{"ok": false, "error": msg})
		return
	}
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "Falha ao ler requisicao de teste"})
		return
	}
	var req PrintRequest
	if err := json.Unmarshal(body, &req); err != nil {
		h.sendJSON(w, r, http.StatusBadRequest, map[string]any{"ok": false, "error": "JSON invalido"})
		return
	}

	h.mu.RLock()
	compName := h.config.CompanyName
	h.mu.RUnlock()
	if strings.TrimSpace(compName) == "" {
		compName = "Agil OS"
	}

	targetDesc := strings.TrimSpace(req.PrinterName)
	if strings.EqualFold(req.Mode, "ESC_POS_NETWORK") {
		port := req.NetworkPort
		if port <= 0 {
			port = 9100
		}
		targetDesc = fmt.Sprintf("Rede %s:%d", strings.TrimSpace(req.NetworkHost), port)
	}

	req.Document = PrintDocumentPayload{
		OrderNumber: "TESTE-HUB",
		DocType:     "test",
		Copies: []PrintCopyPayload{
			{
				CopyNumber:     1,
				BannerTitle:    "TESTE DE IMPRESSÃO DIRETA",
				CompanyName:    compName,
				Slogan:         "AgilOS Hub Local v" + appVersion,
				OrderNumber:    "TESTE-001",
				OrderDateLabel: "Data/Hora:",
				OrderDateValue: time.Now().Format("02/01/2006 15:04:05"),
				AttendantLabel: "Destino:",
				AttendantName:  targetDesc,
				CustomerName:   "Teste de Acentuação & Corte",
				OrderNotes:     "Caracteres PT-BR: á é í ó ú ã õ ç Á É Í Ó Ú Ã Õ Ç Nº 1º",
				ShowPrices:     true,
				SubtotalText:   "R$ 50,00",
				SurchargeText:  "R$ 10,00",
				TotalLabel:     "TOTAL TESTE:",
				TotalText:      "R$ 60,00",
				FooterTerms:    "Impressao direta configurada com sucesso! Sem Ctrl+P.",
			},
		},
	}

	target, bytesWritten, err := h.dispatchPrintRequest(req)
	if err != nil {
		status := http.StatusBadGateway
		clientMsg := "Falha ao comunicar com a impressora."
		var valErr *printerValidationError
		if errors.As(err, &valErr) {
			status = http.StatusBadRequest
			clientMsg = err.Error()
		} else {
			log.Printf("[Hub LAN] erro na impressao (%s): %v", req.Mode, err)
		}
		h.sendJSON(w, r, status, map[string]any{
			"ok":    false,
			"error": clientMsg,
		})
		return
	}
	h.sendJSON(w, r, http.StatusOK, map[string]any{
		"ok":           true,
		"mode":         req.Mode,
		"target":       target,
		"bytesWritten": bytesWritten,
	})
}
