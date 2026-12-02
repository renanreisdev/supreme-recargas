//go:build windows

package main

import (
	"fmt"
	"strings"
	"syscall"
	"unsafe"
)

var (
	winspool = syscall.NewLazyDLL("winspool.drv")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")

	procEnumPrintersW     = winspool.NewProc("EnumPrintersW")
	procGetDefaultPrinter = winspool.NewProc("GetDefaultPrinterW")
	procOpenPrinterW      = winspool.NewProc("OpenPrinterW")
	procClosePrinter      = winspool.NewProc("ClosePrinter")
	procStartDocPrinterW  = winspool.NewProc("StartDocPrinterW")
	procEndDocPrinter     = winspool.NewProc("EndDocPrinter")
	procStartPagePrinter  = winspool.NewProc("StartPagePrinter")
	procEndPagePrinter    = winspool.NewProc("EndPagePrinter")
	procWritePrinter      = winspool.NewProc("WritePrinter")

	procCreateDCW     = gdi32.NewProc("CreateDCW")
	procDeleteDC      = gdi32.NewProc("DeleteDC")
	procStartDocW     = gdi32.NewProc("StartDocW")
	procEndDoc        = gdi32.NewProc("EndDoc")
	procStartPage     = gdi32.NewProc("StartPage")
	procEndPage       = gdi32.NewProc("EndPage")
	procTextOutW      = gdi32.NewProc("TextOutW")
	procCreateFontW   = gdi32.NewProc("CreateFontW")
	procSelectObject  = gdi32.NewProc("SelectObject")
	procDeleteObject  = gdi32.NewProc("DeleteObject")
	procGetDeviceCaps = gdi32.NewProc("GetDeviceCaps")
)

const (
	printerEnumLocal       = 0x00000002
	printerEnumConnections = 0x00000004
	printerAttributeShared = 0x00000008
	printerAttributeNet    = 0x00000010

	gdiLogPixelsY = 90
	gdiVertRes    = 10
	gdiHorzRes    = 8
	fwNormal      = 400
	defaultChar   = 1
	fixedPitchFF  = 0x31 // FIXED_PITCH | FF_MODERN
)

type printerInfo4W struct {
	PrinterName *uint16
	ServerName  *uint16
	Attributes  uint32
}

type docInfo1W struct {
	DocName    *uint16
	OutputFile *uint16
	Datatype   *uint16
}

type gdiDocInfoW struct {
	CbSize   int32
	DocName  *uint16
	Output   *uint16
	Datatype *uint16
	FwType   uint32
}

func utf16PtrToString(p *uint16) string {
	if p == nil {
		return ""
	}
	return syscall.UTF16ToString((*[1 << 15]uint16)(unsafe.Pointer(p))[:])
}

func getDefaultWindowsPrinterName() string {
	var needed uint32
	_, _, _ = procGetDefaultPrinter.Call(0, uintptr(unsafe.Pointer(&needed)))
	if needed == 0 {
		return ""
	}
	buf := make([]uint16, needed)
	r1, _, _ := procGetDefaultPrinter.Call(
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&needed)),
	)
	if r1 == 0 {
		return ""
	}
	return strings.TrimSpace(syscall.UTF16ToString(buf))
}

func listSystemPrinters() ([]PrinterInfo, string, error) {
	defaultName := getDefaultWindowsPrinterName()
	flags := uintptr(printerEnumLocal | printerEnumConnections)

	var pcbNeeded uint32
	var pcReturned uint32
	// Level 4 reads local registry / spooler cache without probing offline network devices
	_, _, _ = procEnumPrintersW.Call(
		flags,
		0,
		4,
		0,
		0,
		uintptr(unsafe.Pointer(&pcbNeeded)),
		uintptr(unsafe.Pointer(&pcReturned)),
	)

	if pcbNeeded == 0 {
		return []PrinterInfo{}, defaultName, nil
	}

	buf := make([]byte, pcbNeeded)
	r1, _, err := procEnumPrintersW.Call(
		flags,
		0,
		4,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(pcbNeeded),
		uintptr(unsafe.Pointer(&pcbNeeded)),
		uintptr(unsafe.Pointer(&pcReturned)),
	)
	if r1 == 0 {
		return nil, defaultName, fmt.Errorf("EnumPrintersW falhou: %v", err)
	}

	count := int(pcReturned)
	if count == 0 {
		return []PrinterInfo{}, defaultName, nil
	}

	entries := unsafe.Slice((*printerInfo4W)(unsafe.Pointer(&buf[0])), count)
	out := make([]PrinterInfo, 0, count)
	for _, e := range entries {
		name := strings.TrimSpace(utf16PtrToString(e.PrinterName))
		if name == "" {
			continue
		}
		server := strings.TrimSpace(utf16PtrToString(e.ServerName))
		isNet := (e.Attributes&printerAttributeNet) != 0 || server != "" || strings.HasPrefix(name, `\\`)
		out = append(out, PrinterInfo{
			Name:       name,
			IsDefault:  strings.EqualFold(name, defaultName),
			IsNetwork:  isNet,
			IsShared:   (e.Attributes & printerAttributeShared) != 0,
			ServerName: server,
		})
	}
	return out, defaultName, nil
}

