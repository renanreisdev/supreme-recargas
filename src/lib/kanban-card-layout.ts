export type KanbanCardElementId =
  | 'order_number'
  | 'internal_identifier'
  | 'model_name'
  | 'customer_name'
  | 'services'
  | 'order_notes'
  | 'weights'
  | 'quality_review'
  | 'technician'
  | 'expected_at'
  | 'elapsed_time'
  | 'result_code'
  | 'category'
  | 'customer_phone'
  | 'item_total';

export type KanbanCardElementSize = 'sm' | 'md' | 'lg' | 'xl';

export type KanbanCardElementAlign = 'left' | 'center' | 'right';

export type KanbanCardElementWidth = 'auto' | 25 | 33 | 50 | 66 | 75;

export type KanbanCardDensity = 'compact' | 'normal' | 'spacious';

export interface KanbanCardElementConfig {
  id: KanbanCardElementId;
  size: KanbanCardElementSize;
  bold?: boolean;
  align?: KanbanCardElementAlign;
  width?: KanbanCardElementWidth;
}

export interface KanbanCardLayoutRow {
  id: string;
  items: KanbanCardElementConfig[];
}

export interface KanbanCardLayoutConfig {
  version: 1;
  density: KanbanCardDensity;
  rows: KanbanCardLayoutRow[];
}

export interface KanbanCardElementMeta {
  id: KanbanCardElementId;
  label: string;
  shortLabel: string;
  description: string;
  defaultSize: KanbanCardElementSize;
  defaultBold: boolean;
  defaultVisible: boolean;
  requiresFinancialPermission?: boolean;
  category: 'principal' | 'tecnico' | 'extras';
}

export const KANBAN_CARD_ELEMENT_SIZE_OPTIONS: Array<{
  value: KanbanCardElementSize;
  label: string;
  hint: string;
}> = [
  { value: 'sm', label: 'P', hint: 'Pequeno / compacto' },
  { value: 'md', label: 'M', hint: 'Médio / padrão' },
  { value: 'lg', label: 'G', hint: 'Grande / destaque' },
  { value: 'xl', label: 'GG', hint: 'Extra grande' }
];

export const KANBAN_CARD_DENSITY_OPTIONS: Array<{
  value: KanbanCardDensity;
  label: string;
}> = [
  { value: 'compact', label: 'Compacto' },
  { value: 'normal', label: 'Normal' },
  { value: 'spacious', label: 'Amplo' }
];

export const KANBAN_CARD_ELEMENT_ALIGN_OPTIONS: Array<{
  value: KanbanCardElementAlign;
  label: string;
}> = [
  { value: 'left', label: 'Esquerda' },
  { value: 'center', label: 'Centro' },
  { value: 'right', label: 'Direita' }
];

export const KANBAN_CARD_ELEMENT_WIDTH_OPTIONS: Array<{
  value: KanbanCardElementWidth;
  label: string;
  hint: string;
}> = [
  { value: 'auto', label: 'Auto', hint: 'Largura automática pelo conteúdo' },
  { value: 25, label: '25%', hint: '1/4 da linha' },
  { value: 33, label: '33%', hint: '1/3 da linha' },
  { value: 50, label: '50%', hint: 'Metade da linha' },
  { value: 66, label: '66%', hint: '2/3 da linha' },
  { value: 75, label: '75%', hint: '3/4 da linha' }
];

