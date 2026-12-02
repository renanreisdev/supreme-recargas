//go:build windows

package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"os/signal"
	"runtime"
	"sync"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	procGetModuleHandleW        = kernel32.NewProc("GetModuleHandleW")
	procGlobalAlloc             = kernel32.NewProc("GlobalAlloc")
	procGlobalLock              = kernel32.NewProc("GlobalLock")
	procGlobalUnlock            = kernel32.NewProc("GlobalUnlock")
	procGlobalFree              = kernel32.NewProc("GlobalFree")
	procRegisterClassExW        = user32.NewProc("RegisterClassExW")
	procCreateWindowExW         = user32.NewProc("CreateWindowExW")
	procDefWindowProcW          = user32.NewProc("DefWindowProcW")
	procDestroyWindow           = user32.NewProc("DestroyWindow")
	procPostQuitMessage         = user32.NewProc("PostQuitMessage")
	procPostMessageW            = user32.NewProc("PostMessageW")
	procGetMessageW             = user32.NewProc("GetMessageW")
	procTranslateMessage        = user32.NewProc("TranslateMessage")
	procDispatchMessageW        = user32.NewProc("DispatchMessageW")
	procRegisterWindowMessageW  = user32.NewProc("RegisterWindowMessageW")
	procLoadIconW               = user32.NewProc("LoadIconW")
	procLoadCursorW             = user32.NewProc("LoadCursorW")
	procCreateIconFromResEx     = user32.NewProc("CreateIconFromResourceEx")
	procDestroyIcon             = user32.NewProc("DestroyIcon")
	procCreatePopupMenu         = user32.NewProc("CreatePopupMenu")
	procDestroyMenu             = user32.NewProc("DestroyMenu")
	procAppendMenuW             = user32.NewProc("AppendMenuW")
	procTrackPopupMenuEx        = user32.NewProc("TrackPopupMenuEx")
	procSetForegroundWindow     = user32.NewProc("SetForegroundWindow")
	procGetCursorPos            = user32.NewProc("GetCursorPos")
	procOpenClipboard           = user32.NewProc("OpenClipboard")
	procCloseClipboard          = user32.NewProc("CloseClipboard")
	procEmptyClipboard          = user32.NewProc("EmptyClipboard")
	procSetClipboardData        = user32.NewProc("SetClipboardData")
	procShellNotifyIconW        = shell32.NewProc("Shell_NotifyIconW")
	procShellExecuteW           = shell32.NewProc("ShellExecuteW")
)

const (
	wmNull           = 0x0000
	wmDestroy        = 0x0002
	wmClose          = 0x0010
	wmCommand        = 0x0111
	wmContextMenu    = 0x007B
	wmLButtonDblClk  = 0x0203
	wmRButtonUp      = 0x0205
	wmApp            = 0x8000
	wmTrayCallback   = wmApp + 1
	wmRefreshTrayTip = wmApp + 2

	nimAdd    = 0x00000000
	nimModify = 0x00000001
	nimDelete = 0x00000002

	nifMessage = 0x00000001
	nifIcon    = 0x00000002
	nifTip     = 0x00000004
	nifInfo    = 0x00000010

	niifInfo = 0x00000001

	mfString    = 0x00000000
	mfGrayed    = 0x00000001
	mfSeparator = 0x00000800

	tpmRightButton = 0x0002
	tpmBottomAlign = 0x0020

	idiApplication = 32512
	idcArrow       = 32512
	gmemMoveable   = 0x0002
	cfUnicodeText  = 13
	swShowNormal   = 1

	menuIDStatus     = 100
	menuIDOpenPanel  = 101
	menuIDCopyLanURL = 102
	menuIDOpenFolder = 103
	menuIDExit       = 104
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type winPoint struct {
	X int32
	Y int32
}

type winMsg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      winPoint
}

type winGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

