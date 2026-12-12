// ============================================================================
// SUPREME RECARGAS 2 - TYPES & DOMAIN INTERFACES
// Generic, Modular Multi-Tenant SaaS Architecture for Technical Services,
// Maintenance, Refills, Electronics and Workshops
// ============================================================================

import type { ScreenFilterDefaults } from '@/lib/screen-filters';
export type { ScreenFilterDefaults } from '@/lib/screen-filters';
import type { UserAccessibilityPreferences } from '@/lib/accessibility';
export type { UserAccessibilityPreferences } from '@/lib/accessibility';
import type { UserUiPreferences } from '@/lib/user-ui-preferences';
export type { UserUiPreferences } from '@/lib/user-ui-preferences';

export type UserRole = 'SUPER_ADMIN' | 'ADMINISTRADOR' | 'ATENDENTE' | 'TECNICO';

export type SubscriptionStatus = 'ACTIVE' | 'TRIAL' | 'PAUSED' | 'EXPIRED' | 'CANCELLED';

export type OrderStatus = 
  | 'ABERTA'
  | 'EM_ANDAMENTO'
  | 'AGUARDANDO_APROVACAO'
  | 'PRONTA'
  | 'ENTREGUE'
  | 'CANCELADA';

export type FinancialStatus = 
  | 'PENDENTE'
  | 'PAGO_PARCIAL'
  | 'PAGO'
  | 'ISENTO';

export type PaymentMethod = 
  | 'DINHEIRO' 
  | 'PIX' 
  | 'CARTAO_DEBITO' 
  | 'CARTAO_CREDITO' 
  | 'A_PRAZO' 
  | 'ISENTO';

export type PaymentStatus = FinancialStatus;

export type AttributeDataType = 
  | 'text' 
  | 'textarea' 
  | 'integer' 
  | 'decimal' 
  | 'boolean' 
  | 'select' 
  | 'multi_select' 
  | 'currency';

export type FieldDataType = 
  | 'decimal' 
  | 'text' 
  | 'textarea' 
  | 'checkbox' 
  | 'select';

export type StageType = 
  | 'RECEBIDO' 
  | 'EM_ANDAMENTO' 
  | 'AGUARDANDO_APROVACAO' 
  | 'CONCLUIDO' 
  | 'CANCELADO';

export type KanbanColumnColor = 
  | 'slate' 
  | 'amber' 
  | 'purple' 
  | 'blue' 
  | 'emerald' 
  | 'rose' 
  | 'teal' 
  | 'indigo';

export type BusinessTemplateKey = 
  | 'RECARGA_CARTUCHOS' 
  | 'ASSISTENCIA_INFORMATICA' 
  | 'ASSISTENCIA_CELULARES' 
  | 'VIDEOGAMES_ELETRONICOS'
  | 'FERRAMENTAS_MOTORES' 
  | 'OFICINA_GERAL';

export type ExternalPaymentMethodMode = 'NONE' | 'OPTIONAL' | 'REQUIRED';

// ============================================================================
// 1. SAAS, TENANCY & USERS
// ============================================================================

export interface Plan {
  id: string;
  name: string;
  code: string;
  description: string;
  max_users: number;
  monthly_price: number;
  extra_user_price: number;
  max_total_users?: number;
  max_administrators?: number;
  max_attendants?: number;
  max_technicians?: number;
  extra_attendant_price?: number;
  extra_technician_price?: number;
  extra_admin_price?: number;
  features?: string[];
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Company {
  id: string;
  corporate_name: string;
  trade_name: string;
  cnpj: string;
  phone: string;
  whatsapp?: string;
  email: string;
  address?: string;
  city?: string;
  state?: string;
  zip_code?: string;
  responsible_name?: string;
  logo_url?: string;
  business_segment?: BusinessSegment;
  active_template_keys?: BusinessTemplateKey[];
  is_active: boolean;
  terms_accepted_at?: string;
  terms_accepted_by?: string;
  terms_version?: string;
  presets_configured_at?: string;
  presets_dismissed_at?: string;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string;
  tenant_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  starts_at: string;
  expires_at?: string;
  custom_max_users?: number;
  extra_users?: number;
  custom_price?: number;
  billing_cycle?: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  notes?: string;
  plan?: Plan;
}

export interface PlatformSaasSettings {
  id?: string;
  platform_name: string;
  support_whatsapp: string;
  support_email: string;
  pix_key: string;
  pix_beneficiary: string;
  pix_city: string;
  default_trial_days: number;
  annual_discount_percent: number;
  global_announcement: string;
  global_announcement_type: 'info' | 'warning' | 'emerald';
  updated_at?: string;
}

export interface PermissionGroup {
  id: string;
  tenant_id?: string;
  name: string;
  description?: string;
  is_system_default?: boolean;
  default_role: UserRole;
  default_max_discount_percent?: number; // Limite de desconto padrão do grupo (ex: 10%, 20%, 100%)
  default_inactivity_timeout_minutes?: number; // Timeout de inatividade padrão do grupo em minutos (0 = desativado)
  permissions: Record<string, boolean>;
  created_at?: string;
  updated_at?: string;
}

export interface Profile {
  id: string;
  tenant_id: string;
  full_name: string;
  email: string;
  password?: string;
  phone?: string;
  role: UserRole;
  group_id?: string;
  group_name?: string;
  avatar_url?: string;
  is_active: boolean;
  custom_permissions?: Record<string, boolean>;
  max_discount_percent?: number; // Limite de desconto personalizado do usuário (ex: 15%, 50%, 100%)
  
