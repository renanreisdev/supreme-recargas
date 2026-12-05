export function getNavigableFormFields(form: HTMLFormElement): HTMLElement[] {
  const selector = [
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly])',
    'select:not([disabled])',
    'textarea:not([disabled]):not([readonly])'
  ].join(', ');

  const candidates = Array.from(form.querySelectorAll<HTMLElement>(selector));
  return candidates.filter(el => {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
    if (typeof window !== 'undefined' && el.offsetParent === null) {
      const style = window.getComputedStyle(el);
      if (style.position !== 'fixed') return false;
    }
    return true;
  });
}

export function focusNextFormField(
  form: HTMLFormElement,
  currentEl: HTMLElement | null
): 'ADVANCED' | 'LAST_FIELD' {
  const fields = getNavigableFormFields(form);
  if (fields.length === 0) return 'LAST_FIELD';

  const currentIdx = currentEl ? fields.indexOf(currentEl) : -1;
  if (currentIdx === -1) {
    fields[0].focus();
    return 'ADVANCED';
  }
  if (currentIdx >= fields.length - 1) {
    return 'LAST_FIELD';
  }

  const nextEl = fields[currentIdx + 1];
  nextEl.focus();
  if (
    nextEl instanceof HTMLInputElement &&
    ['text', 'number', 'tel', 'email', 'search'].includes((nextEl.type || 'text').toLowerCase())
  ) {
    try {
      nextEl.select();
    } catch {
      // ignore selection error on unsupported input types
    }
  }
  return 'ADVANCED';
}

export function resolveNewOrderGlobalShortcut(params: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): 'SUBMIT' | 'ADD_ITEM' | null {
  const { key, ctrlKey, metaKey, altKey } = params;
  const hasModifier = ctrlKey || metaKey;
  if (!hasModifier) return null;

  if (key === 'Enter') {
    return 'SUBMIT';
  }
  if (!altKey && key.toLowerCase() === 'i') {
    return 'ADD_ITEM';
  }
  return null;
}