export const KANBAN_CARD_ELEMENT_CATALOG: KanbanCardElementMeta[] = [
  {
    id: 'order_number',
    label: 'Número da OS',
    shortLabel: 'Nº OS',
    description: 'Código da Ordem de Serviço e selo de recém-chegada.',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: true,
    category: 'principal'
  },
  {
    id: 'internal_identifier',
    label: 'Nº de Série / Identificador',
    shortLabel: 'Nº Série',
    description: 'Identificador físico do cartucho ou equipamento (#).',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: true,
    category: 'principal'
  },
  {
    id: 'model_name',
    label: 'Modelo / Equipamento',
    shortLabel: 'Modelo',
    description: 'Nome ou descrição completa do modelo.',
    defaultSize: 'md',
    defaultBold: true,
    defaultVisible: true,
    category: 'principal'
  },
  {
    id: 'customer_name',
    label: 'Nome do Cliente',
    shortLabel: 'Cliente',
    description: 'Cliente vinculado à Ordem de Serviço.',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: true,
    category: 'principal'
  },
  {
    id: 'services',
    label: 'Serviços Executados',
    shortLabel: 'Serviços',
    description: 'Etiquetas dos serviços previstos no item.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: true,
    category: 'tecnico'
  },
  {
    id: 'order_notes',
    label: 'Observações da OS',
    shortLabel: 'Observações',
    description: 'Prévia do campo de observações registradas na entrada.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: true,
    category: 'principal'
  },
  {
    id: 'weights',
    label: 'Pesagem (Entrada / Líquido)',
    shortLabel: 'Pesagem',
    description: 'Peso de entrada e ganho líquido registrado na recarga.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: true,
    category: 'tecnico'
  },
  {
    id: 'quality_review',
    label: 'Qualidade & Fotos',
    shortLabel: 'Qualidade',
    description: 'Status da revisão de qualidade e quantidade de fotos anexadas.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: true,
    category: 'tecnico'
  },
  {
    id: 'technician',
    label: 'Técnico Responsável',
    shortLabel: 'Técnico',
    description: 'Técnico atribuído com atalho "+ Pegar p/ Mim" ou "Transferir".',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: true,
    category: 'tecnico'
  },
  {
    id: 'expected_at',
    label: 'Prazo / Previsão de Entrega',
    shortLabel: 'Prazo',
    description: 'Data prevista de entrega com alerta automático de vencimento.',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: false,
    category: 'extras'
  },
  {
    id: 'elapsed_time',
    label: 'Tempo na Bancada',
    shortLabel: 'Tempo',
    description: 'Quanto tempo o item está na fila desde a entrada.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: false,
    category: 'extras'
  },
  {
    id: 'result_code',
    label: 'Parecer Técnico',
    shortLabel: 'Parecer',
    description: 'Resultado técnico selecionado para o item.',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: false,
    category: 'extras'
  },
  {
    id: 'category',
    label: 'Categoria do Item',
    shortLabel: 'Categoria',
    description: 'Categoria do equipamento/cartucho (ex.: Jato de Tinta, Toner).',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: false,
    category: 'extras'
  },
  {
    id: 'customer_phone',
    label: 'Telefone do Cliente',
    shortLabel: 'Telefone',
    description: 'Contato rápido do cliente da OS.',
    defaultSize: 'sm',
    defaultBold: false,
    defaultVisible: false,
    category: 'extras'
  },
  {
    id: 'item_total',
    label: 'Valor do Item',
    shortLabel: 'Valor',
    description: 'Subtotal financeiro do item (somente perfis com relatório financeiro).',
    defaultSize: 'sm',
    defaultBold: true,
    defaultVisible: false,
    requiresFinancialPermission: true,
    category: 'extras'
  }
];

export const KANBAN_CARD_ELEMENT_MAP: Record<KanbanCardElementId, KanbanCardElementMeta> =
  KANBAN_CARD_ELEMENT_CATALOG.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<KanbanCardElementId, KanbanCardElementMeta>);

const VALID_ELEMENT_IDS = new Set<KanbanCardElementId>(
  KANBAN_CARD_ELEMENT_CATALOG.map(el => el.id)
);

const VALID_SIZES = new Set<KanbanCardElementSize>(['sm', 'md', 'lg', 'xl']);
const VALID_ALIGNS = new Set<KanbanCardElementAlign>(['left', 'center', 'right']);
const VALID_WIDTHS = new Set<KanbanCardElementWidth>(['auto', 25, 33, 50, 66, 75]);
const VALID_DENSITIES = new Set<KanbanCardDensity>(['compact', 'normal', 'spacious']);
const MAX_ITEMS_PER_ROW = 3;

