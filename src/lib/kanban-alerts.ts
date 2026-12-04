import { ServiceOrderItem } from '@/types';

export type KanbanSoundType = 'SINO' | 'DUPLO_BIP' | 'CHIME' | 'ALERTA_FORTE' | 'NOTIFICACAO';

export interface KanbanAlertSettings {
  enabled: boolean;
  soundType: KanbanSoundType;
  volume: number; // 0 to 100
}

export const DEFAULT_KANBAN_ALERT_SETTINGS: KanbanAlertSettings = {
  enabled: true,
  soundType: 'SINO',
  volume: 75
};

export const KANBAN_SOUND_OPTIONS: Array<{ value: KanbanSoundType; label: string; description: string }> = [
  { value: 'SINO', label: 'Sino Suave (Campainha)', description: 'Toque agradável de balcão' },
  { value: 'DUPLO_BIP', label: 'Bip Duplo (Oficina)', description: 'Dois bipes rápidos ascendentes' },
  { value: 'CHIME', label: 'Acorde Positivo (3 Notas)', description: 'Três notas musicais nítidas' },
  { value: 'ALERTA_FORTE', label: 'Alerta Forte (Ambiente Barulhento)', description: 'Três pulsos mais intensos para oficina' },
  { value: 'NOTIFICACAO', label: 'Pulso Discreto', description: 'Toque curto e suave' }
];

const VALID_SOUND_TYPES = new Set<string>(KANBAN_SOUND_OPTIONS.map(o => o.value));

export function normalizeKanbanAlertSettings(raw?: unknown): KanbanAlertSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_KANBAN_ALERT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_KANBAN_ALERT_SETTINGS.enabled;
  const soundType: KanbanSoundType =
    typeof obj.soundType === 'string' && VALID_SOUND_TYPES.has(obj.soundType)
      ? (obj.soundType as KanbanSoundType)
      : DEFAULT_KANBAN_ALERT_SETTINGS.soundType;
  const parsedVol = typeof obj.volume === 'number' ? obj.volume : Number(obj.volume);
  const volume = Number.isFinite(parsedVol)
    ? Math.max(0, Math.min(100, Math.round(parsedVol)))
    : DEFAULT_KANBAN_ALERT_SETTINGS.volume;

  return { enabled, soundType, volume };
}

export function getKanbanAlertStorageKey(tenantId: string, userId?: string): string {
  return `agilos_kanban_alert_v1:${tenantId}:${userId || 'default'}`;
}

export function loadKanbanAlertSettings(tenantId: string, userId?: string): KanbanAlertSettings {
  if (typeof localStorage === 'undefined' || !tenantId) {
    return { ...DEFAULT_KANBAN_ALERT_SETTINGS };
  }
  try {
    const raw = localStorage.getItem(getKanbanAlertStorageKey(tenantId, userId));
    if (!raw) return { ...DEFAULT_KANBAN_ALERT_SETTINGS };
    return normalizeKanbanAlertSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_KANBAN_ALERT_SETTINGS };
  }
}

