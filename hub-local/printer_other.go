//go:build !windows

package main

import "fmt"

func listSystemPrinters() ([]PrinterInfo, string, error) {
	return []PrinterInfo{}, "", nil
}

func printRawWindows(printerName string, data []byte, docName string) error {
	return fmt.Errorf("spooler RAW do Windows disponivel apenas no Hub Windows; use impressora de rede IP:9100")
}

func printTextGDIWindows(printerName string, docName string, pages [][]string, style *PrintStyleConfig) error {
	return fmt.Errorf("spooler GDI do Windows disponivel apenas no Hub Windows; use impressora de rede IP:9100")
}