export const DEFAULT_KANBAN_CARD_LAYOUT: KanbanCardLayoutConfig = {
  version: 1,
  density: 'normal',
  rows: [
    {
      id: 'row-1',
      items: [
        { id: 'order_number', size: 'sm', bold: true, align: 'left', width: 'auto' },
        { id: 'internal_identifier', size: 'sm', bold: true, align: 'right', width: 'auto' }
      ]
    },
    { id: 'row-2', items: [{ id: 'model_name', size: 'md', bold: true, align: 'left', width: 'auto' }] },
    { id: 'row-3', items: [{ id: 'customer_name', size: 'sm', bold: true, align: 'left', width: 'auto' }] },
    { id: 'row-4', items: [{ id: 'services', size: 'sm', bold: false, align: 'left', width: 'auto' }] },
    { id: 'row-5', items: [{ id: 'order_notes', size: 'sm', bold: false, align: 'left', width: 'auto' }] },
    { id: 'row-6', items: [{ id: 'weights', size: 'sm', bold: false, align: 'left', width: 'auto' }] },
    { id: 'row-7', items: [{ id: 'quality_review', size: 'sm', bold: false, align: 'left', width: 'auto' }] },
    { id: 'row-8', items: [{ id: 'technician', size: 'sm', bold: false, align: 'left', width: 'auto' }] }
  ]
};

export interface KanbanCardPresetDefinition {
  id: 'default' | 'compact' | 'technical' | 'counter';
  label: string;
  description: string;
  layout: KanbanCardLayoutConfig;
}

export const KANBAN_CARD_PRESETS: KanbanCardPresetDefinition[] = [
  {
    id: 'default',
    label: 'Padrão',
    description: 'Layout equilibrado clássico do sistema.',
    layout: DEFAULT_KANBAN_CARD_LAYOUT
  },
  {
    id: 'compact',
    label: 'Compacto',
    description: 'Alta densidade para caber mais OS na tela.',
    layout: {
      version: 1,
      density: 'compact',
      rows: [
        {
          id: 'row-1',
          items: [
            { id: 'order_number', size: 'sm', bold: true },
            { id: 'internal_identifier', size: 'md', bold: true }
          ]
        },
        { id: 'row-2', items: [{ id: 'model_name', size: 'sm', bold: true }] },
        {
          id: 'row-3',
          items: [
            { id: 'customer_name', size: 'sm', bold: false },
            { id: 'elapsed_time', size: 'sm', bold: false }
          ]
        },
        { id: 'row-4', items: [{ id: 'technician', size: 'sm', bold: false }] }
      ]
    }
  },
  {
    id: 'technical',
    label: 'Foco Técnico',
    description: 'Serial em destaque máximo, serviços, pesagem e parecer.',
    layout: {
      version: 1,
      density: 'normal',
      rows: [
        {
          id: 'row-1',
          items: [
            { id: 'internal_identifier', size: 'xl', bold: true },
            { id: 'order_number', size: 'sm', bold: false }
          ]
        },
        { id: 'row-2', items: [{ id: 'model_name', size: 'lg', bold: true }] },
        { id: 'row-3', items: [{ id: 'services', size: 'md', bold: false }] },
        { id: 'row-4', items: [{ id: 'weights', size: 'md', bold: true }] },
        { id: 'row-5', items: [{ id: 'order_notes', size: 'sm', bold: false }] },
        {
          id: 'row-6',
          items: [
            { id: 'quality_review', size: 'sm', bold: false },
            { id: 'result_code', size: 'sm', bold: false }
          ]
        },
        {
          id: 'row-7',
          items: [
            { id: 'customer_name', size: 'sm', bold: false },
            { id: 'technician', size: 'sm', bold: false }
          ]
        }
      ]
    }
  },
  {
    id: 'counter',
    label: 'Foco Balcão',
    description: 'Destaque para cliente, prazo de entrega, telefone e parecer.',
    layout: {
      version: 1,
      density: 'normal',
      rows: [
        {
          id: 'row-1',
          items: [
            { id: 'order_number', size: 'md', bold: true },
            { id: 'expected_at', size: 'sm', bold: true }
          ]
        },
        { id: 'row-2', items: [{ id: 'customer_name', size: 'lg', bold: true }] },
        {
          id: 'row-3',
          items: [
            { id: 'model_name', size: 'md', bold: true },
            { id: 'internal_identifier', size: 'sm', bold: true }
          ]
        },
        {
          id: 'row-4',
          items: [
            { id: 'customer_phone', size: 'sm', bold: false },
            { id: 'result_code', size: 'sm', bold: true }
          ]
        },
        { id: 'row-5', items: [{ id: 'order_notes', size: 'sm', bold: false }] },
        { id: 'row-6', items: [{ id: 'technician', size: 'sm', bold: false }] }
      ]
    }
  }
];