type notifyIconDataW struct {
	cbSize           uint32
	hWnd             uintptr
	uID              uint32
	uFlags           uint32
	uCallbackMessage uint32
	hIcon            uintptr
	szTip            [128]uint16
	dwState          uint32
	dwStateMask      uint32
	szInfo           [256]uint16
	uVersion         uint32
	szInfoTitle      [64]uint16
	dwInfoFlags      uint32
	guidItem         winGUID
	hBalloonIcon     uintptr
}

func toUTF16Ptr(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func copyUTF16Fixed(dst []uint16, s string) {
	for i := range dst {
		dst[i] = 0
	}
	encoded := syscall.StringToUTF16(s)
	if len(encoded) > len(dst) {
		copy(dst[:len(dst)-1], encoded[:len(dst)-1])
		dst[len(dst)-1] = 0
		return
	}
	copy(dst, encoded)
}

func buildTrayIconPNG() []byte {
	const size = 32
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	bg := color.NRGBA{R: 16, G: 185, B: 129, A: 255}
	border := color.NRGBA{R: 5, G: 150, B: 105, A: 255}
	fg := color.NRGBA{R: 255, G: 255, B: 255, A: 255}

	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			dx := 0
			dy := 0
			if x < 6 {
				dx = 6 - x
			} else if x >= size-6 {
				dx = x - (size - 7)
			}
			if y < 6 {
				dy = 6 - y
			} else if y >= size-6 {
				dy = y - (size - 7)
			}
			if dx*dx+dy*dy <= 36 {
				if dx*dx+dy*dy >= 24 || x == 0 || x == size-1 || y == 0 || y == size-1 {
					img.SetNRGBA(x, y, border)
				} else {
					img.SetNRGBA(x, y, bg)
				}
			}
		}
	}

	// Draw crisp stylized "A" + hub dot inside the 32x32 badge
	for y := 7; y <= 24; y++ {
		halfSpan := (y - 7) * 8 / 17
		leftCenter := 16 - halfSpan
		rightCenter := 16 + halfSpan
		for x := leftCenter - 1; x <= leftCenter+1; x++ {
			if x >= 4 && x < size-4 {
				img.SetNRGBA(x, y, fg)
			}
		}
		for x := rightCenter - 1; x <= rightCenter+1; x++ {
			if x >= 4 && x < size-4 {
				img.SetNRGBA(x, y, fg)
			}
		}
		if y >= 17 && y <= 19 {
			for x := leftCenter; x <= rightCenter; x++ {
				img.SetNRGBA(x, y, fg)
			}
		}
	}

	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func createTrayIcon() (uintptr, bool) {
	pngBytes := buildTrayIconPNG()
	if len(pngBytes) > 0 {
		hIcon, _, _ := procCreateIconFromResEx.Call(
			uintptr(unsafe.Pointer(&pngBytes[0])),
			uintptr(len(pngBytes)),
			1,
			0x00030000,
			32,
			32,
			0,
		)
		if hIcon != 0 {
			return hIcon, true
		}
	}
	fallback, _, _ := procLoadIconW.Call(0, uintptr(idiApplication))
	return fallback, false
}

func openInBrowser(target string) {
	_, _, _ = procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(toUTF16Ptr("open"))),
		uintptr(unsafe.Pointer(toUTF16Ptr(target))),
		0,
		0,
		swShowNormal,
	)
}

func copyTextToClipboard(hwnd uintptr, text string) bool {
	utf16 := syscall.StringToUTF16(text)
	byteLen := uintptr(len(utf16) * 2)
	hMem, _, _ := procGlobalAlloc.Call(gmemMoveable, byteLen)
	if hMem == 0 {
		return false
	}
	ptr, _, _ := procGlobalLock.Call(hMem)
	if ptr == 0 {
		_, _, _ = procGlobalFree.Call(hMem)
		return false
	}
	dst := unsafe.Slice((*uint16)(unsafe.Pointer(ptr)), len(utf16))
	copy(dst, utf16)
	_, _, _ = procGlobalUnlock.Call(hMem)

	opened, _, _ := procOpenClipboard.Call(hwnd)
	if opened == 0 {
		_, _, _ = procGlobalFree.Call(hMem)
		return false
	}
	_, _, _ = procEmptyClipboard.Call()
	res, _, _ := procSetClipboardData.Call(cfUnicodeText, hMem)
	_, _, _ = procCloseClipboard.Call()
	if res == 0 {
		_, _, _ = procGlobalFree.Call(hMem)
		return false
	}
	return true
}

