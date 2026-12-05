export interface UserAccessibilityPreferences {
  fontScale: number; // Percentage: 90 to 150 (100 = default 16px root font-size)
  highLegibility: boolean;
}

export const DEFAULT_ACCESSIBILITY_PREFS: UserAccessibilityPreferences = {
  fontScale: 100,
  highLegibility: false
};

export const FONT_SCALE_PRESETS = [
  { value: 100, label: 'Padrão', short: '100%' },
  { value: 115, label: 'Médio', short: '115%' },
  { value: 130, label: 'Grande', short: '130%' },
  { value: 145, label: 'Extra Grande', short: '145%' }
] as const;

export function normalizeAccessibilityPrefs(raw?: unknown): UserAccessibilityPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ACCESSIBILITY_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const parsedScale = typeof obj.fontScale === 'number' ? obj.fontScale : Number(obj.fontScale);
  const fontScale = Number.isFinite(parsedScale)
    ? Math.max(90, Math.min(150, Math.round(parsedScale)))
    : DEFAULT_ACCESSIBILITY_PREFS.fontScale;
  const highLegibility = Boolean(obj.highLegibility);
  return { fontScale, highLegibility };
}

export function applyAccessibilityToDocument(prefs: UserAccessibilityPreferences): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizeAccessibilityPrefs(prefs);
  const root = document.documentElement;
  root.style.fontSize = normalized.fontScale === 100 ? '' : `${(16 * normalized.fontScale) / 100}px`;
  root.style.setProperty('--a11y-scale', String(normalized.fontScale / 100));
  if (normalized.highLegibility) {
    root.classList.add('a11y-high-legibility');
  } else {
    root.classList.remove('a11y-high-legibility');
  }
}

export function resetAccessibilityOnDocument(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = '';
  root.style.removeProperty('--a11y-scale');
  root.classList.remove('a11y-high-legibility');
}