function reindexRows(rows: KanbanCardLayoutRow[]): KanbanCardLayoutRow[] {
  return rows
    .filter(r => r.items.length > 0)
    .map((r, index) => ({
      id: `row-${index + 1}`,
      items: r.items.slice(0, MAX_ITEMS_PER_ROW)
    }));
}

export function cloneKanbanCardLayout(layout: KanbanCardLayoutConfig): KanbanCardLayoutConfig {
  return {
    version: 1,
    density: layout.density,
    rows: layout.rows.map((r, idx) => ({
      id: r.id || `row-${idx + 1}`,
      items: r.items.map(it => ({
        id: it.id,
        size: it.size,
        bold: Boolean(it.bold),
        align: it.align && VALID_ALIGNS.has(it.align) ? it.align : 'left',
        width: it.width !== undefined && VALID_WIDTHS.has(it.width) ? it.width : 'auto'
      }))
    }))
  };
}

export function normalizeKanbanCardLayout(raw?: unknown): KanbanCardLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return cloneKanbanCardLayout(DEFAULT_KANBAN_CARD_LAYOUT);
  }

  const obj = raw as Record<string, unknown>;
  const rawDensity = typeof obj.density === 'string' ? obj.density : 'normal';
  const density: KanbanCardDensity = VALID_DENSITIES.has(rawDensity as KanbanCardDensity)
    ? (rawDensity as KanbanCardDensity)
    : 'normal';

  const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
  const seen = new Set<KanbanCardElementId>();
  const normalizedRows: KanbanCardLayoutRow[] = [];

  for (const rawRow of rawRows) {
    if (!rawRow || typeof rawRow !== 'object') continue;
    const rawItems = Array.isArray((rawRow as Record<string, unknown>).items)
      ? ((rawRow as Record<string, unknown>).items as unknown[])
      : [];

    const rowItems: KanbanCardElementConfig[] = [];
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const itemObj = rawItem as Record<string, unknown>;
      const id = String(itemObj.id || '') as KanbanCardElementId;
      if (!VALID_ELEMENT_IDS.has(id) || seen.has(id)) continue;

      const meta = KANBAN_CARD_ELEMENT_MAP[id];
      const rawSize = typeof itemObj.size === 'string' ? itemObj.size : meta.defaultSize;
      const size: KanbanCardElementSize = VALID_SIZES.has(rawSize as KanbanCardElementSize)
        ? (rawSize as KanbanCardElementSize)
        : meta.defaultSize;
      const bold = typeof itemObj.bold === 'boolean' ? itemObj.bold : meta.defaultBold;
      const rawAlign = typeof itemObj.align === 'string' ? itemObj.align : 'left';
      const align: KanbanCardElementAlign = VALID_ALIGNS.has(rawAlign as KanbanCardElementAlign)
        ? (rawAlign as KanbanCardElementAlign)
        : 'left';
      const rawWidth = itemObj.width === 'auto'
        ? 'auto'
        : typeof itemObj.width === 'number'
          ? itemObj.width
          : typeof itemObj.width === 'string' && itemObj.width.trim() !== ''
            ? Number(itemObj.width)
            : 'auto';
      const width: KanbanCardElementWidth = VALID_WIDTHS.has(rawWidth as KanbanCardElementWidth)
        ? (rawWidth as KanbanCardElementWidth)
        : 'auto';

      seen.add(id);
      if (rowItems.length < MAX_ITEMS_PER_ROW) {
        rowItems.push({ id, size, bold, align, width });
      } else {
        // Overflow from malformed >3 row is placed on its own row cleanly
        normalizedRows.push({ id: `row-${normalizedRows.length + 1}`, items: rowItems.splice(0) });
        rowItems.push({ id, size, bold, align, width });
      }
    }

    if (rowItems.length > 0) {
      normalizedRows.push({
        id: `row-${normalizedRows.length + 1}`,
        items: rowItems
      });
    }
  }

  if (normalizedRows.length === 0) {
    return {
      ...cloneKanbanCardLayout(DEFAULT_KANBAN_CARD_LAYOUT),
      density
    };
  }

  return {
    version: 1,
    density,
    rows: reindexRows(normalizedRows)
  };
}

