//go:build windows

package main

import (
	"fmt"
	"log"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const windowsServiceName = "AgilOSLanHub"

const (
	serviceWin32OwnProcess = 0x00000010

	serviceStopped      = 0x00000001
	serviceStartPending = 0x00000002
	serviceStopPending  = 0x00000003
	serviceRunning      = 0x00000004

	serviceAcceptStop     = 0x00000001
	serviceAcceptShutdown = 0x00000004

	serviceControlStop        = 0x00000001
	serviceControlInterrogate = 0x00000004
	serviceControlShutdown    = 0x00000005

	winNoError                         = 0
	winErrorCallNotImplemented         = 120
	winErrorServiceSpecificError       = 1066
	winErrorFailedServiceCtrlConnect   = 1063
)

var (
	advapi32                         = syscall.NewLazyDLL("advapi32.dll")
	procStartServiceCtrlDispatcherW  = advapi32.NewProc("StartServiceCtrlDispatcherW")
	procRegisterServiceCtrlHandlerEx = advapi32.NewProc("RegisterServiceCtrlHandlerExW")
	procSetServiceStatus             = advapi32.NewProc("SetServiceStatus")

	procGetCurrentProcessId  = kernel32.NewProc("GetCurrentProcessId")
	procProcessIdToSessionId = kernel32.NewProc("ProcessIdToSessionId")
)

type serviceTableEntry struct {
	serviceName *uint16
	serviceProc uintptr
}

type serviceStatus struct {
	serviceType             uint32
	currentState            uint32
	controlsAccepted        uint32
	win32ExitCode           uint32
	serviceSpecificExitCode uint32
	checkPoint              uint32
	waitHint                uint32
}

var (
	winSvcMu          sync.Mutex
	winSvcDataDir     string
	winSvcHandle      uintptr
	winSvcStatus      serviceStatus
	winSvcStopCh      chan struct{}
	winSvcStopOnce    sync.Once
	winSvcMainCb      = syscall.NewCallback(serviceMain)
	winSvcHandlerCb   = syscall.NewCallback(serviceHandlerEx)
)

func hasServiceFlag(args []string) bool {
	if len(args) <= 1 {
		return false
	}
	for _, arg := range args[1:] {
		clean := strings.TrimSpace(strings.ToLower(arg))
		if clean == "--service" || clean == "-service" {
			return true
		}
	}
	return false
}

func isRunningInSessionZero() bool {
	pid, _, _ := procGetCurrentProcessId.Call()
	if pid == 0 {
		return false
	}
	var sessionID uint32
	ok, _, _ := procProcessIdToSessionId.Call(pid, uintptr(unsafe.Pointer(&sessionID)))
	return ok != 0 && sessionID == 0
}

func shouldRunAsWindowsService(args []string) bool {
	return hasServiceFlag(args) || isRunningInSessionZero()
}

func setWinServiceStatus(state, controls, exitCode, specificCode, checkPoint, waitHint uint32) {
	winSvcMu.Lock()
	handle := winSvcHandle
	status := serviceStatus{
		serviceType:             serviceWin32OwnProcess,
		currentState:            state,
		controlsAccepted:        controls,
		win32ExitCode:           exitCode,
		serviceSpecificExitCode: specificCode,
		checkPoint:              checkPoint,
		waitHint:                waitHint,
	}
	winSvcStatus = status
	winSvcMu.Unlock()

	if handle == 0 {
		return
	}
	_, _, _ = procSetServiceStatus.Call(handle, uintptr(unsafe.Pointer(&status)))
}

func refreshWinServiceStatus() {
	winSvcMu.Lock()
	handle := winSvcHandle
	status := winSvcStatus
	winSvcMu.Unlock()
	if handle == 0 {
		return
	}
	_, _, _ = procSetServiceStatus.Call(handle, uintptr(unsafe.Pointer(&status)))
}

func triggerWinServiceStop() {
	setWinServiceStatus(serviceStopPending, 0, winNoError, 0, 1, 10000)
	winSvcStopOnce.Do(func() {
		if winSvcStopCh != nil {
			close(winSvcStopCh)
		}
	})
}

func serviceHandlerEx(control, eventType, eventData, context uintptr) uintptr {
	switch uint32(control) {
	case serviceControlStop, serviceControlShutdown:
		log.Printf("[Hub LAN][Service] Sinal de parada recebido do SCM (%d).", uint32(control))
		triggerWinServiceStop()
		return winNoError
	case serviceControlInterrogate:
		refreshWinServiceStatus()
		return winNoError
	default:
		return winErrorCallNotImplemented
	}
}

func serviceMain(argc, argv uintptr) uintptr {
	winSvcMu.Lock()
	dataDir := winSvcDataDir
	winSvcStopCh = make(chan struct{})
	winSvcStopOnce = sync.Once{}
	winSvcHandle = 0
	winSvcMu.Unlock()

	namePtr := toUTF16Ptr(windowsServiceName)
	handle, _, err := procRegisterServiceCtrlHandlerEx.Call(
		uintptr(unsafe.Pointer(namePtr)),
		winSvcHandlerCb,
		0,
	)
	runtime.KeepAlive(namePtr)
	if handle == 0 {
		log.Printf("[Hub LAN][Service] Falha ao registrar handler SCM: %v", err)
		return 0
	}

	winSvcMu.Lock()
	winSvcHandle = handle
	winSvcMu.Unlock()

	setWinServiceStatus(serviceStartPending, 0, winNoError, 0, 1, 15000)

	rt, startErr := startHubRuntime(dataDir, true)
	if startErr != nil {
		log.Printf("[Hub LAN][Service] Falha ao iniciar runtime do Hub: %v", startErr)
		setWinServiceStatus(serviceStopped, 0, winErrorServiceSpecificError, 1, 0, 0)
		return 0
	}

	setWinServiceStatus(serviceRunning, serviceAcceptStop|serviceAcceptShutdown, winNoError, 0, 0, 0)
	log.Printf("[Hub LAN][Service] Serviço %s em execução (Dados: %s).", windowsServiceName, dataDir)

	<-winSvcStopCh

	setWinServiceStatus(serviceStopPending, 0, winNoError, 0, 1, 10000)
	rt.stop()
	setWinServiceStatus(serviceStopped, 0, winNoError, 0, 0, 0)
	log.Printf("[Hub LAN][Service] Serviço %s encerrado com segurança.", windowsServiceName)
	return 0
}

func runAsWindowsService(dataDir string) error {
	winSvcMu.Lock()
	winSvcDataDir = dataDir
	winSvcMu.Unlock()

	namePtr := toUTF16Ptr(windowsServiceName)
	table := []serviceTableEntry{
		{serviceName: namePtr, serviceProc: winSvcMainCb},
		{serviceName: nil, serviceProc: 0},
	}

	ok, _, err := procStartServiceCtrlDispatcherW.Call(uintptr(unsafe.Pointer(&table[0])))
	runtime.KeepAlive(namePtr)
	runtime.KeepAlive(table)

	if ok == 0 {
		if errno, isErrno := err.(syscall.Errno); isErrno && uintptr(errno) == winErrorFailedServiceCtrlConnect {
			return fmt.Errorf("o modo --service deve ser iniciado pelo Gerenciador de Serviços do Windows (SCM), não diretamente pelo terminal")
		}
		return fmt.Errorf("StartServiceCtrlDispatcherW falhou: %w", err)
	}
	return nil
}
