import { TechnicalVerdictEntry, TechnicalVerdictOption } from '@/types';

export const DEFAULT_CARTRIDGE_VERDICTS: TechnicalVerdictOption[] = [
  { label: '100% OK / Concluído', waive_charge: false },
  { label: 'CID / Circuito Queimado', waive_charge: true },
  { label: 'Queimado / Sem Reparo', waive_charge: true },
  { label: 'Entupido Irrecuperável', waive_charge: true },
  { label: 'Falha de Impressão Persistente', waive_charge: false },
  { label: 'Recusado / Devolvido', waive_charge: true }
];

export const DEFAULT_TONER_VERDICTS: TechnicalVerdictOption[] = [
  { label: '100% OK / Concluído', waive_charge: false },
  { label: 'Cilindro / PCR Danificado', waive_charge: false },
  { label: 'Chip Queimado / Bloqueado', waive_charge: false },
  { label: 'Carcaça Danificada / Vazando', waive_charge: true },
  { label: 'Sem Reparo (Inviável)', waive_charge: true }
];

export const DEFAULT_WORKBENCH_VERDICTS: TechnicalVerdictOption[] = [
  { label: '100% OK / Concluído', waive_charge: false },
  { label: 'Reparo Concluído com Sucesso', waive_charge: false },
  { label: 'Reparado com Ressalvas', waive_charge: false },
  { label: 'Sem Reparo / Placa Inviável', waive_charge: true },
  { label: 'Aguardando Peça do Cliente', waive_charge: false },
  { label: 'Orçamento Reprovado / Devolvido', waive_charge: true }
];

export function getVerdictLabel(entry: TechnicalVerdictEntry | undefined | null): string {
  if (!entry) return '';
  if (typeof entry === 'string') return entry.trim();
  return (entry.label || '').trim();
}

export function isVerdictChargeWaived(entry: TechnicalVerdictEntry | undefined | null): boolean {
  if (!entry || typeof entry === 'string') return false;
  return Boolean(entry.waive_charge);
}

export function normalizeTechnicalVerdicts(raw?: TechnicalVerdictEntry[] | null): TechnicalVerdictOption[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: TechnicalVerdictOption[] = [];

  for (const item of raw) {
    const label = getVerdictLabel(item);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      label,
      waive_charge: isVerdictChargeWaived(item)
    });
  }

  return result;
}

export function findTechnicalVerdictOption(
  verdicts: TechnicalVerdictEntry[] | undefined | null,
  resultCode?: string | null
): TechnicalVerdictOption | undefined {
  const cleanCode = (resultCode || '').trim().toLowerCase();
  if (!cleanCode) return undefined;
  return normalizeTechnicalVerdicts(verdicts).find(v => v.label.toLowerCase() === cleanCode);
}

export function shouldWaiveChargeForVerdict(
  verdicts: TechnicalVerdictEntry[] | undefined | null,
  resultCode?: string | null
): boolean {
  return Boolean(findTechnicalVerdictOption(verdicts, resultCode)?.waive_charge);
}