export function isDefaultKanbanCardLayout(layout: KanbanCardLayoutConfig): boolean {
  const a = normalizeKanbanCardLayout(layout);
  const b = DEFAULT_KANBAN_CARD_LAYOUT;
  if (a.density !== b.density || a.rows.length !== b.rows.length) return false;
  for (let i = 0; i < a.rows.length; i++) {
    const rowA = a.rows[i];
    const rowB = b.rows[i];
    if (rowA.items.length !== rowB.items.length) return false;
    for (let j = 0; j < rowA.items.length; j++) {
      const itemA = rowA.items[j];
      const itemB = rowB.items[j];
      if (
        itemA.id !== itemB.id ||
        itemA.size !== itemB.size ||
        Boolean(itemA.bold) !== Boolean(itemB.bold) ||
        (itemA.align || 'left') !== (itemB.align || 'left') ||
        (itemA.width ?? 'auto') !== (itemB.width ?? 'auto')
      ) {
        return false;
      }
    }
  }
  return true;
}

export function getVisibleElementIds(layout: KanbanCardLayoutConfig): Set<KanbanCardElementId> {
  const ids = new Set<KanbanCardElementId>();
  for (const row of layout.rows) {
    for (const item of row.items) {
      ids.add(item.id);
    }
  }
  return ids;
}

export function getHiddenElements(
  layout: KanbanCardLayoutConfig,
  canViewFinancials: boolean
): KanbanCardElementMeta[] {
  const visible = getVisibleElementIds(layout);
  return KANBAN_CARD_ELEMENT_CATALOG.filter(meta => {
    if (meta.requiresFinancialPermission && !canViewFinancials) return false;
    return !visible.has(meta.id);
  });
}

export function findElementPosition(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId
): { rowIndex: number; itemIndex: number; config: KanbanCardElementConfig } | null {
  for (let r = 0; r < layout.rows.length; r++) {
    const items = layout.rows[r].items;
    for (let c = 0; c < items.length; c++) {
      if (items[c].id === elementId) {
        return { rowIndex: r, itemIndex: c, config: items[c] };
      }
    }
  }
  return null;
}

export type KanbanCardDropTarget =
  | { type: 'new-row'; rowIndex: number }
  | {
      type: 'same-row';
      rowIndex: number;
      side: 'left' | 'right';
      targetElementId?: KanbanCardElementId;
    };

export function moveElementInLayout(
  layout: KanbanCardLayoutConfig,
  sourceId: KanbanCardElementId,
  target: KanbanCardDropTarget
): KanbanCardLayoutConfig {
  if (!VALID_ELEMENT_IDS.has(sourceId)) return layout;
  const next = cloneKanbanCardLayout(layout);

  const existingPos = findElementPosition(next, sourceId);
  const meta = KANBAN_CARD_ELEMENT_MAP[sourceId];
  const elementConfig: KanbanCardElementConfig = existingPos
    ? { ...existingPos.config }
    : { id: sourceId, size: meta.defaultSize, bold: meta.defaultBold, align: 'left', width: 'auto' };

  let targetRowIndex = target.rowIndex;

  if (existingPos) {
    const sourceRow = next.rows[existingPos.rowIndex];
    const sourceWasAloneInRow = sourceRow.items.length === 1;
    sourceRow.items.splice(existingPos.itemIndex, 1);

    // If source row becomes empty and was above target row, adjust target index
    if (sourceWasAloneInRow && existingPos.rowIndex < targetRowIndex) {
      if (target.type === 'new-row') {
        targetRowIndex = Math.max(0, targetRowIndex - 1);
      } else {
        targetRowIndex = Math.max(0, targetRowIndex - 1);
      }
    }

    if (sourceRow.items.length === 0) {
      next.rows.splice(existingPos.rowIndex, 1);
    }
  }

  if (target.type === 'new-row') {
    const insertAt = Math.max(0, Math.min(next.rows.length, targetRowIndex));
    next.rows.splice(insertAt, 0, {
      id: `row-tmp-${Date.now()}`,
      items: [elementConfig]
    });
    return {
      ...next,
      rows: reindexRows(next.rows)
    };
  }

  const clampedRowIdx = Math.max(0, Math.min(next.rows.length - 1, targetRowIndex));
  const destRow = next.rows[clampedRowIdx];

  if (!destRow) {
    next.rows.push({
      id: `row-tmp-${Date.now()}`,
      items: [elementConfig]
    });
    return {
      ...next,
      rows: reindexRows(next.rows)
    };
  }

  if (destRow.items.length >= MAX_ITEMS_PER_ROW) {
    // Row is full: insert directly below it so the drop is never lost
    next.rows.splice(clampedRowIdx + 1, 0, {
      id: `row-tmp-${Date.now()}`,
      items: [elementConfig]
    });
    return {
      ...next,
      rows: reindexRows(next.rows)
    };
  }

  if (target.targetElementId) {
    const anchorIdx = destRow.items.findIndex(it => it.id === target.targetElementId);
    if (anchorIdx !== -1) {
      const insertAt = target.side === 'left' ? anchorIdx : anchorIdx + 1;
      destRow.items.splice(insertAt, 0, elementConfig);
      return {
        ...next,
        rows: reindexRows(next.rows)
      };
    }
  }

  if (target.side === 'left') {
    destRow.items.unshift(elementConfig);
  } else {
    destRow.items.push(elementConfig);
  }

  return {
    ...next,
    rows: reindexRows(next.rows)
  };
}

