//go:build !windows

package main

import (
	"os"
	"os/signal"
	"syscall"
)

func openInBrowser(_ string) {}

func runTrayOrWait(_ *HubServer, stopCh chan struct{}) {
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	<-sigCh
	close(stopCh)
}
