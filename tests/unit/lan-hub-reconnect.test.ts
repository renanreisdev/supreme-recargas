import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { lanHubClient, resolveHubReconnectState } from '@/lib/lan-hub-client';

describe('Hub Local LAN: Detecção de Queda, Certificado e Reconexão Rápida', () => {
  const origWindow = (globalThis as any).window;
  const origEventSource = (globalThis as any).EventSource;

  beforeEach(() => {
    lanHubClient.disconnect();
  });

  afterEach(() => {
    lanHubClient.disconnect();
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).EventSource = origEventSource;
  });

  it('deve resolver corretamente quando o Hub exige atenção ou liberação de certificado', () => {
    // 1. Nuvem pura (sem Hub nem impressão direta)
    expect(
      resolveHubReconnectState({
        syncMode: 'CLOUD_ONLY',
        printDispatchMode: 'BROWSER',
        companyHubUrl: '',
        lanHubConnected: false,
        localHubUrlOverride: ''
      })
    ).toEqual({
      usesHub: false,
      effectiveHubUrl: '',
      certUrl: null,
      needsHubAttention: false,
      isHttps: false
    });

    // 2. Híbrido LAN Hub desconectado via HTTPS (cenário de certificado não aceito / queda no navegador)
    expect(
      resolveHubReconnectState({
        syncMode: 'HYBRID_LAN_HUB',
        printDispatchMode: 'BROWSER',
        companyHubUrl: 'https://192.168.0.10:4322/',
        lanHubConnected: false,
        localHubUrlOverride: ''
      })
    ).toEqual({
      usesHub: true,
      effectiveHubUrl: 'https://192.168.0.10:4322',
      certUrl: 'https://192.168.0.10:4322/api/health',
      needsHubAttention: true,
      isHttps: true
    });

    // 3. Híbrido LAN Hub conectado
    expect(
      resolveHubReconnectState({
        syncMode: 'HYBRID_LAN_HUB',
        printDispatchMode: 'HUB_DIRECT',
        companyHubUrl: 'https://192.168.0.10:4322',
        lanHubConnected: true,
        localHubUrlOverride: ''
      })
    ).toEqual({
      usesHub: true,
      effectiveHubUrl: 'https://192.168.0.10:4322',
      certUrl: 'https://192.168.0.10:4322/api/health',
      needsHubAttention: false,
      isHttps: true
    });

    // 4. Impressão direta via Hub no mesmo PC (HTTP localhost -> sem certUrl HTTPS)
    expect(
      resolveHubReconnectState({
        syncMode: 'CLOUD_ONLY',
        printDispatchMode: 'HUB_DIRECT',
        companyHubUrl: 'https://192.168.0.10:4322',
        lanHubConnected: false,
        localHubUrlOverride: 'http://localhost:4321'
      })
    ).toEqual({
      usesHub: true,
      effectiveHubUrl: 'http://localhost:4321',
      certUrl: null,
      needsHubAttention: false,
      isHttps: false
    });
  });

  it('deve reconectar imediatamente via reconnectNow apenas quando ativo e desconectado', async () => {
    const createdUrls: string[] = [];
    class FakeEventSource {
      listeners = new Map<string, Function>();
      onerror: any = null;
      close = vi.fn();
      constructor(url: string) {
        createdUrls.push(url);
      }
      addEventListener(ev: string, fn: Function) {
        this.listeners.set(ev, fn);
      }
    }

    (globalThis as any).window = {
      location: { protocol: 'https:', hostname: 'agilos.supremeapps.com.br' }
    };
    (globalThis as any).EventSource = FakeEventSource;

    // 1. Sem conexão configurada -> no-op
    lanHubClient.reconnectNow();
    expect(createdUrls).toHaveLength(0);

    // 2. Conecta inicialmente com erro simulado e espera backoff ativo
    lanHubClient.connect(
      'https://192.168.0.10:4322',
      '',
      'tenant-1',
      () => {},
      () => {}
    );
    await Promise.resolve();
    expect(createdUrls).toHaveLength(1);

    // Simula queda com timer pendente
    (lanHubClient as any).connected = false;
    (lanHubClient as any).reconnectTimer = setTimeout(() => {}, 15000);
    (lanHubClient as any).reconnectDelayMs = 15000;

    lanHubClient.reconnectNow();
    await Promise.resolve();
    expect(createdUrls).toHaveLength(2);
    expect((lanHubClient as any).reconnectTimer).toBeNull();
    expect((lanHubClient as any).reconnectDelayMs).toBe(3000);

    // 3. Quando já conectado, reconnectNow não reabre stream desnecessariamente
    (lanHubClient as any).connected = true;
    lanHubClient.reconnectNow();
    await Promise.resolve();
    expect(createdUrls).toHaveLength(2);
  });
});