type winTrayState struct {
	hub               *HubServer
	hwnd              uintptr
	nid               notifyIconDataW
	wmTaskbarCreated  uint32
	customIconOwned   bool
	mu                sync.Mutex
}

func (ts *winTrayState) addIcon() {
	ts.mu.Lock()
	defer ts.mu.Unlock()
	ts.nid.uFlags = nifMessage | nifIcon | nifTip
	copyUTF16Fixed(ts.nid.szTip[:], ts.hub.trayTooltip())
	_, _, _ = procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&ts.nid)))
}

func (ts *winTrayState) refreshTip() {
	ts.mu.Lock()
	defer ts.mu.Unlock()
	ts.nid.uFlags = nifTip
	copyUTF16Fixed(ts.nid.szTip[:], ts.hub.trayTooltip())
	_, _, _ = procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&ts.nid)))
}

func (ts *winTrayState) showBalloon(title, message string) {
	ts.mu.Lock()
	defer ts.mu.Unlock()
	ts.nid.uFlags = nifInfo | nifTip
	copyUTF16Fixed(ts.nid.szTip[:], ts.hub.trayTooltip())
	copyUTF16Fixed(ts.nid.szInfoTitle[:], title)
	copyUTF16Fixed(ts.nid.szInfo[:], message)
	ts.nid.dwInfoFlags = niifInfo
	ts.nid.uVersion = 3500
	_, _, _ = procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&ts.nid)))
}

func (ts *winTrayState) deleteIcon() {
	ts.mu.Lock()
	defer ts.mu.Unlock()
	_, _, _ = procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&ts.nid)))
	if ts.customIconOwned && ts.nid.hIcon != 0 {
		_, _, _ = procDestroyIcon.Call(ts.nid.hIcon)
		ts.nid.hIcon = 0
		ts.customIconOwned = false
	}
}

func (ts *winTrayState) showContextMenu() {
	hMenu, _, _ := procCreatePopupMenu.Call()
	if hMenu == 0 {
		return
	}
	defer procDestroyMenu.Call(hMenu)

	_, _, _ = procAppendMenuW.Call(hMenu, mfString|mfGrayed, menuIDStatus, uintptr(unsafe.Pointer(toUTF16Ptr(ts.hub.trayStatusLine()))))
	_, _, _ = procAppendMenuW.Call(hMenu, mfSeparator, 0, 0)
	_, _, _ = procAppendMenuW.Call(hMenu, mfString, menuIDOpenPanel, uintptr(unsafe.Pointer(toUTF16Ptr("Abrir Painel e Configurar Token"))))
	_, _, _ = procAppendMenuW.Call(hMenu, mfString, menuIDCopyLanURL, uintptr(unsafe.Pointer(toUTF16Ptr("Copiar Endereço HTTPS da Rede"))))
	_, _, _ = procAppendMenuW.Call(hMenu, mfString, menuIDOpenFolder, uintptr(unsafe.Pointer(toUTF16Ptr("Abrir Pasta de Dados e Logs"))))
	_, _, _ = procAppendMenuW.Call(hMenu, mfSeparator, 0, 0)
	_, _, _ = procAppendMenuW.Call(hMenu, mfString, menuIDExit, uintptr(unsafe.Pointer(toUTF16Ptr("Encerrar Hub Local"))))

	var pt winPoint
	_, _, _ = procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	_, _, _ = procSetForegroundWindow.Call(ts.hwnd)
	_, _, _ = procTrackPopupMenuEx.Call(
		hMenu,
		tpmRightButton|tpmBottomAlign,
		uintptr(pt.X),
		uintptr(pt.Y),
		ts.hwnd,
		0,
	)
	_, _, _ = procPostMessageW.Call(ts.hwnd, wmNull, 0, 0)
}