export function saveKanbanAlertSettings(
  tenantId: string,
  settings: KanbanAlertSettings,
  userId?: string
): KanbanAlertSettings {
  const normalized = normalizeKanbanAlertSettings(settings);
  if (typeof localStorage !== 'undefined' && tenantId) {
    try {
      localStorage.setItem(getKanbanAlertStorageKey(tenantId, userId), JSON.stringify(normalized));
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export interface IncomingKanbanOrderAlert {
  orderId: string;
  orderNumber: string;
  customerName: string;
  itemCount: number;
  firstModelName: string;
}

export function detectNewIncomingOrders(
  previousOrderIds: Set<string>,
  currentItems: ServiceOrderItem[]
): IncomingKanbanOrderAlert[] {
  const grouped = new Map<string, IncomingKanbanOrderAlert>();

  for (const item of currentItems) {
    const orderId = item.service_order_id;
    if (!orderId || previousOrderIds.has(orderId)) continue;
    const statusUpper = (item.status || '').trim().toUpperCase();
    if (statusUpper === 'ENTREGUE' || statusUpper === 'CANCELADO' || statusUpper === 'CANCELADA') {
      continue;
    }

    const existing = grouped.get(orderId);
    if (existing) {
      existing.itemCount += 1;
    } else {
      grouped.set(orderId, {
        orderId,
        orderNumber: item.order_number || 'Nova OS',
        customerName: item.customer_name || item.customer?.name || 'Cliente',
        itemCount: 1,
        firstModelName: item.model?.name || item.internal_identifier || 'Equipamento'
      });
    }
  }

  return Array.from(grouped.values());
}

export type VerdictShortcutAction =
  | { type: 'SELECT_INDEX'; index: number }
  | { type: 'CYCLE'; delta: 1 | -1 }
  | { type: 'SAVE' }
  | { type: 'CLOSE' }
  | null;

export function resolveVerdictKeyboardShortcut(params: {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  isTypingTarget: boolean;
  verdictCount: number;
}): VerdictShortcutAction {
  const { key, code, altKey, ctrlKey, metaKey, isTypingTarget, verdictCount } = params;

  if (key === 'Escape') {
    return { type: 'CLOSE' };
  }

  if ((ctrlKey || metaKey) && key === 'Enter') {
    return { type: 'SAVE' };
  }

  // Extract digit 1..9 reliably (works even when Alt alters key output on some layouts)
  let digit: number | null = null;
  if (code) {
    const codeMatch = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (codeMatch) digit = Number(codeMatch[1]);
  }
  if (digit === null && /^[1-9]$/.test(key)) {
    digit = Number(key);
  }

  if (digit !== null && !ctrlKey && !metaKey) {
    const index = digit - 1;
    if (altKey) {
      return index < verdictCount ? { type: 'SELECT_INDEX', index } : null;
    }
    if (!isTypingTarget) {
      return index < verdictCount ? { type: 'SELECT_INDEX', index } : null;
    }
    return null;
  }

  if (altKey && !ctrlKey && !metaKey) {
    if (key === 'ArrowDown' || key.toLowerCase() === 'p') {
      return verdictCount > 0 ? { type: 'CYCLE', delta: 1 } : null;
    }
    if (key === 'ArrowUp') {
      return verdictCount > 0 ? { type: 'CYCLE', delta: -1 } : null;
    }
  }

  return null;
}

// Web Audio API tone synthesis (zero external file dependencies)
let sharedAudioContext: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

export function unlockKanbanAudioContext(): void {
  try {
    getOrCreateAudioContext();
  } catch {
    // ignore audio unlock errors
  }
}

function scheduleTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  waveType: OscillatorType = 'sine'
): void {
  const startTime = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = waveType;
  osc.frequency.setValueAtTime(freqHz, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + durationSec + 0.02);
}

export function playKanbanAlertSound(settings: KanbanAlertSettings): boolean {
  if (!settings.enabled || settings.volume <= 0) return false;
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;

    const peakGain = Math.max(0.02, Math.min(0.45, (settings.volume / 100) * 0.45));

    switch (settings.soundType) {
      case 'SINO':
        scheduleTone(ctx, 880, 0, 0.35, peakGain, 'sine');
        scheduleTone(ctx, 1318.5, 0.09, 0.45, peakGain * 0.85, 'sine');
        break;
      case 'DUPLO_BIP':
        scheduleTone(ctx, 784, 0, 0.14, peakGain, 'triangle');
        scheduleTone(ctx, 1046.5, 0.17, 0.22, peakGain, 'triangle');
        break;
      case 'CHIME':
        scheduleTone(ctx, 523.25, 0, 0.2, peakGain * 0.85, 'sine');
        scheduleTone(ctx, 659.25, 0.12, 0.22, peakGain * 0.9, 'sine');
        scheduleTone(ctx, 783.99, 0.24, 0.38, peakGain, 'sine');
        break;
      case 'ALERTA_FORTE':
        scheduleTone(ctx, 987.77, 0, 0.14, peakGain, 'sawtooth');
        scheduleTone(ctx, 987.77, 0.19, 0.14, peakGain, 'sawtooth');
        scheduleTone(ctx, 1174.66, 0.38, 0.26, peakGain, 'sawtooth');
        break;
      case 'NOTIFICACAO':
        scheduleTone(ctx, 698.46, 0, 0.18, peakGain * 0.8, 'sine');
        break;
    }

    return true;
  } catch {
    return false;
  }
}
