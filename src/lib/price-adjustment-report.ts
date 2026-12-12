import {
  Brand,
  ItemCategory,
  ItemModel,
  PriceAdjustmentChangeItem,
  Service
} from '@/types';
import {
  formatPriceDeltaSummary,
  isServiceCompatibleWithModel
} from '@/lib/price-adjustments';
import { escapeCsvCell } from '@/lib/reports-export';
import { formatCurrency, formatDateTime } from '@/lib/utils';

export type PriceReportOrigin = 'INHERITED_DEFAULT' | 'CUSTOM_OVERRIDE' | 'CLEARED_TO_DEFAULT';

export interface PriceAdjustmentReportServiceRow {
  serviceId: string;
  serviceName: string;
  oldPrice: number;
  newPrice: number;
  deltaValue: number;
  deltaPercent: number | null;
  inheritedModelsCount: number;
}

export interface PriceAdjustmentReportModelRow {
  modelId: string;
  modelName: string;
  brandName: string;
  categoryName: string;
  serviceId: string;
  serviceName: string;
  pricingOrigin: PriceReportOrigin;
  oldPrice: number;
  newPrice: number;
  deltaValue: number;
  deltaPercent: number | null;
}

export interface PriceAdjustmentReportData {
  companyName: string;
  title: string;
  notes?: string | null;
  statusLabel: string;
  scheduledForIso?: string | null;
  appliedAtIso?: string | null;
  actorName?: string | null;
  generatedAtIso: string;
  rawChangesCount: number;
  impactedModelsCount: number;
  averageDeltaPercent: number | null;
  serviceRows: PriceAdjustmentReportServiceRow[];
  modelRows: PriceAdjustmentReportModelRow[];
}

export interface BuildPriceAdjustmentReportParams {
  companyName: string;
  title: string;
  notes?: string | null;
  statusLabel: string;
  scheduledForIso?: string | null;
  appliedAtIso?: string | null;
  actorName?: string | null;
  generatedAtIso?: string;
  changes: PriceAdjustmentChangeItem[];
  services: Service[];
  models: ItemModel[];
  categories: ItemCategory[];
  brands: Brand[];
  draftModelOverrides?: Record<string, Record<string, number | null | undefined>>;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round((n + Number.EPSILON) * 100) / 100);
}

function formatDecimalPtBr(value: number): string {
  return (Number(value) || 0).toFixed(2).replace('.', ',');
}

