import { describe, it, expect } from 'vitest';
import {
  AppStore,
  resolveReceiptCopyConfig,
  buildFullReceiptCopyConfig,
  buildCompactReceiptCopyConfig
} from '../../src/lib/store';
import {
  DEFAULT_RECEIPT_SECTION_ORDER,
  buildDefaultReceiptLayoutRows,
  mergeElementWithAdjacentRow,
  moveElementHorizontally,
  moveElementToRow,
  moveReceiptSectionByStep,
  normalizeReceiptSectionOrder,
  reorderReceiptSections,
  resetRowColumnWidths,
  resizeAdjacentRowElements,
  resizeRowElementWidth,
  resolveReceiptStyleConfig,
  resolveRowColumnWidths,
  splitElementToOwnRow,
  syncLegacyFlagsFromLayoutRows,
  updateReceiptElement
} from '../../src/lib/receipt-layout';
import { buildStructuredReceiptPayload } from '../../src/lib/direct-print';
import { buildDemoReceiptOrder } from '../../src/components/impressao/ReceiptCopyRenderer';

describe('Central de Configurações de Impressão & Comandas Térmicas', () => {
  const tenantId = 'comp-supreme-001';

  it('1. Deve carregar configurações de impressão padrão com 2 vias na entrada e 1 via na entrega', () => {
    const settings = AppStore.getSettings(tenantId);
    expect(settings).toBeDefined();
    expect(settings.print_entry_copies).toBe(2);
    expect(settings.print_delivery_copies).toBe(1);
    expect(settings.auto_print_on_entry).toBe(true);
    expect(settings.auto_print_on_delivery).toBe(true);
    expect(settings.printer_paper_width).toBe('80mm');
    expect(settings.show_prices_on_receipt).toBe(true);
    expect(settings.show_qr_code_on_receipt).toBe(true);
  });

  it('2. Deve permitir alterar para 1 via na entrada e desativar impressão automática na entrega', () => {
    const updated = AppStore.updateSettings(tenantId, {
      print_entry_copies: 1,
      print_delivery_copies: 0,
      auto_print_on_delivery: false,
      printer_paper_width: '58mm',
      thermal_paper_width_mm: 58,
      receipt_header: 'TESTE DE CABEÇALHO PERSONALIZADO',
      receipt_footer: 'Garantia legal de 90 dias.',
      receipt_delivery_footer: 'Retirei o aparelho funcionando perfeitamente.'
    }, 'Admin Teste');

    expect(updated.print_entry_copies).toBe(1);
    expect(updated.print_delivery_copies).toBe(0);
    expect(updated.auto_print_on_delivery).toBe(false);
    expect(updated.printer_paper_width).toBe('58mm');
    expect(updated.thermal_paper_width_mm).toBe(58);
    expect(updated.receipt_header).toBe('TESTE DE CABEÇALHO PERSONALIZADO');

    // Verificar persistência
    const reloaded = AppStore.getSettings(tenantId);
    expect(reloaded.print_entry_copies).toBe(1);
    expect(reloaded.print_delivery_copies).toBe(0);
    expect(reloaded.auto_print_on_delivery).toBe(false);
  });

  it('3. Deve registrar auditoria detalhada com as alterações de impressão', () => {
    const logs = AppStore.getAuditLogs(tenantId);
    const lastLog = logs.find(l => l.action === 'ALTERACAO_CONFIGURACOES');
    expect(lastLog).toBeDefined();
    expect(lastLog?.details).toContain('Vias de impressão');
  });

  it('4. Deve permitir alternar exibição de elementos visíveis (QR code, checklist, assinaturas, CNPJ)', () => {
    const updated = AppStore.updateSettings(tenantId, {
      show_qr_code_on_receipt: false,
      show_checklist_on_receipt: true,
      show_accessories_on_receipt: true,
      show_customer_signature_line: true,
      show_attendant_signature_line: true,
      show_company_cnpj: true
    }, 'Admin Teste');

    expect(updated.show_qr_code_on_receipt).toBe(false);
    expect(updated.show_attendant_signature_line).toBe(true);
  });

  it('5. Deve permitir configurar 1ª e 2ª via de forma totalmente independente e persistir individualmente', () => {
    const customCopy1 = buildFullReceiptCopyConfig({
      custom_title: 'VIA DA OFICINA - CONTROLE INTERNO',
      show_qr_code: false,
      show_attendant_signature: true
    });
    const customCopy2 = buildCompactReceiptCopyConfig({
      custom_title: 'VIA COMPLETA DO CLIENTE',
      show_item_services: true,
      show_reported_issue: true,
      show_accessories: true,
      show_qr_code: true,
      show_prices: false
    });

    AppStore.updateSettings(
      tenantId,
      {
        print_entry_copies: 2,
        receipt_copy_1_config: customCopy1,
        receipt_copy_2_config: customCopy2
      },
      'Admin Teste'
    );

    const reloaded = AppStore.getSettings(tenantId);
    const resolved1 = resolveReceiptCopyConfig(reloaded, 1);
    const resolved2 = resolveReceiptCopyConfig(reloaded, 2);

    expect(resolved1.custom_title).toBe('VIA DA OFICINA - CONTROLE INTERNO');
    expect(resolved1.show_qr_code).toBe(false);
    expect(resolved1.show_attendant_signature).toBe(true);
    expect(resolved1.show_prices).toBe(true);

    expect(resolved2.custom_title).toBe('VIA COMPLETA DO CLIENTE');
    expect(resolved2.show_item_services).toBe(true);
    expect(resolved2.show_reported_issue).toBe(true);
    expect(resolved2.show_accessories).toBe(true);
    expect(resolved2.show_qr_code).toBe(true);
    expect(resolved2.show_prices).toBe(false);
  });

  it('6. Deve normalizar, reordenar e mover blocos do cupom sem duplicidades ou perdas', () => {
    const normalized = normalizeReceiptSectionOrder(['qr_code', 'qr_code', 'customer']);
    expect(normalized[0]).toBe('qr_code');
    expect(normalized[1]).toBe('customer');
    expect(normalized.length).toBe(DEFAULT_RECEIPT_SECTION_ORDER.length);
    expect(new Set(normalized).size).toBe(DEFAULT_RECEIPT_SECTION_ORDER.length);

    const moved = reorderReceiptSections(DEFAULT_RECEIPT_SECTION_ORDER, 'signatures', 'company_header');
    expect(moved[0]).toBe('signatures');
    expect(moved[1]).toBe('company_header');

    const stepped = moveReceiptSectionByStep(DEFAULT_RECEIPT_SECTION_ORDER, 'company_header', 'down');
    expect(stepped[0]).toBe('copy_badge');
    expect(stepped[1]).toBe('company_header');
  });

  it('7. Deve resolver tipografia e margens em mm com fallback legado e limites seguros (clamping)', () => {
    const legacyCompact = resolveReceiptStyleConfig({
      printer_font_size: 'compact',
      printer_density: 'compact'
    });
    expect(legacyCompact.font_family).toBe('courier');
    expect(legacyCompact.font_size_px).toBe(9);
    expect(legacyCompact.line_height).toBe(1.2);
    expect(legacyCompact.margin_top_mm).toBe(4);

    const clamped = resolveReceiptStyleConfig({
      receipt_style_config: {
        font_family: 'sans',
        font_size_px: 40,
        line_height: 0.5,
        margin_top_mm: -5,
        margin_bottom_mm: 99,
        margin_left_mm: 25,
        margin_right_mm: 6
      }
    });
    expect(clamped.font_family).toBe('sans');
    expect(clamped.font_size_px).toBe(18);
    expect(clamped.line_height).toBe(1);
    expect(clamped.margin_top_mm).toBe(0);
    expect(clamped.margin_bottom_mm).toBe(30);
    expect(clamped.margin_left_mm).toBe(20);
    expect(clamped.margin_right_mm).toBe(6);
  });

  it('8. Deve persistir estilo refinado, ordem e alinhamento no Store e propagar para impressão direta (Hub)', () => {
    const reordered = reorderReceiptSections(DEFAULT_RECEIPT_SECTION_ORDER, 'qr_code', 'order_meta');
    const updated = AppStore.updateSettings(
      tenantId,
      {
        receipt_style_config: {
          font_family: 'consolas',
          font_size_px: 12,
          line_height: 1.45,
          margin_top_mm: 6,
          margin_bottom_mm: 8,
          margin_left_mm: 5,
          margin_right_mm: 4
        },
        receipt_copy_1_config: buildFullReceiptCopyConfig({
          section_order: reordered,
          section_align: {
            company_header: 'left',
            financial: 'right',
            qr_code: 'center'
          }
        })
      },
      'Admin Layout'
    );

    const resolvedCopy1 = resolveReceiptCopyConfig(updated, 1);
    expect(resolvedCopy1.section_order?.[2]).toBe('qr_code');
    expect(resolvedCopy1.section_align?.company_header).toBe('left');
    expect(resolvedCopy1.section_align?.financial).toBe('right');

    const company = AppStore.getCompany(tenantId)!;
    const demoOrder = buildDemoReceiptOrder(tenantId);
    const doc = buildStructuredReceiptPayload(demoOrder, company, updated, 'entry', 1);

    expect(doc.style?.fontFamily).toBe('consolas');
    expect(doc.style?.fontSizePx).toBe(12);
    expect(doc.style?.lineHeight).toBe(1.45);
    expect(doc.style?.marginTopMm).toBe(6);
    expect(doc.style?.marginBottomMm).toBe(8);
    expect(doc.style?.marginLeftMm).toBe(5);
    expect(doc.style?.marginRightMm).toBe(4);
    expect(doc.copies[0].sectionOrder?.[2]).toBe('qr_code');
    expect(doc.copies[0].sectionAlign?.company_header).toBe('left');
    expect(doc.copies[0].sectionAlign?.financial).toBe('right');
  });

  it('9. Deve posicionar elementos livremente na vertical e horizontal (lado a lado) e aplicar fonte individual por elemento', () => {
    const baseCfg = buildFullReceiptCopyConfig();
    let rows = buildDefaultReceiptLayoutRows(baseCfg);

    // Colocar Número da OS e Data de Entrada lado a lado (merge order_date na linha acima)
    rows = mergeElementWithAdjacentRow(rows, 'order_date', 'up');
    const osDateRow = rows.find((r) => r.elements.some((e) => e.id === 'order_number'));
    expect(osDateRow?.elements.map((e) => e.id)).toEqual(['order_number', 'order_date']);

    // Inverter ordem horizontalmente para Data | OS
    rows = moveElementHorizontally(rows, 'order_date', 'left');
    const swappedRow = rows.find((r) => r.elements.some((e) => e.id === 'order_number'));
    expect(swappedRow?.elements.map((e) => e.id)).toEqual(['order_date', 'order_number']);

    // Separar de volta para linha própria e testar moveElementToRow vertical ('above')
    rows = splitElementToOwnRow(rows, 'order_number');
    expect(rows.find((r) => r.elements.some((e) => e.id === 'order_number'))?.elements.length).toBe(1);

    const customerRow = rows.find((r) => r.elements.some((e) => e.id === 'customer_name'))!;
    rows = moveElementToRow(rows, 'order_number', customerRow.id, 'above');
    const osIdx = rows.findIndex((r) => r.elements.some((e) => e.id === 'order_number'));
    const custIdx = rows.findIndex((r) => r.id === customerRow.id);
    expect(osIdx).toBe(custIdx - 1);

    // Rejuntar order_date à direita de order_number via moveElementToRow ('right') e ajustar fonte individual (18px no company_name, 14px no order_number)
    const osRowNow = rows.find((r) => r.elements.some((e) => e.id === 'order_number'))!;
    rows = moveElementToRow(rows, 'order_date', osRowNow.id, 'right');
    rows = updateReceiptElement(rows, 'company_name', { font_size_px: 18, bold: true });
    rows = updateReceiptElement(rows, 'order_number', { font_size_px: 14, width_pct: 45 });
    rows = updateReceiptElement(rows, 'order_date', { font_size_px: 10, width_pct: 55, align: 'right' });

    const synced = syncLegacyFlagsFromLayoutRows(baseCfg, rows);
    const updated = AppStore.updateSettings(tenantId, { receipt_copy_1_config: synced }, 'Layout Livre');
    const company = AppStore.getCompany(tenantId)!;
    const demoOrder = buildDemoReceiptOrder(tenantId);
    const doc = buildStructuredReceiptPayload(demoOrder, company, updated, 'entry', 1);

    const renderedOsRow = doc.copies[0].renderedRows?.find((r) =>
      r.cells.some((c) => c.elementId === 'order_number')
    );
    expect(renderedOsRow?.cells.length).toBe(2);
    expect(renderedOsRow?.cells[0].elementId).toBe('order_number');
    expect(renderedOsRow?.cells[0].fontSizePx).toBe(14);
    expect(renderedOsRow?.cells[0].widthPct).toBe(45);
    expect(renderedOsRow?.cells[1].elementId).toBe('order_date');
    expect(renderedOsRow?.cells[1].fontSizePx).toBe(10);
    expect(renderedOsRow?.cells[1].align).toBe('right');
  });

  it('10. Deve redimensionar e rebalancear larguras (%) de campos lado a lado (ex: 35% OS e 65% Entrada)', () => {
    const baseCfg = buildFullReceiptCopyConfig();
    let rows = buildDefaultReceiptLayoutRows(baseCfg);
    rows = mergeElementWithAdjacentRow(rows, 'order_date', 'up');

    // Inicialmente sem width_pct explícito -> divide igualmente em 50/50
    const rowInitial = rows.find((r) => r.elements.some((e) => e.id === 'order_number'))!;
    expect(resolveRowColumnWidths(rowInitial.elements)).toEqual([50, 50]);

    // Redimensionar order_number para 35% -> deve rebalancear order_date para 65% automaticamente
    rows = resizeRowElementWidth(rows, 'order_number', 35);
    const rowResized = rows.find((r) => r.id === rowInitial.id)!;
    expect(rowResized.elements[0].width_pct).toBe(35);
    expect(rowResized.elements[1].width_pct).toBe(65);
    expect(resolveRowColumnWidths(rowResized.elements)).toEqual([35, 65]);

    // Testar resizeAdjacentRowElements (ex: arrasto da divisória para 42%) e bounds mínimos (15%)
    rows = resizeAdjacentRowElements(rows, rowInitial.id, 'order_number', 'order_date', 42);
    const rowDragged = rows.find((r) => r.id === rowInitial.id)!;
    expect(resolveRowColumnWidths(rowDragged.elements)).toEqual([42, 58]);

    rows = resizeAdjacentRowElements(rows, rowInitial.id, 'order_number', 'order_date', 5);
    expect(resolveRowColumnWidths(rows.find((r) => r.id === rowInitial.id)!.elements)).toEqual([15, 85]);

    // Voltar para 35/65 e verificar propagação no payload de impressão direta
    rows = resizeRowElementWidth(rows, 'order_number', 35);
    const updated = AppStore.updateSettings(
      tenantId,
      { receipt_copy_1_config: syncLegacyFlagsFromLayoutRows(baseCfg, rows) },
      'Ajuste 35/65'
    );
    const company = AppStore.getCompany(tenantId)!;
    const demoOrder = buildDemoReceiptOrder(tenantId);
    const doc = buildStructuredReceiptPayload(demoOrder, company, updated, 'entry', 1);
    const renderedOsRow = doc.copies[0].renderedRows?.find((r) =>
      r.cells.some((c) => c.elementId === 'order_number')
    );
    expect(renderedOsRow?.cells[0].widthPct).toBe(35);
    expect(renderedOsRow?.cells[1].widthPct).toBe(65);

    // Resetar para proporção automática
    rows = resetRowColumnWidths(rows, rowInitial.id);
    expect(resolveRowColumnWidths(rows.find((r) => r.id === rowInitial.id)!.elements)).toEqual([50, 50]);
  });
});