export function addElementToLayout(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId,
  target?: KanbanCardDropTarget
): KanbanCardLayoutConfig {
  return moveElementInLayout(
    layout,
    elementId,
    target || { type: 'new-row', rowIndex: layout.rows.length }
  );
}

export function removeElementFromLayout(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId
): KanbanCardLayoutConfig {
  const totalVisible = getVisibleElementIds(layout).size;
  if (totalVisible <= 1) return layout;

  const next = cloneKanbanCardLayout(layout);
  const pos = findElementPosition(next, elementId);
  if (!pos) return layout;

  next.rows[pos.rowIndex].items.splice(pos.itemIndex, 1);
  return {
    ...next,
    rows: reindexRows(next.rows)
  };
}

export function moveElementRowDirection(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId,
  direction: 'up' | 'down'
): KanbanCardLayoutConfig {
  const pos = findElementPosition(layout, elementId);
  if (!pos) return layout;

  const next = cloneKanbanCardLayout(layout);
  const currentRow = next.rows[pos.rowIndex];

  // If sharing a row with other items, extract first cleanly
  if (currentRow.items.length > 1) {
    const [extracted] = currentRow.items.splice(pos.itemIndex, 1);
    const insertAt = direction === 'up' ? pos.rowIndex : pos.rowIndex + 1;
    next.rows.splice(insertAt, 0, {
      id: `row-tmp-${Date.now()}`,
      items: [extracted]
    });
    return {
      ...next,
      rows: reindexRows(next.rows)
    };
  }

  const swapIdx = direction === 'up' ? pos.rowIndex - 1 : pos.rowIndex + 1;
  if (swapIdx < 0 || swapIdx >= next.rows.length) return layout;

  const temp = next.rows[pos.rowIndex];
  next.rows[pos.rowIndex] = next.rows[swapIdx];
  next.rows[swapIdx] = temp;

  return {
    ...next,
    rows: reindexRows(next.rows)
  };
}

export function setElementRowMode(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId,
  mode: 'full' | 'pair'
): KanbanCardLayoutConfig {
  const pos = findElementPosition(layout, elementId);
  if (!pos) return layout;

  const next = cloneKanbanCardLayout(layout);
  const currentRow = next.rows[pos.rowIndex];

  if (mode === 'full') {
    if (currentRow.items.length <= 1) return layout;
    const [extracted] = currentRow.items.splice(pos.itemIndex, 1);
    next.rows.splice(pos.rowIndex + 1, 0, {
      id: `row-tmp-${Date.now()}`,
      items: [extracted]
    });
    return {
      ...next,
      rows: reindexRows(next.rows)
    };
  }

  // mode === 'pair': attach to neighbor row if not already paired
  if (currentRow.items.length >= 2) return layout;
  const candidateIdx =
    pos.rowIndex > 0 && next.rows[pos.rowIndex - 1].items.length < MAX_ITEMS_PER_ROW
      ? pos.rowIndex - 1
      : pos.rowIndex + 1 < next.rows.length && next.rows[pos.rowIndex + 1].items.length < MAX_ITEMS_PER_ROW
        ? pos.rowIndex + 1
        : -1;

  if (candidateIdx === -1) return layout;
  const [extracted] = currentRow.items.splice(pos.itemIndex, 1);
  if (candidateIdx < pos.rowIndex) {
    next.rows[candidateIdx].items.push(extracted);
  } else {
    next.rows[candidateIdx].items.unshift(extracted);
  }

  return {
    ...next,
    rows: reindexRows(next.rows)
  };
}

