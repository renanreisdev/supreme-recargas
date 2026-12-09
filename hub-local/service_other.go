//go:build !windows

package main

import "errors"

func shouldRunAsWindowsService(_ []string) bool {
	return false
}

func runAsWindowsService(_ string) error {
	return errors.New("windows service mode is only supported on Windows")
}
