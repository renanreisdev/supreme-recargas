import type { ItemCategory, Service } from '@/types';

export interface NewOrderItemServiceInput {
  service_id: string;
  selected: boolean;
  unit_price: number;
  quantity: number;
  discount_amount: number;
  is_courtesy?: boolean;
  field_data?: Record<string, any>;
}

export interface NewOrderItemInput {
  id: string;
  category_id: string;
  model_id: string;
  variant_id?: string;
  internal_identifier: string;
  reported_issue: string;
  reception_notes: string;
  accessories?: string;
  checklist?: Array<{ item: string; checked: boolean }>;
  custom_field_values?: Record<string, any>;
  input_weight_grams?: number;
  services: NewOrderItemServiceInput[];
}

export function createDefaultNewOrderItem(
  defaultCat: Pick<ItemCategory, 'id' | 'checklist_items'>,
  allServices: Service[],
  id: string = '1'
): NewOrderItemInput {
  const compatibleServices = allServices.filter(
    s => !s.category_ids || s.category_ids.length === 0 || s.category_ids.includes(defaultCat.id)
  );
  const initialChecklist = (defaultCat.checklist_items || []).map(item => ({
    item,
    checked: false
  }));

  return {
    id,
    category_id: defaultCat.id,
    model_id: '',
    internal_identifier: '',
    reported_issue: '',
    reception_notes: '',
    accessories: '',
    checklist: initialChecklist,
    custom_field_values: {},
    input_weight_grams: undefined,
    services: compatibleServices.map((s, sIdx) => ({
      service_id: s.id,
      selected: sIdx === 0,
      unit_price: s.default_price || 0,
      quantity: 1,
      discount_amount: 0
    }))
  };
}

/**
 * Only initializes a blank first item when the user currently has zero items.
 * Used inside `setItems(prev => ...)` so background `supreme_store_updated` events
 * can never overwrite already-typed items via a stale closure.
 */
export function mergeInitialNewOrderItems(
  prevItems: NewOrderItemInput[],
  categories: ItemCategory[],
  allServices: Service[]
): NewOrderItemInput[] {
  if (prevItems.length > 0 || categories.length === 0) {
    return prevItems;
  }
  return [createDefaultNewOrderItem(categories[0], allServices, '1')];
}