function formatOriginLabel(origin: PriceReportOrigin): string {
  switch (origin) {
    case 'CUSTOM_OVERRIDE':
      return 'Customizado';
    case 'CLEARED_TO_DEFAULT':
      return 'Voltou ao Padrão';
    case 'INHERITED_DEFAULT':
    default:
      return 'Herdado do Padrão';
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPriceAdjustmentReportData({
  companyName,
  title,
  notes,
  statusLabel,
  scheduledForIso,
  appliedAtIso,
  actorName,
  generatedAtIso = new Date().toISOString(),
  changes,
  services,
  models,
  categories,
  brands,
  draftModelOverrides
}: BuildPriceAdjustmentReportParams): PriceAdjustmentReportData {
  const serviceMap = new Map(services.map(s => [s.id, s]));
  const modelMap = new Map(models.map(m => [m.id, m]));
  const categoryMap = new Map(categories.map(c => [c.id, c]));
  const brandMap = new Map(brands.map(b => [b.id, b]));
  const activeModels = models.filter(m => m.is_active !== false);

  const defaultChangesByServiceId = new Map<string, PriceAdjustmentChangeItem>();
  for (const ch of changes) {
    if (ch.kind === 'SERVICE_DEFAULT') {
      defaultChangesByServiceId.set(ch.service_id, ch);
    }
  }

  const explicitOverrideChangesByKey = new Map<string, PriceAdjustmentChangeItem>();
  const addedKeys = new Set<string>();
  const modelRows: PriceAdjustmentReportModelRow[] = [];

  for (const ch of changes) {
    if (ch.kind === 'MODEL_SERVICE_OVERRIDE' && ch.model_id) {
      explicitOverrideChangesByKey.set(`${ch.model_id}::${ch.service_id}`, ch);
    }
  }

  // 1. Expandir alterações diretas em modelos (preços customizados ou retorno ao padrão)
  for (const ch of changes) {
    if (ch.kind !== 'MODEL_SERVICE_OVERRIDE' || !ch.model_id) continue;
    const model = modelMap.get(ch.model_id);
    if (!model || model.is_active === false) continue;

    const srv = serviceMap.get(ch.service_id);
    const defaultChange = defaultChangesByServiceId.get(ch.service_id);
    const oldDefault = round2(
      defaultChange?.old_price ?? Number(srv?.default_price || 0)
    );
    const newDefault = round2(
      defaultChange?.new_price ?? Number(srv?.default_price || 0)
    );

    const oldPrice = round2(
      ch.old_price !== null && ch.old_price !== undefined ? Number(ch.old_price) : oldDefault
    );
    const isCleared = ch.new_price === null || ch.new_price === undefined;
    const newPrice = round2(isCleared ? newDefault : Number(ch.new_price));
    const { deltaValue, deltaPercent } = formatPriceDeltaSummary(oldPrice, newPrice, oldPrice);

    const key = `${model.id}::${ch.service_id}`;
    addedKeys.add(key);

    modelRows.push({
      modelId: model.id,
      modelName: model.name || ch.model_name || 'Modelo',
      brandName: brandMap.get(model.brand_id || '')?.name || model.brand_name || '—',
      categoryName: categoryMap.get(model.category_id)?.name || '—',
      serviceId: ch.service_id,
      serviceName: srv?.name || ch.service_name || 'Serviço',
      pricingOrigin: isCleared ? 'CLEARED_TO_DEFAULT' : 'CUSTOM_OVERRIDE',
      oldPrice,
      newPrice,
      deltaValue,
      deltaPercent
    });
  }

  // 2. Expandir modelos ativos compatíveis que herdam um preço padrão alterado
  for (const ch of changes) {
    if (ch.kind !== 'SERVICE_DEFAULT') continue;
    const srv = serviceMap.get(ch.service_id) ?? {
      id: ch.service_id,
      category_ids: undefined,
      name: ch.service_name
    };
    const oldPrice = round2(Number(ch.old_price || 0));
    const newPrice = round2(Number(ch.new_price || 0));
    const { deltaValue, deltaPercent } = formatPriceDeltaSummary(oldPrice, newPrice, oldPrice);

    for (const model of activeModels) {
      if (!isServiceCompatibleWithModel(srv, model)) continue;

      const key = `${model.id}::${ch.service_id}`;
      if (addedKeys.has(key)) continue;

      const draftOverride = draftModelOverrides?.[model.id]?.[ch.service_id];
      const explicitChange = explicitOverrideChangesByKey.get(key);
      const effectiveOverride =
        draftOverride !== undefined
          ? draftOverride
          : explicitChange
            ? explicitChange.new_price ?? null
            : model.service_prices?.[ch.service_id] ?? null;

      if (effectiveOverride !== null && effectiveOverride !== undefined) continue;

      addedKeys.add(key);
      modelRows.push({
        modelId: model.id,
        modelName: model.name,
        brandName: brandMap.get(model.brand_id || '')?.name || model.brand_name || '—',
        categoryName: categoryMap.get(model.category_id)?.name || '—',
        serviceId: ch.service_id,
        serviceName: (srv as Service).name || ch.service_name || 'Serviço',
        pricingOrigin: 'INHERITED_DEFAULT',
        oldPrice,
        newPrice,
        deltaValue,
        deltaPercent
      });
    }
  }

  modelRows.sort((a, b) => {
    const catCmp = a.categoryName.localeCompare(b.categoryName, 'pt-BR');
    if (catCmp !== 0) return catCmp;
    const brandCmp = a.brandName.localeCompare(b.brandName, 'pt-BR');
    if (brandCmp !== 0) return brandCmp;
    const modCmp = a.modelName.localeCompare(b.modelName, 'pt-BR');
    if (modCmp !== 0) return modCmp;
    return a.serviceName.localeCompare(b.serviceName, 'pt-BR');
  });

  // 3. Linhas resumo dos serviços padrão alterados
  const serviceRows: PriceAdjustmentReportServiceRow[] = [];
  for (const ch of changes) {
    if (ch.kind !== 'SERVICE_DEFAULT') continue;
    const srv = serviceMap.get(ch.service_id);
    const oldPrice = round2(Number(ch.old_price || 0));
    const newPrice = round2(Number(ch.new_price || 0));
    const { deltaValue, deltaPercent } = formatPriceDeltaSummary(oldPrice, newPrice, oldPrice);
    const inheritedModelsCount = modelRows.filter(
      r =>
        r.serviceId === ch.service_id &&
        (r.pricingOrigin === 'INHERITED_DEFAULT' || r.pricingOrigin === 'CLEARED_TO_DEFAULT')
    ).length;

    serviceRows.push({
      serviceId: ch.service_id,
      serviceName: srv?.name || ch.service_name || 'Serviço',
      oldPrice,
      newPrice,
      deltaValue,
      deltaPercent,
      inheritedModelsCount
    });
  }

  const impactedModelsCount = new Set(modelRows.map(r => r.modelId)).size;
  const percentSamples = (modelRows.length > 0 ? modelRows : serviceRows)
    .map(r => r.deltaPercent)
    .filter((p): p is number => p !== null && Number.isFinite(p));
  const averageDeltaPercent =
    percentSamples.length > 0
      ? Math.round((percentSamples.reduce((acc, p) => acc + p, 0) / percentSamples.length) * 10) / 10
      : null;

  return {
    companyName: companyName || 'Empresa',
    title: title || 'Relatório de Mudanças de Preços',
    notes: notes || null,
    statusLabel: statusLabel || 'Rascunho',
    scheduledForIso: scheduledForIso || null,
    appliedAtIso: appliedAtIso || null,
    actorName: actorName || null,
    generatedAtIso,
    rawChangesCount: changes.length,
    impactedModelsCount,
    averageDeltaPercent,
    serviceRows,
    modelRows
  };
}

export function buildPriceAdjustmentReportCsv(report: PriceAdjustmentReportData): string {
  const headers = [
    'Tipo',
    'Categoria',
    'Marca',
    'Modelo',
    'Serviço',
    'Origem do Preço',
    'Preço Anterior (R$)',
    'Novo Preço (R$)',
    'Diferença (R$)',
    'Variação (%)'
  ];

  const csvRows: string[] = [];

  for (const sRow of report.serviceRows) {
    const line = [
      'Serviço (Padrão)',
      'Todos compatíveis',
      '—',
      `${sRow.inheritedModelsCount} modelo(s) herdando`,
      sRow.serviceName,
      'Preço Padrão do Serviço',
      formatDecimalPtBr(sRow.oldPrice),
      formatDecimalPtBr(sRow.newPrice),
      (sRow.deltaValue >= 0 ? '+' : '-') + formatDecimalPtBr(Math.abs(sRow.deltaValue)),
      sRow.deltaPercent !== null ? `${sRow.deltaPercent >= 0 ? '+' : ''}${formatDecimalPtBr(sRow.deltaPercent)}%` : '—'
    ]
      .map(escapeCsvCell)
      .join(';');
    csvRows.push(line);
  }

  for (const mRow of report.modelRows) {
    const line = [
      'Modelo',
      mRow.categoryName,
      mRow.brandName,
      mRow.modelName,
      mRow.serviceName,
      formatOriginLabel(mRow.pricingOrigin),
      formatDecimalPtBr(mRow.oldPrice),
      formatDecimalPtBr(mRow.newPrice),
      (mRow.deltaValue >= 0 ? '+' : '-') + formatDecimalPtBr(Math.abs(mRow.deltaValue)),
      mRow.deltaPercent !== null ? `${mRow.deltaPercent >= 0 ? '+' : ''}${formatDecimalPtBr(mRow.deltaPercent)}%` : '—'
    ]
      .map(escapeCsvCell)
      .join(';');
    csvRows.push(line);
  }

  return '\uFEFF' + [headers.map(escapeCsvCell).join(';'), ...csvRows].join('\r\n');
}

function formatSignedDeltaHtml(deltaValue: number, deltaPercent: number | null): string {
  const sign = deltaValue > 0 ? '+' : '';
  const pct =
    deltaPercent !== null
      ? ` (${deltaPercent > 0 ? '+' : ''}${deltaPercent.toFixed(1).replace('.', ',')}%)`
      : '';
  const color =
    deltaValue > 0 ? '#047857' : deltaValue < 0 ? '#be123c' : '#475569';
  return `<span style="color:${color};font-weight:700;">${escapeHtml(
    `${sign}${formatCurrency(deltaValue)}${pct}`
  )}</span>`;
}

export function buildPriceAdjustmentReportHtml(report: PriceAdjustmentReportData): string {
  const avgLabel =
    report.averageDeltaPercent !== null
      ? `${report.averageDeltaPercent > 0 ? '+' : ''}${report.averageDeltaPercent
          .toFixed(1)
          .replace('.', ',')}%`
      : '—';

  const serviceRowsHtml = report.serviceRows
    .map(
      r => `
      <tr>
        <td><strong>${escapeHtml(r.serviceName)}</strong></td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(r.oldPrice))}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(formatCurrency(r.newPrice))}</td>
        <td style="text-align:right;">${formatSignedDeltaHtml(r.deltaValue, r.deltaPercent)}</td>
        <td style="text-align:right;">${escapeHtml(r.inheritedModelsCount)} modelo(s)</td>
      </tr>`
    )
    .join('');

  const modelRowsHtml = report.modelRows
    .map(
      r => `
      <tr>
        <td>${escapeHtml(r.categoryName)}</td>
        <td>${escapeHtml(r.brandName)}</td>
        <td><strong>${escapeHtml(r.modelName)}</strong></td>
        <td>${escapeHtml(r.serviceName)}</td>
        <td><span class="pill pill-${escapeHtml(r.pricingOrigin)}">${escapeHtml(
          formatOriginLabel(r.pricingOrigin)
        )}</span></td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(r.oldPrice))}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(formatCurrency(r.newPrice))}</td>
        <td style="text-align:right;">${formatSignedDeltaHtml(r.deltaValue, r.deltaPercent)}</td>
      </tr>`
    )
    .join('');

  const metaParts: string[] = [
    `<span><strong>Status:</strong> ${escapeHtml(report.statusLabel)}</span>`,
    `<span><strong>Emitido em:</strong> ${escapeHtml(formatDateTime(report.generatedAtIso))}</span>`
  ];
  if (report.scheduledForIso) {
    metaParts.push(
      `<span><strong>Vigência programada:</strong> ${escapeHtml(
        formatDateTime(report.scheduledForIso)
      )}</span>`
    );
  }
  if (report.appliedAtIso) {
    metaParts.push(
      `<span><strong>Aplicado em:</strong> ${escapeHtml(
        formatDateTime(report.appliedAtIso)
      )}</span>`
    );
  }
  if (report.actorName) {
    metaParts.push(`<span><strong>Responsável:</strong> ${escapeHtml(report.actorName)}</span>`);
  }

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(report.title)} - ${escapeHtml(report.companyName)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 18px;
      font-size: 11px;
      line-height: 1.4;
    }
    .header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .company { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #047857; letter-spacing: 0.04em; }
    h1 { margin: 2px 0 4px; font-size: 18px; font-weight: 800; color: #0f172a; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 10px; color: #475569; }
    .notes { margin-top: 6px; padding: 6px 10px; background: #f8fafc; border-left: 3px solid #059669; font-size: 10.5px; color: #334155; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .kpi-value { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    h2 { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em; color: #0f172a; margin: 14px 0 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 5px 7px; text-align: left; font-size: 10px; }
    th { background: #f1f5f9; font-weight: 800; color: #334155; }
    tr:nth-child(even) td { background: #fcfcfd; }
    .pill { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 9px; font-weight: 700; border: 1px solid transparent; }
    .pill-CUSTOM_OVERRIDE { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .pill-INHERITED_DEFAULT { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .pill-CLEARED_TO_DEFAULT { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .footer { margin-top: 12px; padding-top: 8px; border-top: 1px solid #e2e8f0; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 0; }
      tr { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="company">${escapeHtml(report.companyName)}</div>
      <h1>${escapeHtml(report.title)}</h1>
      <div class="meta">${metaParts.join('')}</div>
      ${report.notes ? `<div class="notes"><strong>Observações:</strong> ${escapeHtml(report.notes)}</div>` : ''}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Alterações no Lote</div>
      <div class="kpi-value">${escapeHtml(report.rawChangesCount)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Modelos Impactados</div>
      <div class="kpi-value">${escapeHtml(report.impactedModelsCount)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Serviços Padrão</div>
      <div class="kpi-value">${escapeHtml(report.serviceRows.length)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Variação Média</div>
      <div class="kpi-value">${escapeHtml(avgLabel)}</div>
    </div>
  </div>

  ${
    report.serviceRows.length > 0
      ? `<h2>Serviços com Preço Padrão Alterado</h2>
         <table>
           <thead>
             <tr>
               <th>Serviço</th>
               <th style="text-align:right;">Antes</th>
               <th style="text-align:right;">Depois</th>
               <th style="text-align:right;">Variação</th>
               <th style="text-align:right;">Modelos Herdando</th>
             </tr>
           </thead>
           <tbody>${serviceRowsHtml}</tbody>
         </table>`
      : ''
  }

  <h2>Detalhamento Completo por Modelo (${escapeHtml(report.modelRows.length)} registro(s))</h2>
  <table>
    <thead>
      <tr>
        <th>Categoria</th>
        <th>Marca</th>
        <th>Modelo</th>
        <th>Serviço</th>
        <th>Origem do Preço</th>
        <th style="text-align:right;">Antes</th>
        <th style="text-align:right;">Depois</th>
        <th style="text-align:right;">Variação</th>
      </tr>
    </thead>
    <tbody>
      ${
        modelRowsHtml ||
        `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:12px;">Nenhum modelo ativo compatível impactado.</td></tr>`
      }
    </tbody>
  </table>

  <div class="footer">
    <span>Agil OS • Relatório de Adequação de Preços</span>
    <span>Válido apenas para novas Ordens de Serviço</span>
  </div>
</body>
</html>`;
}

export function downloadPriceAdjustmentReportCsv(
  report: PriceAdjustmentReportData,
  filePrefix: string = 'relatorio-mudancas-preco'
): void {
  if (typeof document === 'undefined') return;
  const csv = buildPriceAdjustmentReportCsv(report);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const slug = report.title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const datePart = new Date(report.generatedAtIso).toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${filePrefix}-${slug || 'lote'}-${datePart}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function printPriceAdjustmentReport(report: PriceAdjustmentReportData): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const html = buildPriceAdjustmentReportHtml(report);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  setTimeout(() => {
    try {
      const win = iframe.contentWindow;
      if (win) {
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
      }
    } finally {
      setTimeout(cleanup, 60000);
    }
  }, 150);

  return true;
}