  // Single active session tracking per device
  active_session_token?: string;
  active_session_device?: string;
  active_session_ip?: string;
  active_session_at?: string;

  // Auto-logout inactivity timeout in minutes (e.g. 5, 10, 15, 30, 60, 120, 0 = disabled)
  inactivity_timeout_minutes?: number;

  // Security: mandatory password change on first login or after admin reset
  must_change_password?: boolean;

  // Personalização dos filtros padrão de tela (Visão Geral, Entradas, Relatórios)
  screen_filter_preferences?: ScreenFilterDefaults | null;

  // Preferências individuais de acessibilidade (zoom / tamanho de fonte e alto destaque)
  accessibility_preferences?: UserAccessibilityPreferences | null;

  // Preferências individuais de interface (menu lateral, atalhos e colunas de tabelas)
  ui_preferences?: UserUiPreferences | null;

  created_at: string;
  company?: Company;
}

export interface Customer {
  id: string;
  tenant_id: string;
  internal_code: number;
  name: string;
  document?: string;
  phone: string;
  phone_is_whatsapp?: boolean;
  secondary_phone?: string;
  secondary_phone_is_whatsapp?: boolean;
  whatsapp?: string;
  whatsapp_opt_in?: boolean;
  email?: string;
  company_name?: string;
  address?: string;
  notes?: string;
  is_anonymized?: boolean;
  anonymized_at?: string;
  created_at: string;
  updated_at?: string;
}

// ============================================================================
// 2. CATALOG: CATEGORIES, BRANDS, MODELS, VARIANTS & ATTRIBUTES
// ============================================================================

export interface CategoryCustomField {
  id: string;
  name: string; // e.g. "Cor / Tinta", "Voltagem", "Potência", "Armazenamento", "Memória RAM"
  type: 'select' | 'text' | 'number' | 'checkbox';
  unit?: string; // Unidade de medida para tipo number (ex: W, V, g, ml, GB, TB, HP, mm, kg)
  options?: string[]; // e.g. ["Preto", "Tricolor", "Ciano", "Magenta", "Amarelo"] or ["Bivolt", "110V", "220V", "Bateria"]
  include_in_description: boolean; // se essa opção deve compor a descrição do produto
  is_required?: boolean;
}

export type CategoryFieldVisibility = 'BOTH' | 'WORKBENCH_ONLY';

export interface TechnicalVerdictOption {
  label: string;
  waive_charge?: boolean; // true = zera o valor dos serviços do item (R$ 0,00) ao selecionar este parecer
}

export type TechnicalVerdictEntry = string | TechnicalVerdictOption;

export interface ItemCategory {
  id: string;
  tenant_id?: string;
  name: string;
  slug: string;
  description?: string;
  icon?: string;
  identifier_label?: string; // e.g. "Final de Série", "IMEI / Serial", "Nº de Série", "Placa / Chassi", "Patrimônio"
  inspection_type?: 'SCALE' | 'CHECKLIST' | 'STANDARD' | string;
  inspection_type_label?: string; // Rótulo customizado do tipo de inspeção
  checklist_items?: string[]; // Custom checklist items per category
  checklist_visibility?: CategoryFieldVisibility;
  input_weight_visibility?: CategoryFieldVisibility;
  custom_fields?: CategoryCustomField[]; // Opcionais & Especificações Técnicas editáveis pelo usuário
  technical_verdicts?: TechnicalVerdictEntry[]; // Pareceres Técnicos / Resultados customizados por categoria
  is_system?: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Brand {
  id: string;
  tenant_id?: string;
  name: string;
  slug: string;
  is_system?: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ItemAttributeDefinition {
  id: string;
  tenant_id?: string;
  category_id: string;
  name: string;
  key: string;
  data_type: AttributeDataType;
  unit?: string; // e.g., "g", "ml", "GB", "V", "W"
  options?: string[];
  is_required: boolean;
  is_filterable?: boolean;
  sort_order: number;
  is_active: boolean;
}

export interface ItemModel {
  id: string;
  tenant_id: string;
  category_id: string;
  brand_id?: string;
  brand_name?: string;
  name: string;
  internal_code?: string;
  barcode?: string;
  description?: string;
  technical_notes?: string;
  
  // Specific technical attributes & optionals
  color?: string; // e.g. "Preto", "Tricolor", "Ciano", "Magenta", "Amarelo", "Cinza Espacial"
  is_xl?: boolean; // XL / Alta Capacidade
  capacity_ml?: number; // ml ou páginas
  empty_weight_grams?: number; // Peso vazio / Tara padrão (g)
  full_weight_grams?: number; // Peso cheio de referência (g)
  voltage?: string; // "110V", "220V", "Bivolt", "Bateria"
  power_specs?: string; // Ex: "750W", "12V 2Ah", "3.5 HP"
  hardware_specs?: string; // Ex: "Core i7, 16GB, SSD 512GB"
  recommended_accessories?: string; // Ex: "Carregador 65W original"
  service_prices?: Record<string, number>; // Preços específicos por serviço: { [serviceId]: customPrice }
  custom_checklist?: string[];

  attributes?: Record<string, any>;
  custom_attributes?: Record<string, any>; // Dynamic values for category custom_fields
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  
  // Relations
  category?: ItemCategory;
  brand?: Brand;
  variants?: ItemVariant[];
}

export interface ItemVariant {
  id: string;
  tenant_id: string;
  model_id: string;
  name: string; // e.g. "Preto Normal", "Preto XL", "Tricolor", "128GB Azul"
  sku?: string;
  attributes?: Record<string, any>;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CustomerAsset {
  id: string;
  tenant_id: string;
  customer_id: string;
  model_id: string;
  variant_id?: string;
  serial_number: string;
  nickname?: string;
  attributes?: Record<string, any>;
  notes?: string;
  created_at: string;
  updated_at: string;
  
  // Relations
  model?: ItemModel;
  variant?: ItemVariant;
  customer?: Customer;
}

// ============================================================================
// 3. SERVICES, PRICING, FIELD DEFINITIONS & RESULTS
// ============================================================================

export interface Service {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  description?: string;
  default_price: number;
  allow_courtesy?: boolean;
  allow_custom_price?: boolean;
  estimated_time_minutes?: number;
  is_active: boolean;
  category_ids?: string[]; // Compatible category IDs
  created_at?: string;
  updated_at?: string;
}

export interface ServiceCategory {
  id: string;
  tenant_id: string;
  service_id: string;
  category_id: string;
}

export interface ServicePriceRule {
  id: string;
  tenant_id: string;
  service_id: string;
  category_id?: string;
  model_id?: string;
  variant_id?: string;
  price: number;
  promotional_price?: number;
  promo_start_date?: string;
  promo_end_date?: string;
}

export interface ServiceFieldDefinition {
  id: string;
  tenant_id?: string;
  service_id?: string;
  category_id?: string;
  label: string;
  field_key: string;
  field_type: FieldDataType;
  unit?: string;
  options?: string[];
  is_required: boolean;
  sort_order: number;
}

export interface ServiceResultDefinition {
  id: string;
  tenant_id?: string;
  category_id?: string;
  service_id?: string;
  code: string; // e.g., 'OK', 'CID', 'QUEIMADO', 'DEFEITO_PLACA', 'SEM_REPARO'
  label: string;
  description?: string;
  color?: string; // hex or badge color key
  is_approval: boolean;
  is_active: boolean;
}

// ============================================================================
// 4. WORKFLOW ENGINE & CHECKLISTS
// ============================================================================

export interface WorkflowTemplate {
  id: string;
  tenant_id?: string;
  category_id?: string;
  name: string;
  description?: string;
  is_default: boolean;
  states: WorkflowState[];
  created_at?: string;
  updated_at?: string;
}

export interface WorkflowState {
  id: string;
  tenant_id?: string;
  workflow_id: string;
  code: string;
  name: string;
  color: KanbanColumnColor;
  stage_type: StageType;
  sort_order: number;
  is_initial: boolean;
  is_final: boolean;
  description?: string;
}

export interface WorkflowTransition {
  id: string;
  tenant_id?: string;
  workflow_id: string;
  from_state_id: string;
  to_state_id: string;
  allowed_roles?: UserRole[];
}

export interface ChecklistTemplateItem {
  id: string;
  item_name: string;
  is_required?: boolean;
  sort_order: number;
}

export interface ChecklistTemplate {
  id: string;
  tenant_id?: string;
  category_id?: string;
  name: string;
  description?: string;
  items: ChecklistTemplateItem[];
  created_at?: string;
  updated_at?: string;
}

export interface ChecklistExecutionItem {
  item: string;
  checked: boolean;
  notes?: string;
}

// ============================================================================
// 5. SERVICE ORDERS, ITEMS, SERVICES & DELIVERIES
// ============================================================================

export interface ServiceOrderItemService {
  id: string;
  tenant_id: string;
  service_order_item_id: string;
  service_id: string;
  service_name?: string;
  technician_id?: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  surcharge_amount: number;
  total_amount: number;
  is_courtesy?: boolean;
  status: 'PENDENTE' | 'EM_EXECUCAO' | 'CONCLUIDO' | 'CANCELADO';
  field_data?: Record<string, any>; // Dynamic technical fields (e.g. input_weight, output_weight)
  started_at?: string;
  completed_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ItemQualityPhoto {
  id: string;
  data_url: string;
  caption?: string;
  uploaded_by: string;
  uploaded_at: string;
}

export type QualityReviewDecision = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ItemQualityReview {
  photos: ItemQualityPhoto[];
  request_approval: boolean;
  technician_note?: string;
  decision: QualityReviewDecision;
  customer_feedback?: string;
  decided_at?: string;
  updated_at: string;
}

export interface ItemModelChangeRecord {
  id: string;
  changed_at: string;
  changed_by: string;
  from_model_id: string;
  from_model_name: string;
  to_model_id: string;
  to_model_name: string;
  reason?: string;
  recalculated_prices: boolean;
  old_item_total: number;
  new_item_total: number;
  old_order_total: number;
  new_order_total: number;
}

export interface ServiceOrderItem {
  id: string;
  tenant_id: string;
  service_order_id: string;
  customer_asset_id?: string;
  category_id?: string;
  model_id: string;
  variant_id?: string;
  item_index: number;
  internal_identifier: string; // Serial / IMEI / Final de série
  reported_issue?: string;
  reception_notes?: string;
  technical_notes?: string;
  accessories?: string;
  checklist?: ChecklistExecutionItem[];
  custom_field_values?: Record<string, any>;
  quality_review?: ItemQualityReview;
  
  current_state_id: string;
  status: string; // Code matching workflow state (e.g., 'RECEBIDO', 'EM_ANDAMENTO', 'FINALIZADO')
  result_id?: string;
  result_code?: string;
  result_description?: string;
  assigned_technician_id?: string;
  assigned_technician_name?: string;
  
  // Financial sub-totals for this item
  subtotal_amount: number;
  discount_amount: number;
  total_amount: number;

  received_at: string;
  completed_at?: string;
  created_at: string;
  updated_at: string;

  // Relations
  model?: ItemModel;
  variant?: ItemVariant;
  technician?: Profile;
  services?: ServiceOrderItemService[];
  order_number?: string;
  order_notes?: string;
  order_expected_at?: string;
  order_opened_at?: string;
  customer_name?: string;
  customer?: Customer;
}

export interface PaymentSplit {
  id?: string;
  payment_method: PaymentMethod;
  amount: number;
  notes?: string;
  paid_at?: string;
  received_by?: string;
}

export interface Payment {
  id: string;
  tenant_id: string;
  service_order_id: string;
  amount: number;
  payment_method: PaymentMethod;
  received_by: string; // Profile ID
  received_by_name?: string;
  paid_at: string;
  notes?: string;
  created_at: string;
}

export interface Delivery {
  id?: string;
  tenant_id?: string;
  service_order_id?: string;
  delivered_at: string;
  delivered_by: string;
  delivered_by_name?: string;
  receiver_name: string;
  receiver_document?: string;
  receiver_relation?: string; // 'Proprio Cliente', 'Funcionario', 'Familiar', 'Outro'
  nfce_number?: string;
  notes?: string;
}

export interface ServiceOrder {
  id: string;
  tenant_id: string;
  order_number: string; // e.g., '2026-000001'
  order_sequence: number;
  order_year: number;
  customer_id: string;
  opened_by: string; // Profile ID
  opened_by_name?: string;
  assigned_technician_id?: string;
  assigned_technician_name?: string;
  opened_at: string;
  expected_at?: string;
  closed_at?: string;
  delivered_at?: string;
  
  status: OrderStatus;
  financial_status: FinancialStatus;
  
  subtotal_amount: number;
  discount_amount: number;
  surcharge_amount: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  change_amount?: number;

  tracking_token: string;
  notes?: string;
  internal_notes?: string;
  pickup_reminders?: PickupReminderEntry[];

  // Relations & Sub-objects
  items?: ServiceOrderItem[];
  payments?: Payment[];
  delivery_info?: Delivery;
  customer?: Customer;
  attendant?: Profile;
  technician?: Profile;
  created_at: string;
  updated_at?: string;
}

export interface OrderStatusHistory {
  id: string;
  tenant_id: string;
  service_order_id: string;
  service_order_item_id?: string;
  from_status?: string;
  to_status: string;
  performed_by: string;
  notes?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  tenant_id?: string;
  user_id?: string;
  user_name?: string;
  action: string;
  resource: string;
  resource_id?: string;
  details: string;
  old_values?: any;
  new_values?: any;
  ip_address?: string;
  created_at: string;
}

// ============================================================================
// 6. SETTINGS & BUSINESS TEMPLATES
// ============================================================================

export interface BusinessTemplate {
  key: BusinessTemplateKey;
  name: string;
  description: string;
  icon: string;
  categories: ItemCategory[];
  brands: Brand[];
  models: Partial<ItemModel>[];
  services: Partial<Service>[];
  attributes: Partial<ItemAttributeDefinition>[];
  fieldDefinitions: Partial<ServiceFieldDefinition>[];
  results: Partial<ServiceResultDefinition>[];
  workflow: Partial<WorkflowTemplate>;
  checklist?: Partial<ChecklistTemplate>;
}

export type ReceiptSectionId =
  | 'company_header'
  | 'copy_badge'
  | 'order_meta'
  | 'customer'
  | 'items'
  | 'notes'
  | 'financial'
  | 'qr_code'
  | 'footer_terms'
  | 'signatures';

export type ReceiptSectionAlign = 'left' | 'center' | 'right';

export type ReceiptFontFamily =
  | 'courier'
  | 'consolas'
  | 'monospace'
  | 'sans'
  | 'condensed';

export type ReceiptElementId =
  | 'copy_badge'
  | 'doc_type_title'
  | 'company_name'
  | 'header_slogan'
  | 'company_cnpj'
  | 'company_contact'
  | 'company_address'
  | 'order_number'
  | 'order_date'
  | 'attendant'
  | 'technician'
  | 'customer_name'
  | 'customer_phone'
  | 'customer_document'
  | 'receiver_info'
  | 'items_list'
  | 'order_notes'
  | 'subtotal'
  | 'discount'
  | 'surcharge'
  | 'total_amount'
  | 'payment_details'
  | 'qr_code'
  | 'footer_terms'
  | 'customer_signature'
  | 'attendant_signature';

export interface ReceiptLayoutElement {
  id: ReceiptElementId;
  enabled: boolean;
  font_size_px?: number; // undefined = herda font_size_px global; explícito 7..26 px
  bold?: boolean;
  uppercase?: boolean;
  align?: ReceiptSectionAlign;
  width_pct?: number; // % opcional quando múltiplos elementos dividem a mesma linha (15..85)
}

export interface ReceiptLayoutRow {
  id: string;
  elements: ReceiptLayoutElement[]; // 1..3 elementos lado a lado
  divider_bottom?: boolean;
}

export interface ReceiptStyleConfig {
  font_family: ReceiptFontFamily;
  font_size_px: number; // 8 a 18 (base font size em px)
  line_height: number; // 1.0 a 1.8
  margin_top_mm: number; // 0 a 30 mm
  margin_bottom_mm: number; // 0 a 30 mm
  margin_left_mm: number; // 0 a 20 mm
  margin_right_mm: number; // 0 a 20 mm
}

export interface ReceiptCopyConfig {
  custom_title?: string; // Rótulo opcional do topo da via
  section_order?: ReceiptSectionId[]; // Ordem vertical personalizada dos blocos (legado/fallback)
  section_align?: Partial<Record<ReceiptSectionId, ReceiptSectionAlign>>; // Alinhamento horizontal por bloco (legado/fallback)
  layout_rows?: ReceiptLayoutRow[]; // Grade livre vertical & horizontal por elemento individual
  show_header_slogan: boolean; // Exibir Slogan / Mensagem de Cabeçalho
  show_company_cnpj: boolean; // Exibir CNPJ no cabeçalho
  show_company_contact: boolean; // Exibir Telefone & WhatsApp no cabeçalho
  show_company_address: boolean; // Exibir Endereço Completo no cabeçalho
  show_attendant: boolean; // Exibir Atendente / Operador
  show_technician: boolean; // Exibir Técnico Responsável
  show_customer_phone: boolean; // Exibir Telefone do Cliente
  show_customer_document: boolean; // Exibir CPF/CNPJ do Cliente
  show_items: boolean; // Exibir Lista de Itens / Equipamentos
  show_item_serial: boolean; // Exibir Nº de Série / Identificador do item
  show_item_services: boolean; // Exibir Serviços vinculados a cada item
  show_reported_issue: boolean; // Exibir Defeito / Reclamação relatada
  show_checklist: boolean; // Exibir Checklist de conferência do item
  show_accessories: boolean; // Exibir Acessórios informados na entrada
  show_notes: boolean; // Exibir Observações Gerais da OS / Entrega
  show_prices: boolean; // Exibir Preços dos serviços/itens e Resumo Financeiro (Subtotal, Desconto, Total)
  show_payment_details: boolean; // Exibir Detalhes de Pagamento (Sinal, Saldo a Pagar, Recebedor)
  show_qr_code: boolean; // Exibir QR Code e Token de Rastreio Online
  show_footer_terms: boolean; // Exibir Termos de Garantia / Rodapé Legal
  show_customer_signature: boolean; // Exibir Linha para Assinatura do Cliente / Recebedor
  show_attendant_signature: boolean; // Exibir Linha para Assinatura do Atendente / Oficina
}

export interface CompanySettings {
  id: string;
  tenant_id: string;
  active_templates?: BusinessTemplateKey[];
  require_customer_document: boolean;
  require_item_serial: boolean;
  require_cartridge_serial?: boolean;
  require_technician_on_entry?: boolean; // Se o técnico responsável é obrigatório na criação da comanda
  custom_checklist_items?: string[];
  allow_partial_delivery?: boolean;
  default_refill_price?: number;
  default_refill_xl_price?: number;
  default_verification_price?: number;
  default_test_price?: number;
  input_weight_responsibility?: 'ATENDENTE' | 'TECNICO' | 'AMBOS';
  waive_verification_if_refilled?: boolean;

  // SKU / Código Interno Configuration:
  sku_mode?: 'MANUAL' | 'AUTO_INCREMENT';
  sku_prefix?: string; // Prefixo, ex: "MOD-", "SKU-", "PROD-" ou ""
  sku_start_number?: number; // Padrão inicial, ex: 1, 100, 1000
  sku_current_number?: number; // Número atual de sequência
  sku_digits?: number; // Dígitos preenchidos com zero à esquerda, ex: 4 (0001)

  // Item Description Display Mode across views:
  item_description_display_mode?: 'BASIC' | 'FULL'; // 'BASIC' = nome do modelo; 'FULL' = descrição completa com opcionais

  // Grupos de Usuários autorizados a aparecer como Técnicos Responsáveis
  technician_group_ids?: string[]; // IDs dos PermissionGroups elegíveis como técnicos

  // Política Geral de Desconexão por Inatividade (minutos, 0 = desativado)
  default_inactivity_timeout_minutes?: number;

  // ==========================================================================
  // CONFIGURAÇÕES AVANÇADAS DE IMPRESSÃO & COMANDAS TÉRMICAS
  // ==========================================================================
  printer_paper_width?: '58mm' | '80mm';
  thermal_paper_width_mm: number;
  printer_font_size?: 'compact' | 'normal' | 'large'; // 'compact' (9px), 'normal' (11px), 'large' (13px)
  printer_density?: 'compact' | 'normal'; // Espaçamento entre seções do cupom

  // Quantidade de vias (cópias) na entrada e na saída:
  print_entry_copies?: 1 | 2; // 1 via (Única) ou 2 vias (1ª Via Loja/Bancada + 2ª Via Cliente)
  print_delivery_copies?: 0 | 1 | 2; // 0 = Não imprime, 1 = 1 via (Recibo Cliente), 2 = 2 vias (Loja + Cliente)

  // Automações de Disparo de Impressão:
  auto_print_on_entry?: boolean; // Disparar impressão automaticamente ao abrir OS
  auto_print_on_delivery?: boolean; // Disparar impressão automaticamente na entrega/baixa

  // Impressão Direta & Impressora Padrão (via AgilOS-Hub v1.2+):
  print_dispatch_mode?: PrintDispatchMode;
  direct_print_on_button_click?: boolean;
  allow_per_terminal_printer?: boolean;
  default_printer_mode?: DirectPrinterMode;
  default_printer_name?: string;
  default_printer_host?: string;
  default_printer_port?: number;
  printer_auto_cut?: boolean;

  // Elementos e Seções Visíveis no Cupom:
  show_prices_on_receipt: boolean; // Exibir valores dos serviços e total
  show_qr_code_on_receipt?: boolean; // Exibir QR Code de rastreio online
  show_checklist_on_receipt?: boolean; // Exibir itens do checklist de conferência
  show_accessories_on_receipt?: boolean; // Exibir acessórios informados
  show_reported_issue_on_receipt?: boolean; // Exibir defeito/reclamação relatada
  show_technician_on_receipt?: boolean; // Exibir técnico responsável
  show_customer_signature_line?: boolean; // Exibir linha para assinatura do cliente
  show_attendant_signature_line?: boolean; // Exibir linha para assinatura do atendente/oficina
  show_company_cnpj?: boolean; // Exibir CNPJ no cabeçalho
  show_company_contact?: boolean; // Exibir telefone/whatsapp no cabeçalho
  show_company_address?: boolean; // Exibir endereço no cabeçalho

  // Textos Personalizados de Cabeçalho e Rodapé:
  receipt_header?: string; // Slogan ou mensagem institucional no topo
  receipt_header_note?: string;
  receipt_footer?: string; // Termos de garantia, prazos e condições legais (entrada)
  receipt_footer_note?: string;
  receipt_delivery_footer?: string; // Termos de quitação e retirada do equipamento (baixa)

  // Configuração Individual e Completa por Via (1ª Via e 2ª Via):
  receipt_copy_1_config?: ReceiptCopyConfig;
  receipt_copy_2_config?: ReceiptCopyConfig;
  receipt_style_config?: ReceiptStyleConfig;

  // Configuração Universal de Caixa (Compartilhado vs Por Operador e Política de Abertura):
  cash_register_mode?: 'SHARED' | 'PER_OPERATOR';
  cash_register_policy?: 'AUTO_OPEN' | 'REQUIRE_OPEN' | 'OPTIONAL' | 'DISABLED';
  default_cash_register_float?: number;
  external_payment_mode?: boolean;
  require_nfce_on_external_delivery?: boolean;
  external_payment_method_mode?: ExternalPaymentMethodMode;

  // Modo de exibição/histórico ao trocar serviço de um item na Bancada / OS:
  service_change_mode?: ServiceChangeDisplayMode;

  // Modo de Sincronização & Resiliência Offline (Nível 1 vs Nível 2 Hub Local LAN):
  sync_operation_mode?: SyncOperationMode;
  lan_hub_url?: string;
  lan_hub_token?: string;
  lan_hub_port?: number;
  lan_hub_auto_fallback?: boolean;

  // Filtros padrão da empresa ao abrir as telas (Visão Geral, Entradas, Relatórios):
  default_screen_filters?: ScreenFilterDefaults | null;

  // Mensagens padrão personalizáveis para envio via WhatsApp Web/Manual (wa.me):
  whatsapp_message_templates?: WhatsAppMessageTemplates | null;

  // Configuração da régua de avisos para OS não retiradas:
  pickup_reminder_config?: PickupReminderConfig | null;
}

export type PickupReminderDispatchMode = 'MANUAL_WHATSAPP_WEB' | 'AUTO_WHATSAPP_API';

export interface PickupReminderConfig {
  enabled: boolean;
  first_alert_days: number;
  recurrence_days: number;
  max_reminders: number;
  critical_days: number;
  dispatch_mode: PickupReminderDispatchMode;
}

export type PickupReminderChannel = 'WHATSAPP_WEB' | 'WHATSAPP_API' | 'NOTE';

export interface PickupReminderEntry {
  id: string;
  sent_at: string;
  channel: PickupReminderChannel;
  reminder_number?: number;
  sent_by: string;
  status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'NOTE';
  message_preview?: string;
  note?: string;
  meta_message_id?: string | null;
  snooze_until?: string | null;
}

export type WhatsAppMessageTemplateKey =
  | 'order_opened'
  | 'order_in_progress'
  | 'quality_review'
  | 'order_ready'
  | 'order_delivered'
  | 'pickup_reminder';

export interface WhatsAppMessageTemplates {
  order_opened?: string;
  order_in_progress?: string;
  quality_review?: string;
  order_ready?: string;
  order_delivered?: string;
  pickup_reminder?: string;
}

export type ServiceChangeDisplayMode = 'REPLACE' | 'KEEP_CANCELLED';

export type PrintDispatchMode = 'BROWSER' | 'HUB_DIRECT';
export type DirectPrinterMode = 'ESC_POS_NETWORK' | 'ESC_POS_WINDOWS' | 'WINDOWS_GDI';

export type WhatsAppEventType =
  | 'ORDER_OPENED'
  | 'ORDER_READY'
  | 'QUALITY_REVIEW'
  | 'ORDER_DELIVERED'
  | 'PICKUP_REMINDER'
  | 'TEST';

export type WhatsAppMessageStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';

export interface WhatsAppOfficialConfigView {
  tenant_id: string;
  enabled: boolean;
  phone_number_id: string;
  waba_id: string;
  has_access_token: boolean;
  access_token_masked: string;
  has_app_secret?: boolean;
  app_secret_masked?: string;
  webhook_verify_token: string;
  webhook_url: string;
  api_version: string;
  trigger_on_open: boolean;
  trigger_on_ready: boolean;
  trigger_on_quality_review: boolean;
  trigger_on_delivered: boolean;
  trigger_on_pickup_reminder?: boolean;
  template_order_opened: string;
  template_order_ready: string;
  template_quality_review: string;
  template_order_delivered: string;
  template_pickup_reminder?: string;
  template_language: string;
  verified_phone_display?: string;
  verified_business_name?: string;
  last_tested_at?: string;
  updated_at?: string;
}

export interface WhatsAppMessageLog {
  id: string;
  tenant_id: string;
  service_order_id?: string | null;
  order_number?: string | null;
  customer_name?: string | null;
  recipient_phone: string;
  event_type: WhatsAppEventType | string;
  template_name: string;
  status: WhatsAppMessageStatus | string;
  meta_message_id?: string | null;
  error_message?: string | null;
  triggered_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface HubPrinterInfo {
  name: string;
  isDefault?: boolean;
  isNetwork?: boolean;
  isShared?: boolean;
  serverName?: string;
}

export interface TerminalPrinterConfig {
  enabled: boolean;
  mode: DirectPrinterMode;
  printerName?: string;
  networkHost?: string;
  networkPort?: number;
  paperWidthMm?: 58 | 80;
  autoCut?: boolean;
}

export type SyncOperationMode = 'CLOUD_ONLY' | 'HYBRID_LAN_HUB';

export interface TerminalSyncConfig {
  terminalId: string;
  terminalLabel: string;
  localHubUrlOverride?: string;
}

export interface LanHubHealthStatus {
  ok: boolean;
  app?: string;
  version?: string;
  engine?: string;
  paired?: boolean;
  printingSupported?: boolean;
  serviceMode?: boolean;
  tenantId?: string;
  companyName?: string;
  port?: number;
  httpsPort?: number;
  httpsEnabled?: boolean;
  lanIps?: string[];
  connectedClients?: Array<{ terminalId: string; terminalLabel: string; connectedAt: string }>;
  revision?: number;
  mutationsCount?: number;
  lastOrderSequence?: number;
  tokenValid?: boolean;
  uptimeSeconds?: number;
  latencyMs?: number;
  needsCertTrust?: boolean;
  mixedContentBlocked?: boolean;
  error?: string;
}

// ============================================================================
// 7. BACKWARD-COMPATIBILITY ALIASES (Clean Transition Layer)
// ============================================================================

export type CartridgeEntry = ServiceOrder;
export type Cartridge = ServiceOrderItem;
export type CartridgeModel = ItemModel;
export type CartridgeBrand = Brand;
export type CartridgeStatus = string;
export type ResultClassification = string;
export type RequestedService = string;
export type BusinessSegment = BusinessTemplateKey;
export type ServicePrice = Service;

export interface SegmentCustomization {
  segment: BusinessTemplateKey;
  segmentName: string;
  itemLabelSingular: string;
  itemLabelPlural: string;
  identifierLabel: string;
  serviceLabel: string;
  hasWeightInspection: boolean;
  hasChecklist: boolean;
  defaultChecklistItems: string[];
  defaultCategories: string[];
  iconName?: string;
}

export interface KanbanColumnConfig {
  id: string;
  title: string;
  color: KanbanColumnColor;
  statuses: string[];
  description?: string;
}

// ============================================================================
// 8. CASH REGISTER & CASH FLOW (Frente de Caixa / PDV)
// ============================================================================

export interface CashRegisterMovement {
  id: string;
  tenant_id: string;
  register_id: string;
  type: 'ABERTURA' | 'SANGRIA' | 'SUPRIMENTO' | 'VENDA_ORDEM' | 'VENDA_AVULSA';
  amount: number;
  payment_method?: PaymentMethod;
  order_id?: string;
  order_number?: string;
  description: string;
  performed_by: string;
  performed_by_name: string;
  created_at: string;
}

export interface CashRegisterSession {
  id: string;
  tenant_id: string;
  opened_by: string;
  opened_by_name: string;
  opened_at: string;
  closed_by?: string;
  closed_by_name?: string;
  closed_at?: string;
  initial_amount: number; // Saldo de abertura / troco inicial
  status: 'ABERTO' | 'FECHADO';
  notes?: string;
  closing_counted_cash?: number; // Contagem física cega do operador
  closing_calculated_cash?: number; // Calculado pelo sistema
  closing_difference?: number; // Diferença apurada
  movements: CashRegisterMovement[];
}

// ============================================================================
// 9. CATALOG PRESETS SELECTION WIZARD
// ============================================================================

export interface PresetImportCategoryInput {
  name: string;
  slug?: string;
  description?: string;
  icon?: string;
  identifier_label?: string;
  inspection_type?: 'SCALE' | 'CHECKLIST' | 'STANDARD' | string;
  checklist_items?: string[];
  technical_verdicts?: TechnicalVerdictEntry[];
  custom_fields?: CategoryCustomField[];
}

export interface PresetImportBrandInput {
  name: string;
  slug?: string;
}

export interface PresetImportServiceInput {
  name: string;
  code: string;
  description?: string;
  default_price: number;
  allow_courtesy?: boolean;
  allow_custom_price?: boolean;
  estimated_time_minutes?: number;
  category_slugs?: string[];
}

export interface PresetImportModelInput {
  name: string;
  internal_code?: string;
  brand_name?: string;
  category_slug?: string;
  description?: string;
  attributes?: Record<string, any>;
  custom_attributes?: Record<string, any>;
  empty_weight_grams?: number;
  full_weight_grams?: number;
}

export interface PresetImportWorkflowStateInput {
  code: string;
  name: string;
  color: KanbanColumnColor;
  stage_type: StageType;
  sort_order: number;
  is_initial: boolean;
  is_final: boolean;
}

export interface PresetImportSelection {
  segments?: BusinessTemplateKey[];
  categories: PresetImportCategoryInput[];
  brands: PresetImportBrandInput[];
  services: PresetImportServiceInput[];
  models: PresetImportModelInput[];
  workflowStates: PresetImportWorkflowStateInput[];
  replaceWorkflowStates?: boolean;
}

export interface PresetImportResult {
  addedCategories: number;
  skippedCategories: number;
  addedBrands: number;
  skippedBrands: number;
  addedServices: number;
  skippedServices: number;
  addedModels: number;
  skippedModels: number;
  addedWorkflowStates: number;
  skippedWorkflowStates: number;
}

// ============================================================================
// 10. SYSTEM ANNOUNCEMENTS & INTERACTIVE TUTORIALS
// ============================================================================

export type AnnouncementCategory = 'NOVIDADE' | 'MELHORIA' | 'IMPORTANTE';
export type AnnouncementDisplayMode = 'BADGE_ONLY' | 'POPUP_ONCE';

export interface SystemAnnouncement {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
  category: AnnouncementCategory;
  display_mode: AnnouncementDisplayMode;
  target_roles: UserRole[];
  required_permissions: string[];
  image_url?: string | null;
  tutorial_id?: string | null;
  action_url?: string | null;
  action_label?: string | null;
  version_tag?: string | null;
  is_published: boolean;
  published_at?: string | null;
  expires_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string | null;
}

// ============================================================================
// 11. PRICE TABLE & SCHEDULED PRICE ADJUSTMENTS
// ============================================================================

export type PriceAdjustmentChangeKind = 'SERVICE_DEFAULT' | 'MODEL_SERVICE_OVERRIDE';

export interface PriceAdjustmentChangeItem {
  kind: PriceAdjustmentChangeKind;
  service_id: string;
  service_name: string;
  model_id?: string | null;
  model_name?: string | null;
  old_price: number | null;
  new_price: number | null;
}

export type ScheduledPriceAdjustmentStatus =
  | 'PENDING'
  | 'APPLIED'
  | 'CANCELLED'
  | 'REVERTED'
  | 'FAILED';

export interface ScheduledPriceAdjustment {
  id: string;
  tenant_id: string;
  title: string;
  notes?: string | null;
  status: ScheduledPriceAdjustmentStatus;
  scheduled_for: string;
  changes: PriceAdjustmentChangeItem[];
  items_count: number;
  created_by?: string | null;
  created_by_name?: string | null;
  applied_at?: string | null;
  applied_by_name?: string | null;
  reverted_at?: string | null;
  reverted_by_name?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at?: string;
}

export type BulkPriceAdjustmentMode = 'PERCENT' | 'FIXED_DELTA' | 'SET_EXACT';

export type PriceRoundingMode = 'NONE' | 'NEAREST_050' | 'NEAREST_100' | 'NEAREST_500' | 'CEIL_100';

export type BulkPriceScope =
  | 'BOTH_DEFAULT_AND_CUSTOM'
  | 'SERVICES_ONLY'
  | 'MODELS_CUSTOM_ONLY'
  | 'MODELS_ALL_EFFECTIVE';