const PAIR_WIDTH_COMPLEMENTS: Record<25 | 33 | 50 | 66 | 75, 25 | 33 | 50 | 66 | 75> = {
  25: 75,
  33: 66,
  50: 50,
  66: 33,
  75: 25
};

export function updateElementStyleInLayout(
  layout: KanbanCardLayoutConfig,
  elementId: KanbanCardElementId,
  patch: {
    size?: KanbanCardElementSize;
    bold?: boolean;
    align?: KanbanCardElementAlign;
    width?: KanbanCardElementWidth;
  }
): KanbanCardLayoutConfig {
  const next = cloneKanbanCardLayout(layout);
  const pos = findElementPosition(next, elementId);
  if (!pos) return layout;

  const row = next.rows[pos.rowIndex];
  const targetItem = row.items[pos.itemIndex];

  if (patch.size && VALID_SIZES.has(patch.size)) {
    targetItem.size = patch.size;
  }
  if (typeof patch.bold === 'boolean') {
    targetItem.bold = patch.bold;
  }
  if (patch.align && VALID_ALIGNS.has(patch.align)) {
    targetItem.align = patch.align;
  }
  if (patch.width !== undefined && VALID_WIDTHS.has(patch.width)) {
    targetItem.width = patch.width;
    // When row has 2 items and user picks an explicit percentage, balance sibling automatically to sum 100%
    if (typeof patch.width === 'number' && row.items.length === 2) {
      const siblingIdx = pos.itemIndex === 0 ? 1 : 0;
      row.items[siblingIdx].width = PAIR_WIDTH_COMPLEMENTS[patch.width];
    }
  }
  return next;
}

export function getKanbanElementFlexStyle(
  cfg: Pick<KanbanCardElementConfig, 'width'>,
  rowItemCount: number
): { flex: string } {
  if (rowItemCount <= 1) {
    return { flex: '1 1 100%' };
  }
  if (typeof cfg.width === 'number' && cfg.width > 0) {
    return { flex: `${cfg.width} 1 0%` };
  }
  return { flex: '0 1 auto' };
}

export function setLayoutDensity(
  layout: KanbanCardLayoutConfig,
  density: KanbanCardDensity
): KanbanCardLayoutConfig {
  if (!VALID_DENSITIES.has(density)) return layout;
  return {
    ...cloneKanbanCardLayout(layout),
    density
  };
}

export function formatElapsedCompact(isoDate?: string, nowMs: number = Date.now()): string {
  if (!isoDate) return '';
  const start = new Date(isoDate).getTime();
  if (!Number.isFinite(start)) return '';
  const diffMinutes = Math.max(0, Math.round((nowMs - start) / 60000));
  if (diffMinutes < 60) return `${diffMinutes}min`;
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function getExpectedDeadlineState(
  expectedAt?: string,
  nowMs: number = Date.now()
): { label: string; status: 'overdue' | 'today' | 'upcoming' } | null {
  if (!expectedAt) return null;
  const parsed = new Date(expectedAt);
  if (!Number.isFinite(parsed.getTime())) return null;

  const now = new Date(nowMs);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();

  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const shortDate = `${dd}/${mm}`;

  if (targetStart < todayStart) {
    return { label: `Atrasado (${shortDate})`, status: 'overdue' };
  }
  if (targetStart === todayStart) {
    return { label: `Hoje (${shortDate})`, status: 'today' };
  }
  return { label: shortDate, status: 'upcoming' };
}