func (ts *winTrayState) handleMenuCommand(id uintptr) {
	switch id {
	case menuIDOpenPanel:
		openInBrowser(fmt.Sprintf("http://localhost:%d", ts.hub.localPort()))
	case menuIDCopyLanURL:
		url := ts.hub.recommendedLanURL()
		if copyTextToClipboard(ts.hwnd, url) {
			ts.showBalloon("Agil OS Hub Local", fmt.Sprintf("Endereço copiado: %s", url))
		}
	case menuIDOpenFolder:
		openInBrowser(ts.hub.dataDir)
	case menuIDExit:
		_, _, _ = procPostMessageW.Call(ts.hwnd, wmClose, 0, 0)
	}
}

func runTrayOrWait(hub *HubServer, stopCh chan struct{}) {
	hwndReady := make(chan uintptr, 1)

	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(stopCh)

		hInstance, _, _ := procGetModuleHandleW.Call(0)
		hIcon, iconOwned := createTrayIcon()
		hCursor, _, _ := procLoadCursorW.Call(0, uintptr(idcArrow))
		wmTaskbar, _, _ := procRegisterWindowMessageW.Call(uintptr(unsafe.Pointer(toUTF16Ptr("TaskbarCreated"))))

		state := &winTrayState{
			hub:              hub,
			wmTaskbarCreated: uint32(wmTaskbar),
			customIconOwned:  iconOwned,
		}

		wndProc := syscall.NewCallback(func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
			if state.wmTaskbarCreated != 0 && msg == state.wmTaskbarCreated {
				state.addIcon()
				return 0
			}
			switch msg {
			case wmTrayCallback:
				switch uint32(lParam) {
				case wmLButtonDblClk:
					openInBrowser(fmt.Sprintf("http://localhost:%d", state.hub.localPort()))
				case wmRButtonUp, wmContextMenu:
					state.showContextMenu()
				}
				return 0
			case wmRefreshTrayTip:
				state.refreshTip()
				return 0
			case wmCommand:
				state.handleMenuCommand(wParam & 0xFFFF)
				return 0
			case wmClose:
				_, _, _ = procDestroyWindow.Call(hwnd)
				return 0
			case wmDestroy:
				state.deleteIcon()
				_, _, _ = procPostQuitMessage.Call(0)
				return 0
			}
			ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
			return ret
		})

		className := toUTF16Ptr("AgilOSHubTrayWindowClass")
		wc := wndClassExW{
			cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
			lpfnWndProc:   wndProc,
			hInstance:     hInstance,
			hIcon:         hIcon,
			hCursor:       hCursor,
			lpszClassName: className,
			hIconSm:       hIcon,
		}
		_, _, _ = procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

		hwnd, _, _ := procCreateWindowExW.Call(
			0,
			uintptr(unsafe.Pointer(className)),
			uintptr(unsafe.Pointer(toUTF16Ptr("Agil OS Hub Local"))),
			0,
			0, 0, 0, 0,
			0, 0, hInstance, 0,
		)
		if hwnd == 0 {
			hwndReady <- 0
			sigCh := make(chan os.Signal, 1)
			signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
			<-sigCh
			return
		}

		state.hwnd = hwnd
		state.nid = notifyIconDataW{
			cbSize:           uint32(unsafe.Sizeof(notifyIconDataW{})),
			hWnd:             hwnd,
			uID:              1,
			uFlags:           nifMessage | nifIcon | nifTip,
			uCallbackMessage: wmTrayCallback,
			hIcon:            hIcon,
		}
		state.addIcon()

		hub.setOnConfigChanged(func() {
			_, _, _ = procPostMessageW.Call(hwnd, wmRefreshTrayTip, 0, 0)
		})

		hwndReady <- hwnd

		var m winMsg
		for {
			ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
			if int32(ret) <= 0 {
				break
			}
			_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
			_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
		}
	}()

	hwnd := <-hwndReady
	if hwnd == 0 {
		return
	}

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	select {
	case <-sigCh:
		_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
		<-stopCh
	case <-stopCh:
	}
}