func printRawWindows(printerName string, data []byte, docName string) error {
	pNameW, err := syscall.UTF16PtrFromString(printerName)
	if err != nil {
		return fmt.Errorf("nome da impressora invalido: %w", err)
	}
	if strings.TrimSpace(docName) == "" {
		docName = "AgilOS Comanda"
	}
	dNameW, _ := syscall.UTF16PtrFromString(docName)
	rawTypeW, _ := syscall.UTF16PtrFromString("RAW")

	var hPrinter uintptr
	r1, _, callErr := procOpenPrinterW.Call(
		uintptr(unsafe.Pointer(pNameW)),
		uintptr(unsafe.Pointer(&hPrinter)),
		0,
	)
	if r1 == 0 || hPrinter == 0 {
		return fmt.Errorf("nao foi possivel abrir impressora '%s': %v", printerName, callErr)
	}
	defer procClosePrinter.Call(hPrinter)

	di := docInfo1W{
		DocName:    dNameW,
		OutputFile: nil,
		Datatype:   rawTypeW,
	}
	docID, _, startErr := procStartDocPrinterW.Call(
		hPrinter,
		1,
		uintptr(unsafe.Pointer(&di)),
	)
	if docID == 0 {
		return fmt.Errorf("StartDocPrinterW falhou para '%s': %v", printerName, startErr)
	}
	defer procEndDocPrinter.Call(hPrinter)

	pgOk, _, pgErr := procStartPagePrinter.Call(hPrinter)
	if pgOk == 0 {
		return fmt.Errorf("StartPagePrinter falhou para '%s': %v", printerName, pgErr)
	}
	defer procEndPagePrinter.Call(hPrinter)

	offset := 0
	for offset < len(data) {
		var written uint32
		wOk, _, wErr := procWritePrinter.Call(
			hPrinter,
			uintptr(unsafe.Pointer(&data[offset])),
			uintptr(len(data)-offset),
			uintptr(unsafe.Pointer(&written)),
		)
		if wOk == 0 || written == 0 {
			return fmt.Errorf("WritePrinter falhou para '%s': %v", printerName, wErr)
		}
		offset += int(written)
	}
	return nil
}

func printTextGDIWindows(printerName string, docName string, pages [][]string) error {
	driverW, _ := syscall.UTF16PtrFromString("WINSPOOL")
	deviceW, err := syscall.UTF16PtrFromString(printerName)
	if err != nil {
		return fmt.Errorf("nome da impressora invalido: %w", err)
	}

	hdc, _, dcErr := procCreateDCW.Call(
		uintptr(unsafe.Pointer(driverW)),
		uintptr(unsafe.Pointer(deviceW)),
		0,
		0,
	)
	if hdc == 0 {
		return fmt.Errorf("CreateDCW falhou para '%s': %v", printerName, dcErr)
	}
	defer procDeleteDC.Call(hdc)

	if strings.TrimSpace(docName) == "" {
		docName = "AgilOS Comanda"
	}
	dNameW, _ := syscall.UTF16PtrFromString(docName)
	di := gdiDocInfoW{
		CbSize:  int32(unsafe.Sizeof(gdiDocInfoW{})),
		DocName: dNameW,
	}

	docRes, _, startErr := procStartDocW.Call(hdc, uintptr(unsafe.Pointer(&di)))
	if int32(docRes) <= 0 {
		return fmt.Errorf("StartDocW falhou para '%s': %v", printerName, startErr)
	}
	defer procEndDoc.Call(hdc)

	dpiY, _, _ := procGetDeviceCaps.Call(hdc, gdiLogPixelsY)
	if dpiY == 0 {
		dpiY = 300
	}
	vertRes, _, _ := procGetDeviceCaps.Call(hdc, gdiVertRes)
	if vertRes == 0 {
		vertRes = 3200
	}

	fontHeight := -int32((10 * int(dpiY)) / 72)
	faceW, _ := syscall.UTF16PtrFromString("Consolas")
	hFont, _, _ := procCreateFontW.Call(
		uintptr(fontHeight),
		0,
		0,
		0,
		fwNormal,
		0,
		0,
		0,
		defaultChar,
		0,
		0,
		0,
		fixedPitchFF,
		uintptr(unsafe.Pointer(faceW)),
	)
	var oldObj uintptr
	if hFont != 0 {
		oldObj, _, _ = procSelectObject.Call(hdc, hFont)
		defer func() {
			if oldObj != 0 {
				procSelectObject.Call(hdc, oldObj)
			}
			procDeleteObject.Call(hFont)
		}()
	}

	marginX := int(dpiY) / 3
	marginY := int(dpiY) / 3
	lineStep := int(float64(-fontHeight) * 1.35)
	if lineStep < 14 {
		lineStep = 14
	}
	maxY := int(vertRes) - marginY

	for _, copyLines := range pages {
		pgRes, _, pgErr := procStartPage.Call(hdc)
		if int32(pgRes) <= 0 {
			return fmt.Errorf("StartPage falhou: %v", pgErr)
		}
		y := marginY
		for _, ln := range copyLines {
			if y+lineStep > maxY {
				procEndPage.Call(hdc)
				pgRes2, _, pgErr2 := procStartPage.Call(hdc)
				if int32(pgRes2) <= 0 {
					return fmt.Errorf("StartPage falhou na paginacao: %v", pgErr2)
				}
				y = marginY
			}
			if ln != "" {
				u16 := syscall.StringToUTF16(ln)
				charLen := len(u16) - 1
				if charLen > 0 {
					procTextOutW.Call(
						hdc,
						uintptr(marginX),
						uintptr(y),
						uintptr(unsafe.Pointer(&u16[0])),
						uintptr(charLen),
					)
				}
			}
			y += lineStep
		}
		procEndPage.Call(hdc)
	}

	return nil
}
