'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  Building2, 
  Users, 
  Shield, 
  PlusCircle, 
  CheckCircle2, 
  Sliders, 
  KeyRound, 
  Check, 
  X, 
  Trash2,
  Settings,
  Printer,
  FileText,
  Lock,
  Edit,
  Tag,
  Wrench,
  QrCode,
  Scissors,
  Copy,
  ExternalLink,
  Sparkles,
  FileCheck,
  CheckSquare,
  Eye,
  Layers,
  Scale,
  Smartphone,
  Timer,
  LogOut,
  Radio,
  Laptop,
  ShieldAlert,
  Download,
  FileSpreadsheet,
  ShieldCheck,
  Database,
  Banknote,
  Wallet,
  Wifi,
  Filter,
  Calendar,
  MessageCircle,
  Mail
} from 'lucide-react';
import QRCode from 'qrcode';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { AppStore, SYSTEM_MODULES, resolveReceiptCopyConfig, buildFullReceiptCopyConfig, buildCompactReceiptCopyConfig } from '@/lib/store';
import {
  DASHBOARD_STATUS_OPTIONS,
  DashboardStatusFilter,
  DEFAULT_SCREEN_FILTERS,
  ENTRIES_DATE_FIELD_OPTIONS,
  ENTRIES_STATUS_OPTIONS,
  EntriesDateField,
  EntriesStatusFilter,
  mergeScreenFilterDefaults,
  REPORTS_DATE_PRESET_OPTIONS,
  REPORTS_OPERATIONAL_STATUS_OPTIONS,
  REPORTS_PAYMENT_STATUS_OPTIONS,
  ReportsDatePreset,
  ReportsOperationalStatusFilter,
  ReportsPaymentStatusFilter,
  ResolvedScreenFilters,
  SHORT_DATE_PRESET_OPTIONS,
  ShortDatePreset
} from '@/lib/screen-filters';
import { formatCurrency, getRoleBadgeConfig, cn, formatDateTime, normalizeSingleSpaceText, sanitizeSingleSpaceInput } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { DialogModal, DialogModalProps } from '@/components/ui/dialog-modal';
import { PresetCatalogWizard } from '@/components/presets/PresetCatalogWizard';
import { SyncSettingsTab } from '@/components/empresa/SyncSettingsTab';
import { WhatsAppSettingsTab } from '@/components/empresa/WhatsAppSettingsTab';
import { DirectPrintSettingsCard } from '@/components/empresa/DirectPrintSettingsCard';
import { ReceiptLayoutEditor } from '@/components/empresa/ReceiptLayoutEditor';
import { ReceiptCopyRenderer, buildDemoReceiptOrder } from '@/components/impressao/ReceiptCopyRenderer';
import {
  getReceiptFontCss,
  moveElementToRow,
  resizeAdjacentRowElements,
  resolveReceiptLayoutRows,
  resolveReceiptStyleConfig,
  syncLegacyFlagsFromLayoutRows
} from '@/lib/receipt-layout';
import { Profile, UserRole, CompanySettings, PermissionGroup, Company, Plan, ReceiptCopyConfig, PrintDispatchMode, DirectPrinterMode, ReceiptStyleConfig, ReceiptElementId, ExternalPaymentMethodMode } from '@/types';
import { toast } from '@/lib/toast';
import { generateTemporaryPassword } from '@/lib/security';
import { canManageUserEmail, normalizeUserEmail, validateUserEmail } from '@/lib/user-email';

interface PermissionOption {
  key: string;
  label: string;
  description: string;
  category: 'Balcão' | 'Financeiro & Caixa' | 'Oficina' | 'Gestão';
}

const AVAILABLE_PERMISSIONS: PermissionOption[] = [
  { key: 'create_entry', label: 'Criar Nova Entrada no Balcão', description: 'Permite receber novos itens/cartuchos e emitir comandas', category: 'Balcão' },
  { key: 'view_entries', label: 'Entradas & Entregas (Listar Comandas)', description: 'Permite acessar a lista geral de comandas e conferência', category: 'Balcão' },
  { key: 'view_pickup_reminders', label: 'Visualizar Retiradas Pendentes & Avisar Clientes', description: 'Permite acessar o módulo de OS não retiradas, enviar avisos no WhatsApp e registrar anotações de retorno', category: 'Balcão' },
  { key: 'edit_entry', label: 'Editar Dados de OS Aberta', description: 'Permite alterar cliente, técnico responsável, observações e notas internas de uma ordem de serviço ainda aberta', category: 'Balcão' },
  { key: 'register_delivery', label: 'Registrar Baixa Financeira & Entrega', description: 'Permite receber pagamentos e concluir entregas de itens', category: 'Balcão' },
  { key: 'close_uncompleted_entry', label: 'Encerrar Comanda sem Conclusão Técnica (Desistência)', description: 'Permite dar baixa ou finalizar comandas mesmo com itens não finalizados na bancada técnica (desistência ou devolução)', category: 'Balcão' },
  { key: 'apply_discount_on_delivery', label: 'Conceder Desconto na Baixa / Pagamento', description: 'Permite receber valor menor do que o total da comanda e aplicar a diferença como desconto financeiro (respeitando o limite de % do usuário/grupo)', category: 'Balcão' },
  { key: 'allow_zero_value_delivery', label: 'Dar Baixa com Valor Zerado (Cortesia / Isenção)', description: 'Permite concluir a entrega de itens sem recebimento de pagamento (cortesia/isenção total) mediante justificativa obrigatória de no mínimo 10 caracteres', category: 'Balcão' },
  { key: 'print_ticket', label: 'Impressão de Comandas Térmicas', description: 'Permite imprimir comandas e etiquetas térmicas em 58mm/80mm', category: 'Balcão' },
  { key: 'view_customers', label: 'Ver Clientes', description: 'Permite visualizar o catálogo de clientes e telefones', category: 'Balcão' },
  { key: 'create_customer', label: 'Cadastrar Novos Clientes', description: 'Permite cadastrar novos clientes no balcão e na recepção', category: 'Balcão' },
  { key: 'edit_customer', label: 'Editar Clientes Existentes', description: 'Permite alterar nome, telefone, documento e dados cadastrais de clientes', category: 'Balcão' },
  { key: 'technical_workbench', label: 'Bancada Técnica (Oficina)', description: 'Permite acessar a fila de itens e realizar diagnósticos', category: 'Oficina' },
  { key: 'update_tech_status', label: 'Salvar Testes Técnicos & Pesagem', description: 'Permite registrar peso injetado e aprovar/condenar itens', category: 'Oficina' },
  { key: 'transfer_assigned_tech_order', label: 'Transferir OS de Outro Técnico (Puxar para Si)', description: 'Permite ao técnico assumir ou transferir para si uma ordem de serviço que já está sob responsabilidade de outro técnico', category: 'Oficina' },
  { key: 'edit_other_technician_orders', label: 'Alterar / Editar OS de Outro Técnico', description: 'Permite visualizar e alterar informações, diagnósticos, laudos, checklists, pesos e serviços em ordens de serviço atribuídas a outro técnico', category: 'Oficina' },
  { key: 'adjust_item_services', label: 'Alterar / Trocar Serviços de Itens na OS & Bancada', description: 'Permite ao técnico ou operador trocar, adicionar, remover ou aplicar cortesia nos serviços de um item já cadastrado (ex.: Recarga ↔ Verificação) com recálculo automático da OS', category: 'Oficina' },
  { key: 'change_item_model', label: 'Trocar Modelo / Item Cadastrado na OS & Bancada', description: 'Permite substituir o modelo/equipamento de um item já aberto na OS (ex.: 667 Preto XL → 667 Preto normal) com registro histórico em auditoria e recálculo opcional de preços', category: 'Oficina' },
  { key: 'customize_kanban', label: 'Personalizar Colunas do Kanban', description: 'Permite editar nomes, cores e etapas das colunas da bancada', category: 'Oficina' },
  { key: 'reopen_entry', label: 'Reabrir Comandas Finalizadas/Entregues', description: 'Permite reverter o status de comandas entregues ou pagas para novo processamento', category: 'Gestão' },
  { key: 'edit_delivered_order', label: 'Corrigir Dados de OS Já Baixada / Entregue', description: 'Permite corrigir forma de pagamento, número da NF/NFC-e, dados da retirada e observações em OS já entregue (sem alterar valores ou data de encerramento)', category: 'Gestão' },
  { key: 'delete_entry', label: 'Excluir Comandas', description: 'Permite excluir permanentemente comandas e seus itens do sistema', category: 'Gestão' },
  { key: 'change_assigned_technician', label: 'Alterar Técnico da OS para Outro Técnico', description: 'Permite reatribuir ou alterar o técnico responsável de uma comanda para outro profissional (não é puxar para si, mas definir outro técnico)', category: 'Gestão' },
  { key: 'manage_models', label: 'Gerenciar Catálogo & Preços', description: 'Permite cadastrar modelos e alterar preços padrão', category: 'Gestão' },
  { key: 'manage_services', label: 'Gerenciar Serviços & Procedimentos', description: 'Permite criar, editar e precificar serviços solicitados da oficina', category: 'Gestão' },
  { key: 'manage_prices', label: 'Gerenciar Tabela de Preços & Reajustes', description: 'Permite editar preços em grade (serviços padrão e customizados por modelo), aplicar reajustes em lote e agendar alterações automáticas por data', category: 'Gestão' },
  { key: 'view_dashboard', label: 'Visualizar Dashboard (Visão Geral)', description: 'Permite acessar o painel executivo de indicadores, ritmo de 7 dias e radar da oficina', category: 'Gestão' },
  { key: 'view_financial_reports', label: 'Relatórios Financeiros', description: 'Permite visualizar faturamento e formas de pagamento', category: 'Gestão' },
  { key: 'cash_register_operate', label: 'Operar Frente de Caixa (Abrir & Lançar Entradas)', description: 'Permite abrir o caixa e lançar suprimentos e vendas avulsas no balcão', category: 'Financeiro & Caixa' },
  { key: 'cash_register_sangria', label: 'Lançar Sangrias (Retiradas de Caixa)', description: 'Permite registrar retiradas em dinheiro e sangrias da gaveta', category: 'Financeiro & Caixa' },
  { key: 'cash_register_close', label: 'Realizar Fechamento de Caixa', description: 'Permite encerrar turnos do caixa e registrar conferência da gaveta', category: 'Financeiro & Caixa' },
  { key: 'cash_register_view_expected', label: 'Ver Saldo Esperado Antes do Fechamento', description: 'Permite ver o saldo calculado pelo sistema no caixa (quando desmarcado, força fechamento cego)', category: 'Financeiro & Caixa' },
  { key: 'view_audit_logs', label: 'Auditoria de Ações', description: 'Permite consultar o registro histórico de operações de todos os usuários', category: 'Gestão' },
  { key: 'manage_users', label: 'Gerenciar Usuários & E-mails da Equipe', description: 'Permite cadastrar colaboradores, alterar e-mail de acesso, redefinir senhas e desconectar sessões de funcionários', category: 'Gestão' },
  { key: 'manage_company', label: 'Gerenciar Empresa & Permissões', description: 'Permite alterar dados da empresa e permissões dos usuários', category: 'Gestão' },
  { key: 'manage_pickup_reminders', label: 'Configurar Régua de OS Não Retiradas', description: 'Permite alterar dias para o 1º alerta, recorrência, prazo crítico e modo de envio (Manual ou API Automática)', category: 'Gestão' },
];

function CompanySettingsContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') as any) || 'equipe';

  const { currentCompany, currentUser, hasPermission, refreshUser } = useAuth();
  
  // Navigation Tabs (Separated: regras vs impressao vs sincronizacao vs whatsapp vs assinatura vs precadastros)
  const [activeTab, setActiveTab] = useState<'equipe' | 'grupos' | 'empresa' | 'regras' | 'impressao' | 'sincronizacao' | 'whatsapp' | 'assinatura' | 'precadastros'>(
    ['equipe', 'grupos', 'empresa', 'regras', 'impressao', 'sincronizacao', 'whatsapp', 'assinatura', 'precadastros'].includes(initialTab) ? initialTab : 'equipe'
  );

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && ['equipe', 'grupos', 'empresa', 'regras', 'impressao', 'sincronizacao', 'whatsapp', 'assinatura', 'precadastros'].includes(paramTab)) {
      setActiveTab(paramTab as any);
    }
  }, [searchParams]);

  const [users, setUsers] = useState<Profile[]>([]);
  const [permissionGroups, setPermissionGroups] = useState<PermissionGroup[]>([]);
  
  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [editUserGroupId, setEditUserGroupId] = useState<string>('');
  const [userPermissions, setUserPermissions] = useState<Record<string, boolean>>({});
  const [userMaxDiscount, setUserMaxDiscount] = useState<number>(10);
  const [userInactivityTimeout, setUserInactivityTimeout] = useState<number>(0);

  // Group Modal State
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<PermissionGroup | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupDefaultRole, setGroupDefaultRole] = useState<UserRole>('ATENDENTE');
  const [groupMaxDiscount, setGroupMaxDiscount] = useState<number>(10);
  const [groupInactivityTimeout, setGroupInactivityTimeout] = useState<number>(0);
  const [groupPermissions, setGroupPermissions] = useState<Record<string, boolean>>({});

  // Add User Form State
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('default-attendant-group');

  // Company Data Form State
  const [tradeName, setTradeName] = useState(currentCompany.trade_name || '');
  const [corporateName, setCorporateName] = useState(currentCompany.corporate_name || '');
  const [cnpj, setCnpj] = useState(currentCompany.cnpj || '');
  const [companyPhone, setCompanyPhone] = useState(currentCompany.phone || '');
  const [companyWhatsapp, setCompanyWhatsapp] = useState(currentCompany.whatsapp || '');
  const [companyEmail, setCompanyEmail] = useState(currentCompany.email || '');
  const [companyAddress, setCompanyAddress] = useState(currentCompany.address || '');
  const [companyCity, setCompanyCity] = useState(currentCompany.city || '');
  const [companyState, setCompanyState] = useState(currentCompany.state || '');
  const [companyZipCode, setCompanyZipCode] = useState(currentCompany.zip_code || '');
  const [companyResponsible, setCompanyResponsible] = useState(currentCompany.responsible_name || '');
  const [companySaveSuccess, setCompanySaveSuccess] = useState(false);
  const [companyData, setCompanyData] = useState<Company>(currentCompany);
  const [showTermsModal, setShowTermsModal] = useState(false);

  const handleExportJsonBackup = () => {
    try {
      const backup = AppStore.getTenantBackupData(currentCompany.id);
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      const safeName = (currentCompany.trade_name || 'empresa').toLowerCase().replace(/[^a-z0-9]/g, '_');
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `backup_completo_${safeName}_${dateStr}.json`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Backup completo da loja (JSON) exportado com sucesso!');
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao gerar backup da empresa.');
    }
  };

  const handleExportOrdersCsv = () => {
    try {
      const orders = AppStore.getServiceOrders(currentCompany.id);
      const headers = ['Numero_OS', 'Data_Abertura', 'Cliente', 'Telefone', 'Status', 'Financeiro', 'Total_R$', 'Pago_R$', 'Tecnico', 'Notas'];
      const rows = orders.map(o => [
        o.order_number,
        o.opened_at ? new Date(o.opened_at).toLocaleDateString('pt-BR') : '',
        `"${(o.customer?.name || '').replace(/"/g, '""')}"`,
        `"${(o.customer?.phone || '').replace(/"/g, '""')}"`,
        o.status,
        o.financial_status,
        (o.total_amount || 0).toFixed(2),
        (o.paid_amount || 0).toFixed(2),
        `"${(o.assigned_technician_name || '').replace(/"/g, '""')}"`,
        `"${(o.notes || '').replace(/"/g, '""')}"`
      ]);

      const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `relatorio_comandas_${dateStr}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`${orders.length} comanda(s) exportada(s) para CSV com sucesso!`);
    } catch (e: any) {
      toast.error('Erro ao exportar relatório de comandas.');
    }
  };

  const handleExportCustomersCsv = () => {
    try {
      const custs = AppStore.getCustomers(currentCompany.id);
      const headers = ['Codigo', 'Nome', 'Telefone', 'Documento', 'Email', 'Empresa', 'Data_Cadastro'];
      const rows = custs.map(c => [
        c.internal_code,
        `"${(c.name || '').replace(/"/g, '""')}"`,
        `"${(c.phone || '').replace(/"/g, '""')}"`,
        `"${(c.document || '').replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(c.company_name || '').replace(/"/g, '""')}"`,
        c.created_at ? new Date(c.created_at).toLocaleDateString('pt-BR') : ''
      ]);

      const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `clientes_${dateStr}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`${custs.length} cliente(s) exportado(s) para CSV com sucesso!`);
    } catch (e: any) {
      toast.error('Erro ao exportar base de clientes.');
    }
  };

  const handleAcceptTerms = () => {
    try {
      const updated = AppStore.acceptCompanyTerms(currentCompany.id, currentUser?.full_name || 'Administrador', '2026.1');
      setCompanyData(updated);
      setShowTermsModal(false);
      toast.success('Termos de Uso e Licença de Software aceitos digitalmente com sucesso!');
    } catch (e: any) {
      toast.error('Erro ao registrar aceite de termos.');
    }
  };

  // Operational Rules State (Tab 4)
  const [settings, setSettings] = useState<CompanySettings>(AppStore.getSettings(currentCompany.id));
  const [requireCustomerDocument, setRequireCustomerDocument] = useState<boolean>(settings.require_customer_document ?? false);
  const [requireCartridgeSerial, setRequireCartridgeSerial] = useState<boolean>(settings.require_cartridge_serial ?? true);
  const [requireTechnicianOnEntry, setRequireTechnicianOnEntry] = useState<boolean>(settings.require_technician_on_entry ?? false);
  const [skuMode, setSkuMode] = useState<'MANUAL' | 'AUTO_INCREMENT'>(settings.sku_mode || 'MANUAL');
  const [skuPrefix, setSkuPrefix] = useState(settings.sku_prefix !== undefined ? settings.sku_prefix : 'MOD-');
  const [skuStartNumber, setSkuStartNumber] = useState<string>(String(settings.sku_start_number || 1));
  const [skuDigits, setSkuDigits] = useState<string>(String(settings.sku_digits || 4));
  const [itemDescriptionDisplayMode, setItemDescriptionDisplayMode] = useState<'BASIC' | 'FULL'>(settings.item_description_display_mode || 'BASIC');
  const [technicianGroupIds, setTechnicianGroupIds] = useState<string[]>(settings.technician_group_ids || ['default-tech-group']);
  const [cashRegisterMode, setCashRegisterMode] = useState<'SHARED' | 'PER_OPERATOR'>(settings.cash_register_mode || 'SHARED');
  const [cashRegisterPolicy, setCashRegisterPolicy] = useState<'AUTO_OPEN' | 'REQUIRE_OPEN' | 'OPTIONAL' | 'DISABLED'>(settings.cash_register_policy || 'AUTO_OPEN');
  const [defaultCashRegisterFloat, setDefaultCashRegisterFloat] = useState<string>(String(settings.default_cash_register_float ?? 0));
  const [externalPaymentMode, setExternalPaymentMode] = useState<boolean>(settings.external_payment_mode ?? false);
  const [requireNfceOnExternalDelivery, setRequireNfceOnExternalDelivery] = useState<boolean>(settings.require_nfce_on_external_delivery ?? false);
  const [externalPaymentMethodMode, setExternalPaymentMethodMode] = useState<ExternalPaymentMethodMode>(settings.external_payment_method_mode || 'NONE');
  const [serviceChangeMode, setServiceChangeMode] = useState<'REPLACE' | 'KEEP_CANCELLED'>(settings.service_change_mode || 'REPLACE');
  const [waiveVerificationIfRefilled, setWaiveVerificationIfRefilled] = useState<boolean>(settings.waive_verification_if_refilled ?? true);
  const [defaultScreenFilters, setDefaultScreenFilters] = useState<ResolvedScreenFilters>(() =>
    mergeScreenFilterDefaults(settings.default_screen_filters)
  );
  const [policySaveSuccess, setPolicySaveSuccess] = useState(false);

  // Dedicated Thermal Printing State (Tab 5)
  const [printerPaperWidth, setPrinterPaperWidth] = useState<'58mm' | '80mm'>(settings.printer_paper_width || '80mm');
  const [printerFontSize, setPrinterFontSize] = useState<'compact' | 'normal' | 'large'>(settings.printer_font_size || 'normal');
  const [printerDensity, setPrinterDensity] = useState<'compact' | 'normal'>(settings.printer_density || 'normal');
  const [printEntryCopies, setPrintEntryCopies] = useState<1 | 2>(settings.print_entry_copies ?? 2);
  const [printDeliveryCopies, setPrintDeliveryCopies] = useState<0 | 1 | 2>(settings.print_delivery_copies ?? 1);
  const [autoPrintOnEntry, setAutoPrintOnEntry] = useState<boolean>(settings.auto_print_on_entry ?? true);
  const [autoPrintOnDelivery, setAutoPrintOnDelivery] = useState<boolean>(settings.auto_print_on_delivery ?? true);
  const [printDispatchMode, setPrintDispatchMode] = useState<PrintDispatchMode>(settings.print_dispatch_mode || 'BROWSER');
  const [directPrintOnButtonClick, setDirectPrintOnButtonClick] = useState<boolean>(settings.direct_print_on_button_click ?? false);
  const [allowPerTerminalPrinter, setAllowPerTerminalPrinter] = useState<boolean>(settings.allow_per_terminal_printer ?? true);
  const [defaultPrinterMode, setDefaultPrinterMode] = useState<DirectPrinterMode>(settings.default_printer_mode || 'ESC_POS_NETWORK');
  const [defaultPrinterName, setDefaultPrinterName] = useState<string>(settings.default_printer_name || '');
  const [defaultPrinterHost, setDefaultPrinterHost] = useState<string>(settings.default_printer_host || '');
  const [defaultPrinterPort, setDefaultPrinterPort] = useState<string>(String(settings.default_printer_port ?? 9100));
  const [printerAutoCut, setPrinterAutoCut] = useState<boolean>(settings.printer_auto_cut ?? true);
  const [showPricesOnReceipt, setShowPricesOnReceipt] = useState<boolean>(settings.show_prices_on_receipt ?? true);
  const [showQrCodeOnReceipt, setShowQrCodeOnReceipt] = useState<boolean>(settings.show_qr_code_on_receipt ?? true);
  const [showChecklistOnReceipt, setShowChecklistOnReceipt] = useState<boolean>(settings.show_checklist_on_receipt ?? true);
  const [showAccessoriesOnReceipt, setShowAccessoriesOnReceipt] = useState<boolean>(settings.show_accessories_on_receipt ?? true);
  const [showReportedIssueOnReceipt, setShowReportedIssueOnReceipt] = useState<boolean>(settings.show_reported_issue_on_receipt ?? true);
  const [showTechnicianOnReceipt, setShowTechnicianOnReceipt] = useState<boolean>(settings.show_technician_on_receipt ?? true);
  const [showCustomerSignatureLine, setShowCustomerSignatureLine] = useState<boolean>(settings.show_customer_signature_line ?? true);
  const [showAttendantSignatureLine, setShowAttendantSignatureLine] = useState<boolean>(settings.show_attendant_signature_line ?? false);
  const [showCompanyCnpj, setShowCompanyCnpj] = useState<boolean>(settings.show_company_cnpj ?? true);
  const [showCompanyContact, setShowCompanyContact] = useState<boolean>(settings.show_company_contact ?? true);
  const [showCompanyAddress, setShowCompanyAddress] = useState<boolean>(settings.show_company_address ?? true);
  const [receiptHeader, setReceiptHeader] = useState(settings.receipt_header || '');
  const [receiptFooter, setReceiptFooter] = useState(settings.receipt_footer || '');
  const [receiptDeliveryFooter, setReceiptDeliveryFooter] = useState(settings.receipt_delivery_footer || '');
  const [activeCopyTab, setActiveCopyTab] = useState<1 | 2>(1);
  const [copy1Config, setCopy1Config] = useState<ReceiptCopyConfig>(() => resolveReceiptCopyConfig(settings, 1));
  const [copy2Config, setCopy2Config] = useState<ReceiptCopyConfig>(() => resolveReceiptCopyConfig(settings, 2));
  const [receiptStyle, setReceiptStyle] = useState<ReceiptStyleConfig>(() => resolveReceiptStyleConfig(settings));
  const [selectedElementId, setSelectedElementId] = useState<ReceiptElementId | null>('order_number');
  const [showMarginGuides, setShowMarginGuides] = useState<boolean>(true);
  const [printSaveSuccess, setPrintSaveSuccess] = useState(false);
  const [previewTab, setPreviewTab] = useState<'entrada' | 'entrega'>('entrada');
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [pixQrUrl, setPixQrUrl] = useState<string>('');
  const [pixCopied, setPixCopied] = useState<boolean>(false);

  const [platformSettings, setPlatformSettings] = useState(() => AppStore.getPlatformSettings());
  const [availablePlans, setAvailablePlans] = useState<Plan[]>(() =>
    AppStore.getPlans().filter(p => p.is_active !== false)
  );

  const handleCopyPix = () => {
    navigator.clipboard.writeText(platformSettings.pix_key || 'pix@supremeapps.com.br');
    setPixCopied(true);
    toast.success('Chave Pix copiada com sucesso!');
    setTimeout(() => setPixCopied(false), 2500);
  };

  // Reset Password Modal State
  const [userToResetPass, setUserToResetPass] = useState<Profile | null>(null);
  const [adminNewPass, setAdminNewPass] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);

  // Change User Email Modal State
  const [userToChangeEmail, setUserToChangeEmail] = useState<Profile | null>(null);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [confirmUserEmail, setConfirmUserEmail] = useState('');
  const [emailChangeError, setEmailChangeError] = useState('');
  const [isChangingEmail, setIsChangingEmail] = useState(false);

  // Global Dialog Modal (Replaces standard browser alerts & confirms)
  const [dialogModal, setDialogModal] = useState<DialogModalProps | null>(null);

  const limits = AppStore.getEffectiveLimits(currentCompany.id);
  const currentPlan = limits.plan;
  const hasRbacModule = AppStore.isModuleEnabledForTenant(currentCompany.id, 'permissoes_rbac');

  const loadData = () => {
    const dataUsers = AppStore.getUsers(currentCompany.id);
    const dataGroups = AppStore.getPermissionGroups(currentCompany.id);
    const sets = AppStore.getSettings(currentCompany.id);
    const comp = AppStore.getCompany(currentCompany.id) || currentCompany;

    setUsers(dataUsers);
    setPermissionGroups(dataGroups);
    setSettings(sets);
    
    // Operational Rules
    setRequireCustomerDocument(sets.require_customer_document ?? false);
    setRequireCartridgeSerial(sets.require_cartridge_serial ?? true);
    setRequireTechnicianOnEntry(sets.require_technician_on_entry ?? false);
    setSkuMode(sets.sku_mode || 'MANUAL');
    setSkuPrefix(sets.sku_prefix !== undefined ? sets.sku_prefix : 'MOD-');
    setSkuStartNumber(String(sets.sku_start_number || 1));
    setSkuDigits(String(sets.sku_digits || 4));
    setItemDescriptionDisplayMode(sets.item_description_display_mode || 'BASIC');
    setTechnicianGroupIds(sets.technician_group_ids || ['default-tech-group']);
    setCashRegisterMode(sets.cash_register_mode || 'SHARED');
    setCashRegisterPolicy(sets.cash_register_policy || 'AUTO_OPEN');
    setDefaultCashRegisterFloat(String(sets.default_cash_register_float ?? 0));
    setExternalPaymentMode(sets.external_payment_mode ?? false);
    setRequireNfceOnExternalDelivery(sets.require_nfce_on_external_delivery ?? false);
    setExternalPaymentMethodMode(sets.external_payment_method_mode || 'NONE');
    setServiceChangeMode(sets.service_change_mode || 'REPLACE');
    setWaiveVerificationIfRefilled(sets.waive_verification_if_refilled ?? true);
    setDefaultScreenFilters(mergeScreenFilterDefaults(sets.default_screen_filters));

    // Printing Settings
    setPrinterPaperWidth(sets.printer_paper_width || '80mm');
    setPrinterFontSize(sets.printer_font_size || 'normal');
    setPrinterDensity(sets.printer_density || 'normal');
    setPrintEntryCopies(sets.print_entry_copies ?? 2);
    setPrintDeliveryCopies(sets.print_delivery_copies ?? 1);
    setAutoPrintOnEntry(sets.auto_print_on_entry ?? true);
    setAutoPrintOnDelivery(sets.auto_print_on_delivery ?? true);
    setPrintDispatchMode(sets.print_dispatch_mode || 'BROWSER');
    setDirectPrintOnButtonClick(sets.direct_print_on_button_click ?? false);
    setAllowPerTerminalPrinter(sets.allow_per_terminal_printer ?? true);
    setDefaultPrinterMode(sets.default_printer_mode || 'ESC_POS_NETWORK');
    setDefaultPrinterName(sets.default_printer_name || '');
    setDefaultPrinterHost(sets.default_printer_host || '');
    setDefaultPrinterPort(String(sets.default_printer_port ?? 9100));
    setPrinterAutoCut(sets.printer_auto_cut ?? true);
    setShowPricesOnReceipt(sets.show_prices_on_receipt ?? true);
    setShowQrCodeOnReceipt(sets.show_qr_code_on_receipt ?? true);
    setShowChecklistOnReceipt(sets.show_checklist_on_receipt ?? true);
    setShowAccessoriesOnReceipt(sets.show_accessories_on_receipt ?? true);
    setShowReportedIssueOnReceipt(sets.show_reported_issue_on_receipt ?? true);
    setShowTechnicianOnReceipt(sets.show_technician_on_receipt ?? true);
    setShowCustomerSignatureLine(sets.show_customer_signature_line ?? true);
    setShowAttendantSignatureLine(sets.show_attendant_signature_line ?? false);
    setShowCompanyCnpj(sets.show_company_cnpj ?? true);
    setShowCompanyContact(sets.show_company_contact ?? true);
    setShowCompanyAddress(sets.show_company_address ?? true);
    setReceiptHeader(sets.receipt_header || '');
    setReceiptFooter(sets.receipt_footer || '');
    setReceiptDeliveryFooter(sets.receipt_delivery_footer || '');
    setCopy1Config(resolveReceiptCopyConfig(sets, 1));
    setCopy2Config(resolveReceiptCopyConfig(sets, 2));

    // Company Data
    setTradeName(comp.trade_name || '');
    setCorporateName(comp.corporate_name || '');
    setCnpj(comp.cnpj || '');
    setCompanyPhone(comp.phone || '');
    setCompanyWhatsapp(comp.whatsapp || '');
    setCompanyEmail(comp.email || '');
    setCompanyAddress(comp.address || '');
    setCompanyCity(comp.city || '');
    setCompanyState(comp.state || '');
    setCompanyZipCode(comp.zip_code || '');
    setCompanyResponsible(comp.responsible_name || '');
    setPlatformSettings(AppStore.getPlatformSettings());
    setAvailablePlans(AppStore.getPlans().filter(p => p.is_active !== false));
  };

  useEffect(() => {
    loadData();
    AppStore.syncFromSupabase(currentCompany.id);
    AppStore.syncPublicPlans();
    const handleUpdate = () => loadData();
    window.addEventListener('supreme_store_updated', handleUpdate);
    return () => window.removeEventListener('supreme_store_updated', handleUpdate);
  }, [currentCompany.id]);

  useEffect(() => {
    QRCode.toDataURL('https://agilos.supremeapps.com.br/acompanhar/DEMO-2026-0001', {
      width: 140,
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' }
    })
      .then(url => setPreviewQrUrl(url))
      .catch(() => {});

    const pixKey = (platformSettings.pix_key || 'pix@supremeapps.com.br').trim();
    const merchantName = (platformSettings.pix_beneficiary || 'AGIL OS').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 25) || 'AGIL OS';
    const merchantCity = (platformSettings.pix_city || 'SAO PAULO').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 15) || 'SAO PAULO';
    const tlv = (id: string, val: string) => `${id}${String(val.length).padStart(2, '0')}${val}`;
    const gui = tlv('00', 'br.gov.bcb.pix') + tlv('01', pixKey);
    const body =
      tlv('00', '01') +
      tlv('26', gui) +
      tlv('52', '0000') +
      tlv('53', '986') +
      tlv('58', 'BR') +
      tlv('59', merchantName) +
      tlv('60', merchantCity) +
      tlv('62', tlv('05', '***')) +
      '6304';

    let crc = 0xffff;
    for (let i = 0; i < body.length; i++) {
      crc ^= body.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
        crc &= 0xffff;
      }
    }
    const emvPayload = body + crc.toString(16).toUpperCase().padStart(4, '0');

    QRCode.toDataURL(emvPayload, {
      width: 200,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then(url => setPixQrUrl(url))
      .catch(() => {});
  }, [platformSettings.pix_key, platformSettings.pix_beneficiary, platformSettings.pix_city]);

  // Save Operational Rules (Tab 4)
  const handleSavePolicies = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = AppStore.updateSettings(currentCompany.id, {
      require_customer_document: requireCustomerDocument,
      require_cartridge_serial: requireCartridgeSerial,
      require_technician_on_entry: requireTechnicianOnEntry,
      sku_mode: skuMode,
      sku_prefix: skuPrefix.trim(),
      sku_start_number: parseInt(skuStartNumber, 10) || 1,
      sku_digits: parseInt(skuDigits, 10) || 4,
      item_description_display_mode: itemDescriptionDisplayMode,
      technician_group_ids: technicianGroupIds,
      cash_register_mode: cashRegisterMode,
      cash_register_policy: cashRegisterPolicy,
      default_cash_register_float: Math.max(0, parseFloat(defaultCashRegisterFloat) || 0),
      external_payment_mode: externalPaymentMode,
      require_nfce_on_external_delivery: requireNfceOnExternalDelivery,
      external_payment_method_mode: externalPaymentMethodMode,
      service_change_mode: serviceChangeMode,
      waive_verification_if_refilled: waiveVerificationIfRefilled,
      default_screen_filters: defaultScreenFilters
    }, currentUser?.full_name || 'Administrador');
    setSettings(updated);
    setPolicySaveSuccess(true);
    toast.success('Regras operacionais salvas com sucesso!');
    setTimeout(() => setPolicySaveSuccess(false), 3500);
  };

  // Save Printing Settings (Tab 5)
  const handleSavePrinting = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = AppStore.updateSettings(currentCompany.id, {
      printer_paper_width: printerPaperWidth,
      thermal_paper_width_mm: printerPaperWidth === '58mm' ? 58 : 80,
      printer_font_size: printerFontSize,
      printer_density: printerDensity,
      print_entry_copies: printEntryCopies,
      print_delivery_copies: printDeliveryCopies,
      auto_print_on_entry: autoPrintOnEntry,
      auto_print_on_delivery: autoPrintOnDelivery,
      print_dispatch_mode: printDispatchMode,
      direct_print_on_button_click: directPrintOnButtonClick,
      allow_per_terminal_printer: allowPerTerminalPrinter,
      default_printer_mode: defaultPrinterMode,
      default_printer_name: defaultPrinterName.trim(),
      default_printer_host: defaultPrinterHost.trim(),
      default_printer_port: Number(defaultPrinterPort) || 9100,
      printer_auto_cut: printerAutoCut,
      show_prices_on_receipt: copy1Config.show_prices,
      show_qr_code_on_receipt: copy1Config.show_qr_code || copy2Config.show_qr_code,
      show_checklist_on_receipt: copy1Config.show_checklist,
      show_accessories_on_receipt: copy1Config.show_accessories,
      show_reported_issue_on_receipt: copy1Config.show_reported_issue,
      show_technician_on_receipt: copy1Config.show_technician,
      show_customer_signature_line: copy1Config.show_customer_signature,
      show_attendant_signature_line: copy1Config.show_attendant_signature,
      show_company_cnpj: copy1Config.show_company_cnpj,
      show_company_contact: copy1Config.show_company_contact,
      show_company_address: copy1Config.show_company_address,
      receipt_copy_1_config: copy1Config,
      receipt_copy_2_config: copy2Config,
      receipt_style_config: receiptStyle,
      receipt_header: receiptHeader.trim(),
      receipt_footer: receiptFooter.trim(),
      receipt_delivery_footer: receiptDeliveryFooter.trim()
    }, currentUser?.full_name || 'Administrador');
    setSettings(updated);
    setShowPricesOnReceipt(copy1Config.show_prices);
    setShowQrCodeOnReceipt(copy1Config.show_qr_code || copy2Config.show_qr_code);
    setPrintSaveSuccess(true);
    toast.success('Configurações de impressão salvas com sucesso!');
    setTimeout(() => setPrintSaveSuccess(false), 3500);
  };

  const activeCopyConfig = activeCopyTab === 1 ? copy1Config : copy2Config;

  const updateActiveCopyConfig = (patch: Partial<ReceiptCopyConfig>) => {
    if (activeCopyTab === 1) {
      setCopy1Config(prev => ({ ...prev, ...patch }));
    } else {
      setCopy2Config(prev => ({ ...prev, ...patch }));
    }
  };

  const countActiveCopyFields = (cfg: ReceiptCopyConfig): number => {
    const keys: Array<keyof ReceiptCopyConfig> = [
      'show_header_slogan',
      'show_company_cnpj',
      'show_company_contact',
      'show_company_address',
      'show_attendant',
      'show_technician',
      'show_customer_phone',
      'show_customer_document',
      'show_items',
      'show_item_serial',
      'show_item_services',
      'show_reported_issue',
      'show_checklist',
      'show_accessories',
      'show_notes',
      'show_prices',
      'show_payment_details',
      'show_qr_code',
      'show_footer_terms',
      'show_customer_signature',
      'show_attendant_signature'
    ];
    return keys.filter(k => Boolean(cfg[k])).length;
  };

  const toggleTechnicianGroup = (groupId: string) => {
    setTechnicianGroupIds(prev => {
      if (prev.includes(groupId)) {
        return prev.filter(id => id !== groupId);
      } else {
        return [...prev, groupId];
      }
    });
  };

  const handleSaveCompanyData = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tradeName.trim()) {
      toast.warning('O Nome Fantasia da empresa é obrigatório.');
      return;
    }

    try {
      AppStore.updateCompany(currentCompany.id, {
        trade_name: tradeName.trim(),
        corporate_name: corporateName.trim() || undefined,
        cnpj: cnpj.trim() || undefined,
        phone: companyPhone.trim() || undefined,
        whatsapp: companyWhatsapp.trim() || undefined,
        email: companyEmail.trim() || undefined,
        address: companyAddress.trim() || undefined,
        city: companyCity.trim() || undefined,
        state: companyState.trim() || undefined,
        zip_code: companyZipCode.trim() || undefined,
        responsible_name: companyResponsible.trim() || undefined
      }, currentUser?.full_name || 'Administrador');

      setCompanySaveSuccess(true);
      toast.success('Dados cadastrais da empresa salvos com sucesso!');
      setTimeout(() => setCompanySaveSuccess(false), 3500);
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar dados da empresa.');
    }
  };

  if (!currentUser) return null;

  const isActorAdminOrSuper =
    currentUser?.role === 'ADMINISTRADOR' || currentUser?.role === 'SUPER_ADMIN';

  const assignablePermissionGroups = permissionGroups.filter(
    g => isActorAdminOrSuper || g.default_role !== 'ADMINISTRADOR'
  );

  const handleOpenAddUserModal = () => {
    const defaultGroup =
      assignablePermissionGroups.find(g => g.default_role === 'ATENDENTE') ||
      assignablePermissionGroups[0];
    if (defaultGroup) {
      setSelectedGroupId(defaultGroup.id);
    }
    setShowAddModal(true);
  };

  // Add User Handler with Group Association
  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !email) {
      toast.warning('Preencha o nome completo e o e-mail do usuário.');
      return;
    }

    if (password.trim() && password.trim().length < 8) {
      toast.warning('A senha provisória deve ter no mínimo 8 caracteres.');
      return;
    }

    const group =
      assignablePermissionGroups.find(g => g.id === selectedGroupId) ||
      assignablePermissionGroups[0];
    if (!group) {
      toast.error('Nenhum grupo de permissões disponível para o seu nível de acesso.');
      return;
    }
    if (!isActorAdminOrSuper && group.default_role === 'ADMINISTRADOR') {
      toast.error('Somente Administrador ou Super Admin pode cadastrar outro Administrador.');
      return;
    }
    const userRole: UserRole = group.default_role || 'ATENDENTE';
    const effectivePass = password.trim() || generateTemporaryPassword();

    try {
      AppStore.addUser({
        tenant_id: currentCompany.id,
        full_name: fullName,
        email,
        phone,
        password: effectivePass,
        role: userRole,
        group_id: group?.id,
        group_name: group?.name,
        is_active: true
      }, currentUser.full_name);

      toast.success(
        password.trim()
          ? `Usuário "${fullName}" cadastrado com sucesso!`
          : `Usuário "${fullName}" cadastrado! Senha provisória: ${effectivePass}`
      );
      loadData();
      setShowAddModal(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao cadastrar usuário.');
    }
  };

  // Group Create/Edit Handler
  const handleOpenCreateGroup = () => {
    setEditingGroup(null);
    setGroupName('');
    setGroupDescription('');
    setGroupDefaultRole('ATENDENTE');
    setGroupMaxDiscount(10);
    setGroupInactivityTimeout(0);
    
    const initialPerms: Record<string, boolean> = {
      create_entry: true,
      view_entries: true,
      register_delivery: true,
      apply_discount_on_delivery: true,
      allow_zero_value_delivery: false,
      print_ticket: true,
      view_customers: true,
      create_customer: true,
      edit_customer: true
    };
    setGroupPermissions(initialPerms);
    setShowGroupModal(true);
  };

  const handleOpenEditGroup = (group: PermissionGroup) => {
    setEditingGroup(group);
    setGroupName(group.name);
    setGroupDescription(group.description || '');
    setGroupDefaultRole(group.default_role || 'ATENDENTE');
    setGroupMaxDiscount(group.default_max_discount_percent !== undefined ? group.default_max_discount_percent : (group.default_role === 'ADMINISTRADOR' ? 100 : 10));
    setGroupInactivityTimeout(group.default_inactivity_timeout_minutes ?? 0);
    setGroupPermissions({
      ...(group.permissions || {}),
      view_dashboard:
        typeof group.permissions?.view_dashboard === 'boolean'
          ? group.permissions.view_dashboard
          : true
    });
    setShowGroupModal(true);
  };

  const handleSaveGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) {
      toast.warning('Informe o nome do grupo de permissões.');
      return;
    }

    const normalizedPermissions: Record<string, boolean> = { ...groupPermissions };
    AVAILABLE_PERMISSIONS.forEach(p => {
      normalizedPermissions[p.key] = Boolean(groupPermissions[p.key]);
    });

    try {
      if (editingGroup) {
        AppStore.updatePermissionGroup(editingGroup.id, {
          name: groupName.trim(),
          description: groupDescription.trim(),
          default_role: groupDefaultRole,
          default_max_discount_percent: Math.min(100, Math.max(0, Number(groupMaxDiscount) || 0)),
          default_inactivity_timeout_minutes: Math.max(0, Number(groupInactivityTimeout) || 0),
          permissions: normalizedPermissions
        }, currentUser.full_name);
        toast.success(`Grupo "${groupName.trim()}" atualizado com sucesso!`);
      } else {
        AppStore.addPermissionGroup({
          tenant_id: currentCompany.id,
          name: groupName.trim(),
          description: groupDescription.trim(),
          default_role: groupDefaultRole,
          default_max_discount_percent: Math.min(100, Math.max(0, Number(groupMaxDiscount) || 0)),
          default_inactivity_timeout_minutes: Math.max(0, Number(groupInactivityTimeout) || 0),
          permissions: normalizedPermissions
        }, currentUser.full_name);
        toast.success(`Grupo "${groupName.trim()}" criado com sucesso!`);
      }

      loadData();
      setShowGroupModal(false);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar grupo de permissões.');
    }
  };

  const handleDeleteGroup = (groupId: string) => {
    setDialogModal({
      isOpen: true,
      type: 'danger',
      title: 'Excluir Grupo de Permissões?',
      subtitle: 'Esta ação não poderá ser desfeita',
      message: 'Tem certeza que deseja excluir este grupo de permissões? Usuários associados a este grupo perderão esses acessos específicos.',
      confirmLabel: 'Sim, Excluir Grupo',
      cancelLabel: 'Cancelar',
      onCancel: () => setDialogModal(null),
      onConfirm: () => {
        try {
          AppStore.deletePermissionGroup(groupId, currentUser.full_name);
          setDialogModal(null);
          toast.info('Grupo de permissões excluído.');
          loadData();
        } catch (err: any) {
          toast.error(err?.message || 'Não foi possível excluir o grupo.');
        }
      }
    });
  };

  const toggleGroupPermission = (key: string) => {
    setGroupPermissions(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleSelectAllGroupPermissions = (grant: boolean) => {
    const updated: Record<string, boolean> = {};
    AVAILABLE_PERMISSIONS.forEach(p => {
      updated[p.key] = grant;
    });
    setGroupPermissions(updated);
  };

  const handleResetPasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userToResetPass || !adminNewPass) return;

    try {
      AppStore.changeUserPassword(userToResetPass.id, adminNewPass, currentUser.full_name);
      setResetSuccess(true);
      toast.success(`Senha de "${userToResetPass.full_name}" redefinida com sucesso!`);
      setTimeout(() => {
        setResetSuccess(false);
        setUserToResetPass(null);
        setAdminNewPass('');
        loadData();
      }, 1500);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao redefinir senha.');
    }
  };

  const handleOpenChangeEmail = (u: Profile) => {
    setUserToChangeEmail(u);
    setNewUserEmail('');
    setConfirmUserEmail('');
    setEmailChangeError('');
  };

  const handleCloseChangeEmail = () => {
    if (isChangingEmail) return;
    setUserToChangeEmail(null);
    setNewUserEmail('');
    setConfirmUserEmail('');
    setEmailChangeError('');
  };

  const handleChangeUserEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userToChangeEmail || !currentUser) return;

    setEmailChangeError('');
    const validation = validateUserEmail(newUserEmail);
    if (!validation.valid) {
      setEmailChangeError(validation.error || 'Informe um endereço de e-mail válido.');
      return;
    }

    if (validation.normalized !== normalizeUserEmail(confirmUserEmail)) {
      setEmailChangeError('A confirmação do novo e-mail não coincide.');
      return;
    }

    if (validation.normalized === normalizeUserEmail(userToChangeEmail.email)) {
      setEmailChangeError('O novo e-mail é igual ao e-mail atual do colaborador.');
      return;
    }

    setIsChangingEmail(true);
    try {
      await AppStore.changeUserEmailAsync({
        targetUserId: userToChangeEmail.id,
        newEmail: validation.normalized,
        actor: currentUser,
        hasManageUsersPermission: canManageUsers
      });

      toast.success(`E-mail de "${userToChangeEmail.full_name}" alterado para ${validation.normalized}!`);
      loadData();
      if (userToChangeEmail.id === currentUser.id) {
        refreshUser();
      }
      setUserToChangeEmail(null);
      setNewUserEmail('');
      setConfirmUserEmail('');
      setEmailChangeError('');
    } catch (err: any) {
      const msg = err?.message || 'Erro ao alterar e-mail do usuário.';
      setEmailChangeError(msg);
      toast.error(msg);
    } finally {
      setIsChangingEmail(false);
    }
  };

  const canEditUserGroupAndPermissions = (target: Profile): { allowed: boolean; reason?: string } => {
    if (!canManageUsers) {
      return { allowed: false, reason: 'Sem permissão para gerenciar usuários.' };
    }
    if (target.role === 'SUPER_ADMIN' && currentUser.role !== 'SUPER_ADMIN') {
      return { allowed: false, reason: 'Somente Super Admin pode alterar um perfil Super Admin.' };
    }
    if (target.role === 'ADMINISTRADOR' && !isActorAdminOrSuper) {
      return { allowed: false, reason: 'Somente Administrador pode alterar o grupo ou permissões de outro Administrador.' };
    }
    if (target.id === currentUser.id && !isActorAdminOrSuper) {
      return { allowed: false, reason: 'Por segurança, solicite a um Administrador para alterar seu próprio grupo ou permissões.' };
    }
    return { allowed: true };
  };

  const getAvailableGroupsForUserEdit = (target: Profile): PermissionGroup[] => {
    if (currentUser.role === 'SUPER_ADMIN') {
      return permissionGroups;
    }
    if (target.id === currentUser.id) {
      return permissionGroups.filter(g => g.default_role === target.role);
    }
    if (isActorAdminOrSuper) {
      return permissionGroups;
    }
    return assignablePermissionGroups;
  };

  const getFallbackRolePermission = (role: UserRole, key: string): boolean => {
    if (role === 'ADMINISTRADOR' || role === 'SUPER_ADMIN') return true;
    if (role === 'ATENDENTE') {
      return ['view_dashboard', 'create_entry', 'view_entries', 'register_delivery', 'print_ticket', 'view_customers', 'create_customer', 'edit_customer'].includes(key);
    }
    if (role === 'TECNICO') {
      return ['view_dashboard', 'technical_workbench', 'register_weight', 'register_diagnosis', 'update_tech_status'].includes(key);
    }
    return false;
  };

  const buildPermissionsFromGroup = (group: PermissionGroup | undefined, fallbackRole: UserRole): Record<string, boolean> => {
    const groupPerms = group?.permissions || {};
    const out: Record<string, boolean> = {};
    AVAILABLE_PERMISSIONS.forEach(p => {
      if (typeof groupPerms[p.key] === 'boolean') {
        out[p.key] = groupPerms[p.key];
      } else {
        out[p.key] = getFallbackRolePermission(fallbackRole, p.key);
      }
    });
    return out;
  };

  // Open Individual Permissions / Group Modal
  const handleOpenPermissions = (u: Profile) => {
    const eligibility = canEditUserGroupAndPermissions(u);
    if (!eligibility.allowed) {
      toast.error(eligibility.reason || 'Sem permissão para editar este usuário.');
      return;
    }

    setEditingUser(u);

    const matchedGroup =
      permissionGroups.find(g => g.id === u.group_id) ||
      permissionGroups.find(g => g.default_role === u.role);
    setEditUserGroupId(matchedGroup?.id || u.group_id || '');

    const baseGroupPerms = buildPermissionsFromGroup(matchedGroup, u.role);
    const initialPerms: Record<string, boolean> = {};
    AVAILABLE_PERMISSIONS.forEach(p => {
      if (u.custom_permissions && typeof u.custom_permissions[p.key] === 'boolean') {
        initialPerms[p.key] = u.custom_permissions[p.key];
      } else {
        initialPerms[p.key] = baseGroupPerms[p.key];
      }
    });

    setUserPermissions(initialPerms);
    setUserMaxDiscount(
      u.max_discount_percent !== undefined && u.max_discount_percent !== null
        ? u.max_discount_percent
        : (matchedGroup?.default_max_discount_percent ?? (u.role === 'ADMINISTRADOR' ? 100 : 10))
    );
    setUserInactivityTimeout(
      u.inactivity_timeout_minutes !== undefined && u.inactivity_timeout_minutes !== null
        ? u.inactivity_timeout_minutes
        : (matchedGroup?.default_inactivity_timeout_minutes ?? 0)
    );
    setShowPermissionsModal(true);
  };

  const applyGroupDefaultsToModal = (group: PermissionGroup) => {
    setUserPermissions(buildPermissionsFromGroup(group, group.default_role));
    setUserMaxDiscount(
      group.default_max_discount_percent ?? (group.default_role === 'ADMINISTRADOR' ? 100 : 10)
    );
    setUserInactivityTimeout(group.default_inactivity_timeout_minutes ?? 0);
  };

  const handleChangeEditingUserGroup = (nextGroupId: string) => {
    setEditUserGroupId(nextGroupId);
    const nextGroup = permissionGroups.find(g => g.id === nextGroupId);
    if (nextGroup) {
      applyGroupDefaultsToModal(nextGroup);
    }
  };

  const handleResetPermissionsToGroupDefault = () => {
    const selectedGroup = permissionGroups.find(g => g.id === editUserGroupId);
    if (!selectedGroup) return;
    applyGroupDefaultsToModal(selectedGroup);
    toast.info(`Permissões restauradas para o padrão do grupo "${selectedGroup.name}".`);
  };

  const handleSavePermissions = () => {
    if (!editingUser) return;
    const eligibility = canEditUserGroupAndPermissions(editingUser);
    if (!eligibility.allowed) {
      toast.error(eligibility.reason || 'Sem permissão para editar este usuário.');
      return;
    }

    const availableGroups = getAvailableGroupsForUserEdit(editingUser);
    const selectedGroup = permissionGroups.find(g => g.id === editUserGroupId);

    if (selectedGroup && selectedGroup.id !== editingUser.group_id && !availableGroups.some(g => g.id === selectedGroup.id)) {
      toast.error('Você não possui permissão para atribuir este grupo a este usuário.');
      return;
    }

    let effectivePerms: Record<string, boolean> = userPermissions;
    if (selectedGroup) {
      if (!hasRbacModule) {
        effectivePerms =
          selectedGroup.id !== editingUser.group_id
            ? {}
            : (editingUser.custom_permissions || {});
      } else {
        const groupBasePerms = buildPermissionsFromGroup(selectedGroup, selectedGroup.default_role);
        const matchesGroupExactly = AVAILABLE_PERMISSIONS.every(
          p =>
            typeof selectedGroup.permissions?.[p.key] === 'boolean' &&
            Boolean(userPermissions[p.key]) === Boolean(groupBasePerms[p.key])
        );
        effectivePerms = matchesGroupExactly ? {} : userPermissions;
      }
    }

    const groupChanged = Boolean(selectedGroup && selectedGroup.id !== editingUser.group_id);
    const shouldKeepRole =
      editingUser.role === 'SUPER_ADMIN' ||
      (editingUser.id === currentUser.id && currentUser.role !== 'SUPER_ADMIN');

    const groupUpdate = selectedGroup
      ? {
          group_id: selectedGroup.id,
          group_name: selectedGroup.name,
          role: shouldKeepRole ? undefined : selectedGroup.default_role
        }
      : undefined;

    try {
      AppStore.updateUserPermissions(
        editingUser.id,
        effectivePerms,
        currentUser.full_name,
        Math.min(100, Math.max(0, Number(userMaxDiscount) || 0)),
        Number(userInactivityTimeout) || 0,
        groupUpdate
      );
      toast.success(
        groupChanged && selectedGroup
          ? `Grupo e permissões de "${editingUser.full_name}" atualizados para "${selectedGroup.name}"!`
          : `Permissões do usuário "${editingUser.full_name}" salvas com sucesso!`
      );
      loadData();
      refreshUser();
      setShowPermissionsModal(false);
      setEditingUser(null);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar permissões do usuário.');
    }
  };

  const handleTerminateSession = (u: Profile) => {
    setDialogModal({
      isOpen: true,
      title: 'Encerrar Sessão Ativa',
      message: `Tem certeza que deseja desconectar a sessão remota de "${u.full_name}" no dispositivo "${u.active_session_device || 'Navegador Web'}"? O usuário será deslogado imediatamente.`,
      confirmLabel: 'Sim, Desconectar',
      cancelLabel: 'Cancelar',
      type: 'danger',
      onConfirm: () => {
        try {
          AppStore.terminateUserSession(u.id, currentUser.full_name);
          toast.success(`Sessão de "${u.full_name}" encerrada com sucesso!`);
          loadData();
          if (editingUser?.id === u.id) {
            setEditingUser(prev => prev ? { ...prev, active_session_token: undefined, active_session_device: undefined, active_session_at: undefined } : null);
          }
        } catch (err: any) {
          toast.error(err?.message || 'Erro ao encerrar sessão.');
        } finally {
          setDialogModal(null);
        }
      }
    });
  };

  const togglePermission = (key: string) => {
    setUserPermissions(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const getGroupNameForUser = (u: Profile) => {
    if (u.group_id) {
      const g = permissionGroups.find(x => x.id === u.group_id);
      if (g) return g.name;
    }
    return u.group_name || (u.role === 'ADMINISTRADOR' ? 'Administradores' : u.role === 'TECNICO' ? 'Técnicos de Bancada' : 'Atendimento & Balcão');
  };

  const canManageUsers = currentUser?.role === 'SUPER_ADMIN' ||
                         currentUser?.role === 'ADMINISTRADOR' ||
                         hasPermission('manage_company') ||
                         hasPermission('manage_users');

  const canAccessEmpresa = canManageUsers;

  if (!canAccessEmpresa) {
    return (
      <div className="max-w-2xl mx-auto mt-16 p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Acesso Restrito: Configurações da Empresa</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          Você não possui permissão para gerenciar a equipe ou configurações cadastrais da empresa. Solicite acesso ao Administrador.
        </p>
        <div className="pt-4">
          <Link href="/dashboard">
            <Button className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold rounded-xl px-6">
              Voltar ao Painel Principal
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 max-w-7xl mx-auto">
      {/* Global Dialog Modal */}
      {dialogModal && <DialogModal {...dialogModal} />}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-emerald-600" />
            <span>Configurações da Empresa & Gestão</span>
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-1">
            Empresa: <strong className="text-slate-800 dark:text-slate-200">{currentCompany.trade_name}</strong> • Gestão de equipe, permissões, regras operacionais e impressão térmica
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge className="bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold px-3 py-1.5 text-xs rounded-xl shadow-xs">
            Plano: {currentPlan.name}
          </Badge>
        </div>
      </div>

      {/* Unified User Capacity Summary Card */}
      <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Capacidade Total de Usuários
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Contagem total única por empresa (sem distinção de limite por função)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {limits.usedUsers} / {limits.maxUsers} usuários ativos
            </span>
            <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
              limits.availableUsers > 0 
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
            }`}>
              {limits.availableUsers > 0 ? `${limits.availableUsers} vaga(s) disponível(is)` : 'Limite atingido'}
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
          <div 
            className={`h-full transition-all duration-300 rounded-full ${
              (limits.usedUsers / limits.maxUsers) >= 1 ? 'bg-amber-500' : 'bg-emerald-600'
            }`} 
            style={{ width: `${Math.min(100, (limits.usedUsers / limits.maxUsers) * 100)}%` }} 
          />
        </div>
      </div>

      {/* Navigation Tabs (5 Distinct Tabs: Equipe, Grupos, Empresa, Regras Operacionais, Impressão & Comandas) */}
      <div data-tour="company-tabs" className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('equipe')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === 'equipe'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Usuários & Equipe ({users.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('grupos')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === 'grupos'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>Grupos de Permissões ({permissionGroups.length})</span>
        </button>

        {hasPermission('manage_company') && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('empresa')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'empresa'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>Dados da Empresa</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('regras')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'regras'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Regras Operacionais & SKU</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('impressao')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'impressao'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>Impressão & Comandas</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sincronizacao')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'sincronizacao'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wifi className="w-4 h-4" />
              <span>Sincronização & Rede Local</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('whatsapp')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'whatsapp'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp &amp; Mensagens</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('assinatura')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
                activeTab === 'assinatura'
                  ? 'bg-amber-600 text-white shadow-md shadow-amber-600/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>Assinatura & Plano</span>
              {limits.subscription.status === 'TRIAL' && (
                <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-wider">Trial</span>
              )}
            </button>
          </>
        )}

        {(currentUser?.role === 'ADMINISTRADOR' || currentUser?.role === 'SUPER_ADMIN') && (
          <button
            type="button"
            onClick={() => setActiveTab('precadastros')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
              activeTab === 'precadastros'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Pré-Cadastros & Bibliotecas</span>
          </button>
        )}
      </div>

      {/* TAB 1: LISTA DE USUÁRIOS & EQUIPE */}
      {activeTab === 'equipe' && (
        <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 dark:border-slate-800 gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Colaboradores Cadastrados
              </h3>
              <p className="text-xs text-slate-500">
                Cada usuário pode estar associado a um grupo e ter permissões customizadas
              </p>
            </div>

            {canManageUsers && (
              <Button
                size="sm"
                onClick={handleOpenAddUserModal}
                disabled={limits.availableUsers <= 0 || assignablePermissionGroups.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs text-white gap-1.5 rounded-xl h-9 shadow-xs"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Adicionar Usuário</span>
              </Button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[10px] font-bold">
                  <th className="p-3.5">Nome & Telefone</th>
                  <th className="p-3.5">E-mail de Acesso</th>
                  <th className="p-3.5">Função Base</th>
                  <th className="p-3.5">Grupo de Permissões</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Sessão / Dispositivo</th>
                  {canManageUsers && <th className="p-3.5 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => {
                  const roleConfig = getRoleBadgeConfig(u.role);
                  const isCurrent = u.id === currentUser.id;
                  const groupName = getGroupNameForUser(u);
                  const isOnline = Boolean(u.active_session_token);
                  const emailPerm = canManageUserEmail(currentUser, u, canManageUsers);
                  const editPerm = canEditUserGroupAndPermissions(u);
                  const showEmailButton = canManageUsers && !(u.role === 'SUPER_ADMIN' && currentUser.role !== 'SUPER_ADMIN');

                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors">
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <span>{u.full_name}</span>
                          {isCurrent && (
                            <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 text-[9px] px-1.5 py-0">
                              Você
                            </Badge>
                          )}
                        </div>
                        {u.phone && <div className="text-[11px] text-slate-400 mt-0.5">{u.phone}</div>}
                      </td>

                      <td className="p-3.5 font-mono text-slate-600 dark:text-slate-300">
                        {u.email}
                      </td>

                      <td className="p-3.5">
                        <Badge className={cn(roleConfig.className, "text-[10px] font-bold")}>
                          {roleConfig.label}
                        </Badge>
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {groupName}
                          </span>
                          {u.custom_permissions && Object.keys(u.custom_permissions).length > 0 && (
                            <Badge className="bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 text-[9px]">
                              Ajustado
                            </Badge>
                          )}
                        </div>
                      </td>

                      <td className="p-3.5">
                        <Badge className={u.is_active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-[10px]' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 text-[10px]'}>
                          {u.is_active ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </td>

                      <td className="p-3.5">
                        {isOnline ? (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 animate-pulse">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              Online
                            </span>
                            <div className="text-[10px] text-slate-500 max-w-[160px] truncate" title={u.active_session_device}>
                              {u.active_session_device || 'Web'}
                            </div>
                            {canManageUsers && !isCurrent && (
                              <button
                                onClick={() => handleTerminateSession(u)}
                                className="text-[10px] text-rose-600 hover:text-rose-800 dark:text-rose-400 dark:hover:text-rose-200 font-bold underline ml-1 cursor-pointer"
                                title="Desconectar sessão remota deste usuário"
                              >
                                Desconectar
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            Offline
                          </span>
                        )}
                      </td>

                      {canManageUsers && (
                        <td className="p-3.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!editPerm.allowed}
                              onClick={() => handleOpenPermissions(u)}
                              className="h-7 text-[11px] px-2 rounded-lg gap-1 border-slate-200 dark:border-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              title={
                                editPerm.allowed
                                  ? (hasRbacModule ? 'Alterar Grupo e Permissões' : 'Alterar Grupo do Usuário')
                                  : editPerm.reason
                              }
                            >
                              <Shield className="w-3 h-3 text-purple-600" />
                              <span>{hasRbacModule ? 'Grupo / Permissões' : 'Grupo'}</span>
                            </Button>

                            {showEmailButton && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!emailPerm.allowed}
                                onClick={() => handleOpenChangeEmail(u)}
                                className="h-7 text-[11px] px-2 rounded-lg gap-1 border-slate-200 dark:border-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                title={emailPerm.allowed ? 'Alterar E-mail de Acesso' : emailPerm.reason}
                              >
                                <Mail className="w-3 h-3 text-blue-600" />
                                <span>E-mail</span>
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setUserToResetPass(u);
                                setAdminNewPass('');
                              }}
                              className="h-7 text-[11px] px-2 rounded-lg gap-1 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                              title="Redefinir Senha"
                            >
                              <KeyRound className="w-3 h-3 text-amber-600" />
                              <span>Senha</span>
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: GRUPOS DE PERMISSÕES */}
      {activeTab === 'grupos' && (
        <div className="space-y-4">
          {!hasRbacModule && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Permissões Granulares (RBAC) não incluídas no plano atual ({currentPlan.name})</p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                    Você utiliza os grupos padrão de Administrador, Atendente e Técnico. Para criar grupos personalizados ou ajustar permissões por usuário, faça upgrade de plano.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setActiveTab('assinatura')}
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shrink-0"
              >
                Ver Planos Disponíveis
              </Button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-600" />
                <span>Grupos de Permissões</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Crie perfis com conjuntos de permissões específicas para atribuir facilmente aos usuários da empresa.
              </p>
            </div>

            {hasPermission('manage_company') && hasRbacModule && (
              <Button
                size="sm"
                onClick={handleOpenCreateGroup}
                className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs text-white gap-1.5 rounded-xl h-9 shadow-xs"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Novo Grupo</span>
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {permissionGroups.map((g) => {
              const assignedUsersCount = users.filter(u => u.group_id === g.id).length;
              const permsCount = AVAILABLE_PERMISSIONS.filter(p => Boolean(g.permissions?.[p.key])).length;

              return (
                <Card key={g.id} className="bg-white dark:bg-[#0e1626] border-slate-200 dark:border-slate-800 shadow-sm rounded-2xl">
                  <CardHeader className="p-4 pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <CardTitle className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                            {g.name}
                          </CardTitle>
                          {g.is_system_default && (
                            <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px]">
                              Padrão
                            </Badge>
                          )}
                        </div>
                        <CardDescription className="text-xs text-slate-500 line-clamp-2">
                          {g.description || 'Sem descrição cadastrada'}
                        </CardDescription>
                      </div>

                      {hasPermission('manage_company') && hasRbacModule && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleOpenEditGroup(g)}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100 dark:text-slate-400 dark:hover:text-emerald-400 dark:hover:bg-slate-800 transition-colors"
                            title="Editar Grupo"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {!g.is_system_default && (
                            <button
                              onClick={() => handleDeleteGroup(g.id)}
                              className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-slate-800 transition-colors"
                              title="Excluir Grupo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 pt-2 space-y-3">
                    <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-slate-500">Membros Associados:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                        {assignedUsersCount} usuário(s)
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">Permissões Ativas:</span>
                      <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                        {permsCount} de {AVAILABLE_PERMISSIONS.length} regras
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: DADOS DA EMPRESA, BACKUP & TERMOS DE USO */}
      {activeTab === 'empresa' && hasPermission('manage_company') && (
        <div className="space-y-6">
          {/* Card 1: Dados Cadastrais */}
          <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-emerald-600" />
                <span>Dados Cadastrais da Empresa</span>
              </h3>
              <p className="text-xs text-slate-500">
                Informações utilizadas nos cabeçalhos de comprovantes, ordens de serviço e identificação fiscal.
              </p>
            </div>

            <form onSubmit={handleSaveCompanyData} className="space-y-4">
              {companySaveSuccess && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Dados da empresa salvos com sucesso!</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center mb-1">
                    <span>Nome Fantasia</span>
                    <span className="text-red-500 font-bold ml-1">*</span>
                  </label>
                  <Input
                    required
                    value={tradeName}
                    onChange={e => setTradeName(sanitizeSingleSpaceInput(e.target.value))}
                    onBlur={() => setTradeName(prev => normalizeSingleSpaceText(prev))}
                    placeholder="Ex: Agilis Serviços Técnicos"
                    className="text-xs rounded-xl"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Razão Social</label>
                  <Input value={corporateName} onChange={e => setCorporateName(e.target.value)} placeholder="Ex: Supreme Comércio e Serviços LTDA" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">CNPJ / CPF</label>
                  <Input value={cnpj} onChange={e => setCnpj(e.target.value)} placeholder="00.000.000/0000-00" className="text-xs rounded-xl font-mono" />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Telefone Principal</label>
                  <Input value={companyPhone} onChange={e => setCompanyPhone(e.target.value)} placeholder="(11) 3333-4444" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">WhatsApp Corporativo</label>
                  <Input value={companyWhatsapp} onChange={e => setCompanyWhatsapp(e.target.value)} placeholder="(11) 98888-7777" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">E-mail Principal</label>
                  <Input type="email" value={companyEmail} onChange={e => setCompanyEmail(e.target.value)} placeholder="contato@empresa.com.br" className="text-xs rounded-xl" />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Endereço Completo</label>
                  <Input value={companyAddress} onChange={e => setCompanyAddress(e.target.value)} placeholder="Rua das Flores, 123 - Centro" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Cidade</label>
                  <Input value={companyCity} onChange={e => setCompanyCity(e.target.value)} placeholder="São Paulo" className="text-xs rounded-xl" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Estado (UF)</label>
                    <Input value={companyState} onChange={e => setCompanyState(e.target.value.toUpperCase())} placeholder="SP" maxLength={2} className="text-xs rounded-xl uppercase font-mono" />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">CEP</label>
                    <Input value={companyZipCode} onChange={e => setCompanyZipCode(e.target.value)} placeholder="01000-000" className="text-xs rounded-xl font-mono" />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Responsável / Proprietário</label>
                  <Input value={companyResponsible} onChange={e => setCompanyResponsible(e.target.value)} placeholder="Nome do proprietário ou gerente" className="text-xs rounded-xl" />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs text-white gap-1.5 rounded-xl h-9 shadow-xs">
                  <Check className="w-4 h-4" />
                  <span>Salvar Dados Cadastrais</span>
                </Button>
              </div>
            </form>
          </div>

          {/* Card 2: Exportação & Backup Integral dos Dados da Loja (B2B) */}
          <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-600" />
                  <span>Backup & Portabilidade Integral dos Dados</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seus dados pertencem à sua empresa. Exporte a qualquer momento backups completos em JSON ou planilhas CSV para auditoria e gestão.
                </p>
              </div>
              <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold self-start sm:self-auto">
                LGPD Art. 18 (Portabilidade)
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              {/* Opção 1: Backup JSON Completo */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between space-y-3 hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">
                      JSON
                    </div>
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Backup Integral da Loja
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Arquivo estruturado com cadastro da loja, regras, clientes, catálogo completo, serviços, comandas e pagamentos.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportJsonBackup}
                  className="w-full text-xs font-semibold gap-1.5 rounded-xl border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40 h-8"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar Backup (JSON)</span>
                </Button>
              </div>

              {/* Opção 2: CSV Comandas */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between space-y-3 hover:border-blue-300 dark:hover:border-blue-800 transition-colors">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center font-bold text-xs">
                      CSV
                    </div>
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Relatório de Comandas & OS
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Planilha compatível com Excel com número de OS, datas, clientes, status de bancada, financeiro e técnicos responsáveis.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportOrdersCsv}
                  className="w-full text-xs font-semibold gap-1.5 rounded-xl border-blue-300 text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40 h-8"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Exportar Comandas (CSV)</span>
                </Button>
              </div>

              {/* Opção 3: CSV Clientes */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between space-y-3 hover:border-purple-300 dark:hover:border-purple-800 transition-colors">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-400 flex items-center justify-center font-bold text-xs">
                      CSV
                    </div>
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Base Cadastral de Clientes
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Planilha com códigos internos, nomes, telefones, WhatsApp, documentos CPF/CNPJ e e-mails para mala direta e contato.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportCustomersCsv}
                  className="w-full text-xs font-semibold gap-1.5 rounded-xl border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:text-purple-300 dark:hover:bg-purple-950/40 h-8"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Exportar Clientes (CSV)</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Card 3: Termos de Uso, Licença de Software & LGPD */}
          <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Termos de Uso, Licença de Software & LGPD</span>
              </h3>
              <p className="text-xs text-slate-500">
                Formalização contratual de uso da plataforma SaaS, responsabilidades operacionais e política de proteção de dados.
              </p>
            </div>

            <div className="p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Status da Licença & Termos:
                  </span>
                  {companyData.terms_accepted_at ? (
                    <Badge className="bg-emerald-600 text-white text-[10px] font-bold gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Ativo & Aceito Digitalmente</span>
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-500 text-white text-[10px] font-bold gap-1">
                      <ShieldAlert className="w-3 h-3" />
                      <span>Pendente de Formalização</span>
                    </Badge>
                  )}
                </div>

                <p className="text-[11px] text-slate-500">
                  {companyData.terms_accepted_at ? (
                    <>
                      Versão homologada <strong>{companyData.terms_version || '2026.1'}</strong> formalizada por <strong>{companyData.terms_accepted_by || 'Administrador'}</strong> em {new Date(companyData.terms_accepted_at).toLocaleString('pt-BR')}.
                    </>
                  ) : (
                    'O administrador da empresa deve ler e registrar o aceite digital dos termos de licenciamento e tratamento de dados.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowTermsModal(true)}
                  className="text-xs rounded-xl font-bold h-9"
                >
                  <FileText className="w-3.5 h-3.5 mr-1" />
                  <span>{companyData.terms_accepted_at ? 'Ver Termos de Uso' : 'Ler e Aceitar Termos'}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: REGRAS OPERACIONAIS & SKU */}
      {activeTab === 'regras' && hasPermission('manage_company') && (
        <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-6">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <span>Regras Operacionais, Validações & SKU</span>
            </h3>
            <p className="text-xs text-slate-500">
              Personalize políticas de preenchimento, validações de balcão e padronização de códigos internos.
            </p>
          </div>

          <form onSubmit={handleSavePolicies} className="space-y-6">
            {policySaveSuccess && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Regras operacionais atualizadas com sucesso!</span>
              </div>
            )}

            {/* Validation Policies */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* CPF / CNPJ Policy */}
              <div className={`p-4 rounded-2xl border transition-all ${
                requireCustomerDocument 
                  ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800' 
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="require_doc_toggle"
                    checked={requireCustomerDocument}
                    onChange={(e) => setRequireCustomerDocument(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                  />
                  <label htmlFor="require_doc_toggle" className="cursor-pointer space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        Exigir CPF / CNPJ
                      </span>
                      <Badge className={requireCustomerDocument ? 'bg-emerald-600 text-white text-[9px]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px]'}>
                        {requireCustomerDocument ? 'Obrigatório' : 'Opcional'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {requireCustomerDocument 
                        ? 'Atendentes devem preencher CPF/CNPJ para salvar clientes.' 
                        : 'CPF/CNPJ opcional no balcão de atendimento.'}
                    </p>
                  </label>
                </div>
              </div>

              {/* Item Serial Required Policy */}
              <div className={`p-4 rounded-2xl border transition-all ${
                requireCartridgeSerial 
                  ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800' 
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="require_serial_toggle"
                    checked={requireCartridgeSerial}
                    onChange={(e) => setRequireCartridgeSerial(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                  />
                  <label htmlFor="require_serial_toggle" className="cursor-pointer space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        Exigir Nº de Série / Serial
                      </span>
                      <Badge className={requireCartridgeSerial ? 'bg-emerald-600 text-white text-[9px]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px]'}>
                        {requireCartridgeSerial ? 'Obrigatório' : 'Opcional (S/N)'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {requireCartridgeSerial 
                        ? 'Exige preenchimento de serial ou identificador no recebimento.' 
                        : 'Serial opcional (atribui S/N se deixado em branco).'}
                    </p>
                  </label>
                </div>
              </div>

              {/* Require Technician on Entry Policy */}
              <div className={`p-4 rounded-2xl border transition-all ${
                requireTechnicianOnEntry 
                  ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800' 
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="require_technician_toggle"
                    checked={requireTechnicianOnEntry}
                    onChange={(e) => setRequireTechnicianOnEntry(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                  />
                  <label htmlFor="require_technician_toggle" className="cursor-pointer space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        Exigir Técnico na Entrada
                      </span>
                      <Badge className={requireTechnicianOnEntry ? 'bg-emerald-600 text-white text-[9px]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px]'}>
                        {requireTechnicianOnEntry ? 'Obrigatório' : 'Opcional'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {requireTechnicianOnEntry 
                        ? 'Obriga seleção do técnico no momento de abrir a OS.' 
                        : 'Permite abrir sem técnico para assumir na bancada.'}
                    </p>
                  </label>
                </div>
              </div>
            </div>

            {/* Grupos de Usuários que aparecem como Técnicos Responsáveis */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-emerald-600" />
                    <span>Grupos de Usuários Elegíveis como &ldquo;Técnicos Responsáveis&rdquo;</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Defina quais grupos de usuários aparecerão na seleção de técnico da comanda e da bancada técnica.
                  </p>
                </div>
                <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold w-fit">
                  {technicianGroupIds.length} grupo(s) selecionado(s)
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {permissionGroups.map(group => {
                  const isSelected = technicianGroupIds.includes(group.id);
                  const membersInGroup = users.filter(u => 
                    (u.group_id === group.id || (!u.group_id && (u.role === group.default_role || (group.id === 'default-admin-group' && u.role === 'SUPER_ADMIN')))) && u.is_active
                  );

                  return (
                    <div
                      key={group.id}
                      onClick={() => toggleTechnicianGroup(group.id)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 ring-2 ring-emerald-500/20'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}} 
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-xs text-slate-900 dark:text-slate-100 block truncate">
                            {group.name}
                          </span>
                          <span className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                            {group.description || `Função padrão: ${group.default_role}`}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/50 dark:border-slate-800/60 text-[10px]">
                        <span className="text-slate-500 font-medium">
                          {membersInGroup.length} usuário(s) ativo(s)
                        </span>
                        <Badge className={isSelected ? 'bg-emerald-600 text-white text-[9px]' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[9px]'}>
                          {isSelected ? 'Elegível' : 'Não Listado'}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Dynamic Preview of Eligible Technicians */}
              {(() => {
                const eligibleUsers = users.filter(u => {
                  if (!u.is_active) return false;
                  if (u.group_id && technicianGroupIds.includes(u.group_id)) return true;
                  if (technicianGroupIds.includes('default-tech-group') && u.role === 'TECNICO') return true;
                  if (technicianGroupIds.includes('default-admin-group') && (u.role === 'ADMINISTRADOR' || u.role === 'SUPER_ADMIN')) return true;
                  if (technicianGroupIds.includes('default-atendente-group') && u.role === 'ATENDENTE') return true;
                  return false;
                });

                return (
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Usuários que aparecerão como Técnicos Responsáveis:</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {eligibleUsers.length} profissional(is)
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {eligibleUsers.map(u => (
                        <span
                          key={u.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                          {u.full_name}
                          <span className="text-[9px] text-emerald-600/80 dark:text-emerald-400/80 font-normal">({getGroupNameForUser(u)})</span>
                        </span>
                      ))}
                      {eligibleUsers.length === 0 && (
                        <span className="text-[11px] text-amber-600 dark:text-amber-400 italic">
                          Nenhum usuário ativo pertence aos grupos marcados.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* SKU / Código Interno Configuration Section */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-emerald-600" />
                    <span>Código Interno / SKU dos Produtos & Equipamentos</span>
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Defina se os códigos de identificação serão gerados de forma manual ou automática incremental.
                  </p>
                </div>

                <Badge className={skuMode === 'AUTO_INCREMENT' ? 'bg-emerald-600 text-white text-[10px]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px]'}>
                  {skuMode === 'AUTO_INCREMENT' ? 'Automático Incremental' : 'Manual'}
                </Badge>
              </div>

              <div className="space-y-3">
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">
                    <input
                      type="radio"
                      name="sku_mode"
                      value="MANUAL"
                      checked={skuMode === 'MANUAL'}
                      onChange={() => setSkuMode('MANUAL')}
                      className="text-emerald-600"
                    />
                    <span>Manual (Digitado livremente no cadastro)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">
                    <input
                      type="radio"
                      name="sku_mode"
                      value="AUTO_INCREMENT"
                      checked={skuMode === 'AUTO_INCREMENT'}
                      onChange={() => setSkuMode('AUTO_INCREMENT')}
                      className="text-emerald-600"
                    />
                    <span>Automático Incremental (Gerado pelo sistema)</span>
                  </label>
                </div>

                {skuMode === 'AUTO_INCREMENT' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-200/60 dark:border-slate-800 animate-in fade-in-0">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Prefixo do Código (Opcional)
                      </label>
                      <Input
                        value={skuPrefix}
                        onChange={e => setSkuPrefix(e.target.value)}
                        placeholder="Ex: MOD-, SKU-, PROD-"
                        className="text-xs rounded-xl font-mono uppercase"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Padrão Inicial / Número
                      </label>
                      <Input
                        type="number"
                        min="1"
                        value={skuStartNumber}
                        onChange={e => setSkuStartNumber(e.target.value)}
                        placeholder="Ex: 1 ou 1001"
                        className="text-xs rounded-xl font-mono font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Formato com Zeros à Esquerda
                      </label>
                      <Select
                        value={skuDigits}
                        onChange={e => setSkuDigits(e.target.value)}
                        className="text-xs rounded-xl"
                      >
                        <option value="3">3 Dígitos (001)</option>
                        <option value="4">4 Dígitos (0001)</option>
                        <option value="5">5 Dígitos (00001)</option>
                        <option value="6">6 Dígitos (000001)</option>
                      </Select>
                    </div>

                    <div className="sm:col-span-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between text-xs">
                      <span className="text-emerald-800 dark:text-emerald-300 font-medium">
                        Exemplo do próximo código gerado:
                      </span>
                      <span className="font-mono font-black text-emerald-700 dark:text-emerald-300 text-sm">
                        {skuPrefix}{String(parseInt(skuStartNumber, 10) || 1).padStart(parseInt(skuDigits, 10) || 4, '0')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modo de Exibição dos Produtos / Itens nas Telas */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-emerald-600" />
                    <span>Exibição dos Itens / Produtos nas Telas do Sistema</span>
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Escolha se as listagens de recepção, bancada Kanban e comandas devem mostrar a descrição básica ou completa.
                  </p>
                </div>

                <Badge className={itemDescriptionDisplayMode === 'FULL' ? 'bg-emerald-600 text-white text-[10px]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px]'}>
                  {itemDescriptionDisplayMode === 'FULL' ? 'Descrição Completa' : 'Descrição Básica'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  itemDescriptionDisplayMode === 'BASIC'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="item_description_display_mode"
                    value="BASIC"
                    checked={itemDescriptionDisplayMode === 'BASIC'}
                    onChange={() => setItemDescriptionDisplayMode('BASIC')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Descrição Básica (Padrão)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Exibe apenas o nome principal do modelo cadastrado.
                    </p>
                    <div className="pt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                      Ex: HP 664
                    </div>
                  </div>
                </label>

                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  itemDescriptionDisplayMode === 'FULL'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="item_description_display_mode"
                    value="FULL"
                    checked={itemDescriptionDisplayMode === 'FULL'}
                    onChange={() => setItemDescriptionDisplayMode('FULL')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Descrição Completa
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Exibe o nome do modelo concatenado com os opcionais técnicos e especificações.
                    </p>
                    <div className="pt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                      Ex: HP 664 Tricolor Versão XL (Alta Capacidade) 32ml
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {/* Caixa Universal & Controle Financeiro por Operador */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Banknote className="w-4 h-4 text-emerald-600" />
                    <span>Caixa Universal & Controle por Operador</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Adapte o Frente de Caixa para lojas pequenas com 1 gaveta compartilhada entre vários atendentes ou para equipes com um caixa individual por operador.
                  </p>
                </div>
                <Badge className="bg-emerald-600 text-white text-[10px] w-fit">
                  {cashRegisterMode === 'SHARED' ? 'Caixa Único Compartilhado' : 'Caixa Por Operador'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  cashRegisterMode === 'SHARED'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="cash_register_mode"
                    value="SHARED"
                    checked={cashRegisterMode === 'SHARED'}
                    onChange={() => setCashRegisterMode('SHARED')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Caixa Único Compartilhado (Ideal Empresas Pequenas)
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Toda a equipe usa 1 único caixa/gaveta aberta ao mesmo tempo, porém cada recebimento, sangria ou suprimento fica carimbado com o usuário responsável (Prestação de Contas por Operador).
                    </p>
                  </div>
                </label>

                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  cashRegisterMode === 'PER_OPERATOR'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="cash_register_mode"
                    value="PER_OPERATOR"
                    checked={cashRegisterMode === 'PER_OPERATOR'}
                    onChange={() => setCashRegisterMode('PER_OPERATOR')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Caixa Individual por Operador (Gavetas Separadas)
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Cada atendente abre, opera e fecha seu próprio caixa simultaneamente, separando os turnos e gavetas de cada operador.
                    </p>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Política quando receber pagamento em OS com caixa fechado
                  </label>
                  <Select
                    value={cashRegisterPolicy}
                    onChange={e => setCashRegisterPolicy(e.target.value as 'AUTO_OPEN' | 'REQUIRE_OPEN' | 'OPTIONAL' | 'DISABLED')}
                    className="text-xs rounded-xl"
                  >
                    <option value="AUTO_OPEN">Abertura Automática — Abre o caixa automaticamente para não perder nenhum lançamento (Recomendado)</option>
                    <option value="REQUIRE_OPEN">Exigir Caixa Aberto — Bloqueia recebimentos enquanto o caixa não for aberto</option>
                    <option value="OPTIONAL">Opcional — Registra apenas no financeiro da OS sem exigir turno de caixa</option>
                    <option value="DISABLED">Desativado — Não usar Frente de Caixa (oculta o menu e mantém apenas OS e Relatórios)</option>
                  </Select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Fundo de Troco Padrão (R$)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={defaultCashRegisterFloat}
                    onChange={e => setDefaultCashRegisterFloat(e.target.value)}
                    placeholder="0.00"
                    disabled={cashRegisterPolicy === 'DISABLED'}
                    className="text-xs rounded-xl font-mono font-bold disabled:opacity-50"
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 cursor-pointer hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors">
                <input
                  type="checkbox"
                  checked={externalPaymentMode}
                  onChange={e => {
                    const checked = e.target.checked;
                    setExternalPaymentMode(checked);
                    if (checked) {
                      setCashRegisterPolicy('DISABLED');
                    }
                  }}
                  className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <div className="space-y-0.5">
                  <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                    Modo Somente Operacional (Recebimento em Outro Sistema / PDV)
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Indicado para empresas que controlam apenas recargas/serviços no AgilOS e recebem o pagamento em outro PDV/sistema. Permite dar baixa e entrega da OS confirmando apenas o recebedor, sem exigir PIX/Dinheiro no AgilOS. Ao ativar, a política do Frente de Caixa muda automaticamente para Desativado (você pode ajustar acima se desejar).
                  </p>
                </div>
              </label>

              {externalPaymentMode && (
                <div className="space-y-3 ml-3">
                  <label className="flex items-start gap-3 p-3 rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/25 cursor-pointer hover:border-sky-400 transition-colors">
                    <input
                      type="checkbox"
                      checked={requireNfceOnExternalDelivery}
                      onChange={e => setRequireNfceOnExternalDelivery(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
                    />
                    <div className="space-y-0.5">
                      <div className="font-bold text-xs text-sky-950 dark:text-sky-100">
                        Tornar obrigatório o preenchimento do Número da NFC-e na baixa da OS
                      </div>
                      <p className="text-[11px] text-sky-800/80 dark:text-sky-300/80 leading-relaxed">
                        Quando marcado, ordens com valor maior que R$ 0,00 baixadas em outro PDV exigem informar o número da NFC-e antes de finalizar. Quando desmarcado, o campo continua disponível na tela de baixa como opcional.
                      </p>
                    </div>
                  </label>

                  <div className="p-3 rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/25 space-y-2">
                    <div>
                      <label className="font-bold text-xs text-sky-950 dark:text-sky-100 block">
                        Anotar Forma de Pagamento na Baixa Externa (para Relatórios)
                      </label>
                      <p className="text-[11px] text-sky-800/80 dark:text-sky-300/80 leading-relaxed mt-0.5">
                        Permite registrar a forma de pagamento (PIX, Dinheiro, Cartão ou pagamento dividido) apenas para alimentar o resumo dos Relatórios Financeiros, sem abrir ou movimentar o Frente de Caixa do AgilOS.
                      </p>
                    </div>
                    <Select
                      value={externalPaymentMethodMode}
                      onChange={e => setExternalPaymentMethodMode(e.target.value as ExternalPaymentMethodMode)}
                      className="text-xs rounded-xl bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-800 font-semibold"
                    >
                      <option value="NONE">Não solicitar — Baixa rápida somente operacional (padrão)</option>
                      <option value="OPTIONAL">Opcional — Permitir marcar a forma de pagamento (PIX, Dinheiro, Cartão ou dividido)</option>
                      <option value="REQUIRED">Obrigatório — Exigir informar a forma de pagamento na baixa externa</option>
                    </Select>
                  </div>
                </div>
              )}

              {externalPaymentMode && cashRegisterPolicy !== 'DISABLED' && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-amber-300 bg-amber-50/80 dark:border-amber-700/60 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200">
                  <span>
                    O <strong>Modo Somente Operacional</strong> já impede aberturas automáticas de caixa em OS e devoluções. Para também ocultar o menu <strong>Frente de Caixa</strong>, altere a política do caixa para <strong>Desativado</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => setCashRegisterPolicy('DISABLED')}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition-colors"
                  >
                    Alterar para Desativado
                  </button>
                </div>
              )}
            </div>

            {/* Troca e Ajuste de Serviços na Bancada & OS */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-emerald-600" />
                    <span>Troca e Ajuste de Serviços na Bancada & OS</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Escolha como o cupom/comanda e o rastreio exibem quando um técnico troca ou cancela um serviço (ex.: entrou Recarga mas já estava cheio → vira Verificação).
                  </p>
                </div>
                <Badge className="bg-emerald-600 text-white text-[10px] w-fit">
                  {serviceChangeMode === 'KEEP_CANCELLED' ? 'Manter Histórico Cancelado' : 'Substituição Direta'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  serviceChangeMode === 'REPLACE'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="service_change_mode"
                    value="REPLACE"
                    checked={serviceChangeMode === 'REPLACE'}
                    onChange={() => setServiceChangeMode('REPLACE')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Substituir Diretamente (Padrão)
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      O cupom e o rastreio do cliente mostram apenas o serviço final realizado (ex.: Verificação). Toda troca anterior fica registrada nos Logs de Auditoria.
                    </p>
                  </div>
                </label>

                <label className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  serviceChangeMode === 'KEEP_CANCELLED'
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-500 ring-2 ring-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}>
                  <input
                    type="radio"
                    name="service_change_mode"
                    value="KEEP_CANCELLED"
                    checked={serviceChangeMode === 'KEEP_CANCELLED'}
                    onChange={() => setServiceChangeMode('KEEP_CANCELLED')}
                    className="mt-1 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Manter Serviço Anterior como Cancelado (R$ 0,00)
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Mantém o serviço original riscado como <strong>(CANCELADO — R$ 0,00)</strong> e adiciona o novo serviço abaixo para transparência total no cupom e rastreio.
                    </p>
                  </div>
                </label>
              </div>

              <label className="flex items-start gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={waiveVerificationIfRefilled}
                  onChange={e => setWaiveVerificationIfRefilled(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <strong>Isentar/substituir Verificação automaticamente ao adicionar Recarga:</strong> quando o item entra apenas para Verificação e o técnico adiciona Recarga, substitui a verificação cobrando apenas a recarga.
                </span>
              </label>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                💡 Para liberar ou bloquear qual técnico pode trocar serviços na bancada, acesse a aba <strong>Equipe &amp; Usuários → Permissões → Alterar / Trocar Serviços de Itens na OS &amp; Bancada</strong>.
              </p>
            </div>

            {/* Filtros Padrão ao Abrir as Telas (Data e Status) */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Filter className="w-4 h-4 text-emerald-600" />
                    <span>Filtros Padrão ao Abrir as Telas (Data e Status)</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Escolha com qual filtro de status e período cada tela abre por padrão para toda a empresa. Cada usuário também pode salvar sua preferência pessoal diretamente em cada tela pelo botão <strong>Salvar como meu padrão</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDefaultScreenFilters(DEFAULT_SCREEN_FILTERS)}
                  className="text-[11px] font-bold text-slate-500 hover:text-emerald-600 shrink-0 underline"
                >
                  Restaurar padrão do sistema
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* Visão Geral (Dashboard) */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                  <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Visão Geral (Dashboard)</span>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Status inicial dos itens
                    </label>
                    <Select
                      value={defaultScreenFilters.dashboard.status}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          dashboard: {
                            ...prev.dashboard,
                            status: e.target.value as DashboardStatusFilter
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {DASHBOARD_STATUS_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Período inicial
                    </label>
                    <Select
                      value={defaultScreenFilters.dashboard.datePreset}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          dashboard: {
                            ...prev.dashboard,
                            datePreset: e.target.value as ShortDatePreset
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {SHORT_DATE_PRESET_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* Entradas / Ordens de Serviço */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                  <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Entradas &amp; Ordens de Serviço</span>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Status inicial das OS
                    </label>
                    <Select
                      value={defaultScreenFilters.entradas.status}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          entradas: {
                            ...prev.entradas,
                            status: e.target.value as EntriesStatusFilter
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {ENTRIES_STATUS_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Filtrar período por
                    </label>
                    <Select
                      value={defaultScreenFilters.entradas.dateField}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          entradas: {
                            ...prev.entradas,
                            dateField: e.target.value as EntriesDateField
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {ENTRIES_DATE_FIELD_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Período inicial
                    </label>
                    <Select
                      value={defaultScreenFilters.entradas.datePreset}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          entradas: {
                            ...prev.entradas,
                            datePreset: e.target.value as ShortDatePreset
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {SHORT_DATE_PRESET_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* Relatórios Financeiros */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                  <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Relatórios Financeiros</span>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Período inicial
                    </label>
                    <Select
                      value={defaultScreenFilters.relatorios.datePreset}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          relatorios: {
                            ...prev.relatorios,
                            datePreset: e.target.value as ReportsDatePreset
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {REPORTS_DATE_PRESET_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Status operacional padrão
                    </label>
                    <Select
                      value={defaultScreenFilters.relatorios.operationalStatus}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          relatorios: {
                            ...prev.relatorios,
                            operationalStatus: e.target.value as ReportsOperationalStatusFilter
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {REPORTS_OPERATIONAL_STATUS_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                      Status de pagamento padrão
                    </label>
                    <Select
                      value={defaultScreenFilters.relatorios.paymentStatus}
                      onChange={e =>
                        setDefaultScreenFilters(prev => ({
                          ...prev,
                          relatorios: {
                            ...prev.relatorios,
                            paymentStatus: e.target.value as ReportsPaymentStatusFilter
                          }
                        }))
                      }
                      className="text-xs rounded-xl"
                    >
                      {REPORTS_PAYMENT_STATUS_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs text-white gap-1.5 rounded-xl h-9 shadow-xs">
                <Check className="w-4 h-4" />
                <span>Salvar Regras Operacionais</span>
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 5: CONFIGURAÇÕES DEDICADAS DE IMPRESSÃO & COMANDAS TÉRMICAS */}
      {activeTab === 'impressao' && hasPermission('manage_company') && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Printer className="w-5 h-5 text-emerald-600" />
                  <span>Central de Configurações de Impressão & Comandas Térmicas</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure a quantidade de vias (1 via / 2 vias), disparos automáticos, largura de bobina e seções personalizadas com preview em tempo real.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Link href="/impressao">
                  <Button variant="outline" size="sm" className="text-xs font-bold gap-1.5 rounded-xl h-9">
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir Emissor de Comandas</span>
                  </Button>
                </Link>
              </div>
            </div>

            {printSaveSuccess && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-800 dark:text-emerald-200 text-xs font-semibold animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Configurações de impressão salvas e aplicadas a todo o sistema!</span>
              </div>
            )}

            {/* Two-Column Studio Layout: Settings Form on Left, Live Mockup on Right */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 items-start">
              {/* LEFT COLUMN: Controls & Preferences (7 Cols) */}
              <form onSubmit={handleSavePrinting} className="lg:col-span-7 space-y-5">
                {/* 0. Impressora Padrão & Impressão Direta Sem Ctrl+P */}
                <DirectPrintSettingsCard
                  settings={settings}
                  printerPaperWidth={printerPaperWidth}
                  printDispatchMode={printDispatchMode}
                  onChangePrintDispatchMode={setPrintDispatchMode}
                  directPrintOnButtonClick={directPrintOnButtonClick}
                  onChangeDirectPrintOnButtonClick={setDirectPrintOnButtonClick}
                  allowPerTerminalPrinter={allowPerTerminalPrinter}
                  onChangeAllowPerTerminalPrinter={setAllowPerTerminalPrinter}
                  defaultPrinterMode={defaultPrinterMode}
                  onChangeDefaultPrinterMode={setDefaultPrinterMode}
                  defaultPrinterName={defaultPrinterName}
                  onChangeDefaultPrinterName={setDefaultPrinterName}
                  defaultPrinterHost={defaultPrinterHost}
                  onChangeDefaultPrinterHost={setDefaultPrinterHost}
                  defaultPrinterPort={defaultPrinterPort}
                  onChangeDefaultPrinterPort={setDefaultPrinterPort}
                  printerAutoCut={printerAutoCut}
                  onChangePrinterAutoCut={setPrinterAutoCut}
                />

                {/* 1. Formato da Bobina & Tipografia */}
                <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Sliders className="w-4 h-4 text-emerald-600" />
                    <span>1. Formato do Papel & Tipografia</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Largura da Bobina Térmica
                      </label>
                      <Select 
                        value={printerPaperWidth} 
                        onChange={e => setPrinterPaperWidth(e.target.value as any)} 
                        className="text-xs rounded-xl font-bold"
                      >
                        <option value="80mm">80 mm (Padrão Comercial)</option>
                        <option value="58mm">58 mm (Bobina Compacta)</option>
                      </Select>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Predefinição de Fonte (Rápido)
                      </label>
                      <Select 
                        value={printerFontSize} 
                        onChange={e => {
                          const next = e.target.value as 'compact' | 'normal' | 'large';
                          setPrinterFontSize(next);
                          const px = next === 'compact' ? 9 : next === 'large' ? 13 : 11;
                          setReceiptStyle(prev => ({ ...prev, font_size_px: px }));
                        }} 
                        className="text-xs rounded-xl"
                      >
                        <option value="compact">Pequena (9px - Econômica)</option>
                        <option value="normal">Média (11px - Padrão)</option>
                        <option value="large">Grande (13px - Alta Legibilidade)</option>
                      </Select>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Predefinição de Densidade
                      </label>
                      <Select 
                        value={printerDensity} 
                        onChange={e => {
                          const next = e.target.value as 'compact' | 'normal';
                          setPrinterDensity(next);
                          const lh = next === 'compact' ? 1.2 : 1.35;
                          setReceiptStyle(prev => ({ ...prev, line_height: lh }));
                        }} 
                        className="text-xs rounded-xl"
                      >
                        <option value="normal">Normal (Espaçado)</option>
                        <option value="compact">Compacta (Economizar Papel)</option>
                      </Select>
                    </div>
                  </div>
                </div>

                {/* 2. Quantidade de Vias & Automações de Disparo */}
                <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Scissors className="w-4 h-4 text-emerald-600" />
                    <span>2. Quantidade de Vias & Automação de Disparo</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Vias na Entrada */}
                    <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Vias na Entrada / Abertura da OS
                        </label>
                        <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                          {printEntryCopies} via(s)
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        {printEntryCopies === 2 
                          ? 'Imprime 2 vias destacáveis: 1ª Via para a Empresa/Bancada + 2ª Via para o Cliente.' 
                          : 'Imprime 1 via única entregue ao cliente.'}
                      </p>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPrintEntryCopies(1)}
                          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold border transition-all ${
                            printEntryCopies === 1
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          1 Via (Única)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintEntryCopies(2)}
                          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold border transition-all ${
                            printEntryCopies === 2
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          2 Vias (Loja + Cliente)
                        </button>
                      </div>
                    </div>

                    {/* Vias na Finalização / Entrega */}
                    <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Vias na Finalização / Baixa & Entrega
                        </label>
                        <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                          {printDeliveryCopies === 0 ? 'Desativado' : `${printDeliveryCopies} via(s)`}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        {printDeliveryCopies === 2 
                          ? 'Imprime 2 vias: 1ª Via Empresa (Termo de retirada assinado) + 2ª Via Recibo do Cliente.' 
                          : printDeliveryCopies === 1 
                            ? 'Imprime 1 via de comprovante de quitação para o cliente.' 
                            : 'Não emite comprovante impresso automático na baixa.'}
                      </p>
                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setPrintDeliveryCopies(0)}
                          className={`flex-1 py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                            printDeliveryCopies === 0
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          Não Imprimir
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintDeliveryCopies(1)}
                          className={`flex-1 py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                            printDeliveryCopies === 1
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          1 Via (Recibo)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintDeliveryCopies(2)}
                          className={`flex-1 py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                            printDeliveryCopies === 2
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          2 Vias
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Disparos Automáticos Checkboxes */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <input
                        type="checkbox"
                        checked={autoPrintOnEntry}
                        onChange={e => setAutoPrintOnEntry(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <div>
                        <span className="text-slate-900 dark:text-slate-100">
                          {printDispatchMode === 'HUB_DIRECT'
                            ? 'Imprimir automaticamente ao gerar nova OS no Balcão (Direto / Sem Ctrl+P)'
                            : 'Disparar janela de impressão imediatamente ao gerar nova OS no Balcão'}
                        </span>
                        <p className="text-[10px] text-slate-400 font-normal">
                          {printDispatchMode === 'HUB_DIRECT'
                            ? 'Envia a comanda direto para a impressora configurada assim que finalizar a entrada (com fallback para navegador se o Hub estiver offline).'
                            : 'Abre o diálogo de impressão do navegador assim que a comanda for criada.'}
                        </p>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/60">
                      <input
                        type="checkbox"
                        checked={autoPrintOnDelivery}
                        onChange={e => setAutoPrintOnDelivery(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <div>
                        <span className="text-slate-900 dark:text-slate-100">
                          {printDispatchMode === 'HUB_DIRECT'
                            ? 'Imprimir automaticamente na Finalização & Baixa (Direto / Sem Ctrl+P)'
                            : 'Disparar janela de impressão automaticamente na Finalização & Baixa'}
                        </span>
                        <p className="text-[10px] text-slate-400 font-normal">
                          {printDispatchMode === 'HUB_DIRECT'
                            ? 'Envia o comprovante direto para a impressora configurada ao confirmar o pagamento e entrega.'
                            : 'Abre o diálogo de impressão do comprovante ao confirmar o pagamento e entrega.'}
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* 3. Estúdio Refinado de Layout, Tipografia, Margens & Campos por Via */}
                <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                        <span>3. Estúdio Avançado do Cupom (Campos, Ordem, Fonte &amp; Margens)</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Escolha os campos, defina o tamanho da fonte de cada elemento (px) e arraste tanto na vertical quanto para as laterais (lado a lado) aqui ou direto na pré-visualização.
                      </p>
                    </div>
                  </div>

                  <ReceiptLayoutEditor
                    activeCopyTab={activeCopyTab}
                    onChangeCopyTab={setActiveCopyTab}
                    copy1Config={copy1Config}
                    copy2Config={copy2Config}
                    onChangeCopyConfig={(copyNum, updater) => {
                      if (copyNum === 1) {
                        setCopy1Config(updater);
                      } else {
                        setCopy2Config(updater);
                      }
                    }}
                    receiptStyle={receiptStyle}
                    onChangeReceiptStyle={setReceiptStyle}
                    selectedElementId={selectedElementId}
                    onSelectElement={setSelectedElementId}
                    countActiveCopyFields={countActiveCopyFields}
                    toast={toast}
                  />
                </div>

                {/* 4. Textos Personalizados de Cabeçalho & Rodapé */}
                <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-emerald-600" />
                    <span>4. Textos e Termos Institucionais Personalizados</span>
                  </h4>

                  <div className="space-y-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Slogan / Mensagem de Cabeçalho
                      </label>
                      <Input
                        value={receiptHeader}
                        onChange={e => setReceiptHeader(e.target.value)}
                        placeholder="Ex: Especialistas em Manutenção, Informática e Recargas"
                        className="text-xs rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Termos de Rodapé na Entrada (Garantia Legal & Prazos)
                      </label>
                      <textarea
                        rows={2}
                        value={receiptFooter}
                        onChange={e => setReceiptFooter(e.target.value)}
                        placeholder="Ex: Garantia legal de 90 dias conforme Art. 26 do CDC. Equipamentos não retirados em 90 dias estarão sujeitos a taxa de guarda."
                        className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 resize-none focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                        Termos de Rodapé na Entrega / Baixa (Quitação & Recebimento)
                      </label>
                      <textarea
                        rows={2}
                        value={receiptDeliveryFooter}
                        onChange={e => setReceiptDeliveryFooter(e.target.value)}
                        placeholder="Ex: Declaro que retirei o equipamento testado, conferido e em perfeitas condições de funcionamento."
                        className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 resize-none focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <Button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs text-white gap-2 rounded-xl h-10 px-5 shadow-md shadow-emerald-600/20"
                  >
                    <Check className="w-4 h-4" />
                    <span>Salvar Configurações de Impressão</span>
                  </Button>
                </div>
              </form>

              {/* RIGHT COLUMN: Live Interactive Thermal Preview Studio (5 Cols) */}
              <div className="lg:col-span-5 space-y-3 lg:sticky lg:top-2 lg:self-start">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-purple-600" />
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Pré-visualização Térmica em Tempo Real
                    </h4>
                  </div>

                  {/* Preview Mode Switcher */}
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-[10px]">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('entrada')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-all ${
                        previewTab === 'entrada'
                          ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Entrada (OS)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('entrega')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-all ${
                        previewTab === 'entrega'
                          ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Entrega (Baixa)
                    </button>
                  </div>
                </div>

                {/* Thermal Preview Paper Container */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 px-1">
                    <span>Arraste campos p/ cima/baixo ou laterais (lado a lado) • Clique p/ editar</span>
                    <button
                      type="button"
                      onClick={() => setShowMarginGuides(prev => !prev)}
                      className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      {showMarginGuides ? 'Ocultar Guias de Margem' : 'Mostrar Guias de Margem'}
                    </button>
                  </div>

                  <div className="bg-slate-100 dark:bg-slate-950/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 max-h-[720px] lg:max-h-[calc(100vh-190px)] overflow-y-auto flex flex-col items-center shadow-inner">
                    {/* Paper Strip with real mm margins */}
                    <div
                      style={{
                        width: printerPaperWidth === '58mm' ? '58mm' : '80mm',
                        minWidth: printerPaperWidth === '58mm' ? '220px' : '300px',
                        maxWidth: '100%',
                        fontFamily: getReceiptFontCss(receiptStyle.font_family),
                        fontSize: `${receiptStyle.font_size_px}px`,
                        lineHeight: receiptStyle.line_height,
                        paddingTop: `${receiptStyle.margin_top_mm}mm`,
                        paddingBottom: `${receiptStyle.margin_bottom_mm}mm`,
                        paddingLeft: `${receiptStyle.margin_left_mm}mm`,
                        paddingRight: `${receiptStyle.margin_right_mm}mm`
                      }}
                      className="bg-white text-black shadow-2xl border border-slate-300 rounded-sm relative"
                    >
                      <div
                        className={
                          showMarginGuides
                            ? 'border border-dashed border-sky-300/80 rounded-[1px]'
                            : ''
                        }
                      >
                        {(() => {
                          const demoOrder = buildDemoReceiptOrder(currentCompany.id);
                          const demoCompany: Company = {
                            ...currentCompany,
                            trade_name: tradeName || currentCompany.trade_name || 'AGIL OS',
                            cnpj: cnpj || currentCompany.cnpj,
                            phone: companyPhone || currentCompany.phone,
                            whatsapp: companyWhatsapp || currentCompany.whatsapp,
                            address: companyAddress || currentCompany.address,
                            city: companyCity || currentCompany.city
                          };
                          const previewMode = previewTab === 'entrega' ? 'delivery' : 'entry';
                          const shouldShowSecondCopy =
                            (previewTab === 'entrada' ? printEntryCopies === 2 : printDeliveryCopies === 2) ||
                            activeCopyTab === 2;

                          return (
                            <>
                              <ReceiptCopyRenderer
                                copyNumber={1}
                                cfg={copy1Config}
                                mode={previewMode}
                                order={demoOrder}
                                company={demoCompany}
                                settings={settings}
                                styleConfig={receiptStyle}
                                qrCodeDataUrl={previewQrUrl}
                                receiptHeader={receiptHeader}
                                receiptFooter={receiptFooter}
                                receiptDeliveryFooter={receiptDeliveryFooter}
                                interactiveReorder={activeCopyTab === 1}
                                selectedElementId={activeCopyTab === 1 ? selectedElementId : null}
                                onSelectElement={(elId) => {
                                  setActiveCopyTab(1);
                                  setSelectedElementId(elId);
                                }}
                                onDropElement={(fromId, targetRowId, placement) => {
                                  setCopy1Config(prev => {
                                    const nextRows = moveElementToRow(
                                      resolveReceiptLayoutRows(prev),
                                      fromId,
                                      targetRowId,
                                      placement
                                    );
                                    return syncLegacyFlagsFromLayoutRows(prev, nextRows);
                                  });
                                }}
                                onResizeAdjacentElements={(rowId, leftId, rightId, newLeftPct) => {
                                  setCopy1Config(prev => {
                                    const nextRows = resizeAdjacentRowElements(
                                      resolveReceiptLayoutRows(prev),
                                      rowId,
                                      leftId,
                                      rightId,
                                      newLeftPct
                                    );
                                    return syncLegacyFlagsFromLayoutRows(prev, nextRows);
                                  });
                                }}
                              />

                              {shouldShowSecondCopy && (
                                <div className="my-4 pt-3 border-t-2 border-dashed border-slate-400 relative text-center">
                                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[8px] font-bold font-sans uppercase tracking-wider mb-3">
                                    <Scissors className="w-3 h-3" />
                                    <span>DESTACAR AQUI / CORTE DA BOBINA</span>
                                  </div>
                                  <div className="text-left">
                                    <ReceiptCopyRenderer
                                      copyNumber={2}
                                      cfg={copy2Config}
                                      mode={previewMode}
                                      order={demoOrder}
                                      company={demoCompany}
                                      settings={settings}
                                      styleConfig={receiptStyle}
                                      qrCodeDataUrl={previewQrUrl}
                                      receiptHeader={receiptHeader}
                                      receiptFooter={receiptFooter}
                                      receiptDeliveryFooter={receiptDeliveryFooter}
                                      interactiveReorder={activeCopyTab === 2}
                                      selectedElementId={activeCopyTab === 2 ? selectedElementId : null}
                                      onSelectElement={(elId) => {
                                        setActiveCopyTab(2);
                                        setSelectedElementId(elId);
                                      }}
                                      onDropElement={(fromId, targetRowId, placement) => {
                                        setCopy2Config(prev => {
                                          const nextRows = moveElementToRow(
                                            resolveReceiptLayoutRows(prev),
                                            fromId,
                                            targetRowId,
                                            placement
                                          );
                                          return syncLegacyFlagsFromLayoutRows(prev, nextRows);
                                        });
                                      }}
                                      onResizeAdjacentElements={(rowId, leftId, rightId, newLeftPct) => {
                                        setCopy2Config(prev => {
                                          const nextRows = resizeAdjacentRowElements(
                                            resolveReceiptLayoutRows(prev),
                                            rowId,
                                            leftId,
                                            rightId,
                                            newLeftPct
                                          );
                                          return syncLegacyFlagsFromLayoutRows(prev, nextRows);
                                        });
                                      }}
                                    />
                                  </div>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                  <span>Largura selecionada: <strong>{printerPaperWidth}</strong></span>
                  <Link href="/impressao">
                    <span className="text-emerald-600 hover:underline font-bold">Abrir Emissor Completo →</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: ASSINATURA, PLANO & PAGAMENTO MANUAL VIA PIX */}
      {activeTab === 'assinatura' && (
        <div className="space-y-6">
          {/* Top Banner: Status & Trial Alert */}
          {limits.subscription.status === 'TRIAL' ? (
            <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300 dark:border-amber-700/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-amber-500/20">
                  <Timer className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100">
                      Período de Testes Grátis Ativo
                    </h3>
                    <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300 dark:border-amber-800 text-[10px] font-bold">
                      TRIAL
                    </Badge>
                  </div>
                  {(() => {
                    const trialExpires = limits.subscription.expires_at 
                      ? new Date(limits.subscription.expires_at) 
                      : new Date(new Date(limits.subscription.starts_at || Date.now()).getTime() + 14 * 86400000);
                    const daysRemaining = Math.max(0, Math.ceil((trialExpires.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
                    return (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        Sua degustação completa expira em <strong className="text-slate-900 dark:text-slate-100">{trialExpires.toLocaleDateString('pt-BR')}</strong> (restam <span className="font-bold text-amber-600 dark:text-amber-400">{daysRemaining} dias</span>). Após os testes, mantenha seu acesso fazendo o Pix manual abaixo.
                      </p>
                    );
                  })()}
                </div>
              </div>
              <Button
                onClick={() => {
                  const el = document.getElementById('pix-manual-section');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
                className="bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs shrink-0 shadow-md shadow-amber-500/20"
              >
                Ver Chave Pix para Ativação
              </Button>
            </div>
          ) : (
            <div className="bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent border border-emerald-300 dark:border-emerald-700/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/20">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-slate-900 dark:text-slate-100">
                      {limits.subscription.status === 'EXPIRED' ? 'Assinatura Vencida' : limits.subscription.status === 'PAUSED' ? 'Assinatura Pausada' : 'Assinatura Regular Ativa'}
                    </h3>
                    <Badge className={limits.subscription.status === 'EXPIRED' || limits.subscription.status === 'PAUSED' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-300 text-[10px] font-bold' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 text-[10px] font-bold'}>
                      {limits.subscription.status || 'ATIVO'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Sua empresa está vinculada ao <strong>{limits.plan.name}</strong> ({limits.maxUsers} usuário(s) contratados). Para renovações antecipadas ou upgrades, utilize a chave Pix abaixo.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Current Plan Overview Card & Manual Pix Section */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm flex flex-col justify-between space-y-5">
              <div>
                <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                  Plano Atual Contratado
                </span>
                <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-3">
                  {limits.plan.name}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {limits.plan.description || 'Sistema completo de gestão para assistência técnica e recargas'}
                </p>

                <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-black text-slate-900 dark:text-slate-100">
                      {limits.finalMonthlyPrice === 0 ? 'Gratuito' : formatCurrency(limits.finalMonthlyPrice)}
                    </span>
                    {limits.finalMonthlyPrice > 0 && (
                      <span className="text-xs font-semibold text-slate-500">/mês</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Cobrança mensal avulsa ou manual via Pix
                  </p>
                </div>

                <div className="mt-4 space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Usuários permitidos:</span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {limits.maxUsers} colaboradores{limits.extraUsers > 0 ? ` (+${limits.extraUsers} extras)` : ''}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Usuários ativos / livres:</span>
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {limits.usedUsers} ativos • {limits.availableUsers} vaga(s)
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Adicional por usuário:</span>
                    <strong className="text-slate-900 dark:text-slate-100">{formatCurrency(limits.extraUserPrice)}/mês</strong>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Ciclo / Vencimento:</span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {limits.subscription.billing_cycle === 'ANNUAL' ? 'Anual' : limits.subscription.billing_cycle === 'CUSTOM' ? 'Custom' : 'Mensal'}
                      {limits.subscription.expires_at ? ` • ${new Date(limits.subscription.expires_at).toLocaleDateString('pt-BR')}` : ''}
                    </strong>
                  </div>
                </div>

                {/* Live Modules Breakdown */}
                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Módulos Liberados no Seu Plano ({SYSTEM_MODULES.filter(m => AppStore.isModuleEnabledForTenant(currentCompany.id, m.key)).length}/{SYSTEM_MODULES.length})
                  </p>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {SYSTEM_MODULES.map(mod => {
                      const enabled = AppStore.isModuleEnabledForTenant(currentCompany.id, mod.key);
                      return (
                        <div key={mod.key} className="flex items-center gap-2 text-[11px]">
                          {enabled ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span className={enabled ? 'text-slate-700 dark:text-slate-200 font-medium' : 'text-slate-400 line-through'}>
                            {mod.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] text-slate-500 italic">
                  Precisa de mais colaboradores ou novos módulos? Compare os planos disponíveis abaixo.
                </p>
              </div>
            </div>

            {/* Manual Pix Payment Section */}
            <div id="pix-manual-section" className="lg:col-span-2 bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
              <div className="flex items-start justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center font-black text-xs">
                      PIX
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Pagamento & Renovação Manual via Pix
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Sem intermediários ou taxas de cartão. Faça o Pix e envie o comprovante diretamente ao nosso financeiro para liberação imediata.
                  </p>
                </div>
                <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-mono">
                  Validação em até 15 min
                </Badge>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                {/* QR Code and Copy Key */}
                <div className="flex flex-col items-center text-center p-4 bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs mb-3">
                    {pixQrUrl ? (
                      <img src={pixQrUrl} alt="QR Code Pix Supreme Recargas" className="w-36 h-36 mx-auto" />
                    ) : (
                      <div className="w-36 h-36 flex items-center justify-center bg-slate-100 text-slate-400 text-xs">
                        Gerando QR...
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-2">
                    Abra o app do seu banco e escaneie o QR Code
                  </p>

                  <div className="w-full space-y-1.5 text-left">
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Chave Pix (E-mail)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Input
                        readOnly
                        value={platformSettings.pix_key || 'pix@supremeapps.com.br'}
                        className="text-xs font-mono bg-white dark:bg-slate-950 font-bold h-9 rounded-xl"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleCopyPix}
                        className={`h-9 px-3 rounded-xl font-bold text-xs shrink-0 transition-all ${
                          pixCopied 
                            ? 'bg-emerald-600 text-white' 
                            : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800'
                        }`}
                      >
                        {pixCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 mr-1 text-white" />
                            Copiado!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 mr-1" />
                            Copiar
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Bank Account Info & WhatsApp Action */}
                <div className="space-y-4">
                  <div className="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-4 border border-slate-200/80 dark:border-slate-800 text-xs space-y-2">
                    <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-500" />
                      Dados Bancários do Favorecido
                    </h4>
                    <div className="space-y-1 text-slate-600 dark:text-slate-400 text-[11px]">
                      <p><strong>Titular / Recebedor:</strong> {platformSettings.pix_beneficiary}</p>
                      <p><strong>Praça / Cidade:</strong> {platformSettings.pix_city}</p>
                      <p><strong>E-mail Financeiro:</strong> {platformSettings.support_email}</p>
                      <p className="pt-1 text-slate-900 dark:text-slate-200 font-bold">
                        Valor da Mensalidade: {formatCurrency(limits.finalMonthlyPrice)}
                      </p>
                    </div>
                  </div>

                  <div className="bg-emerald-50 dark:bg-emerald-950/40 rounded-xl p-4 border border-emerald-200 dark:border-emerald-800 space-y-3">
                    <div>
                      <h4 className="font-bold text-emerald-900 dark:text-emerald-200 text-xs">
                        Envie o Comprovante no WhatsApp
                      </h4>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                        Após efetuar o Pix, clique abaixo para abrir nosso canal oficial e enviar o comprovante anexado.
                      </p>
                    </div>

                    {(() => {
                      const waPhone = (platformSettings.support_whatsapp || '5511999999999').replace(/\D/g, '');
                      const msg = `Olá! Sou da empresa *${currentCompany.trade_name}* (CNPJ: ${currentCompany.cnpj || 'Não informado'}).\n\nAcabei de realizar o pagamento manual da mensalidade do plano *${limits.plan.name}* no valor de ${formatCurrency(limits.finalMonthlyPrice)}.\n\nSegue o comprovante em anexo para ativação/renovação do nosso acesso no ${platformSettings.platform_name || 'Agil OS'}!`;
                      const waUrl = `https://wa.me/${waPhone.startsWith('55') ? waPhone : `55${waPhone}`}?text=${encodeURIComponent(msg)}`;
                      return (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-600/20 transition-all"
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>Avisar Pagamento no WhatsApp</span>
                          <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                        </a>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Upgrade Options Comparison (Dynamic from Super Admin / Supabase Plans) */}
          <div className="bg-white dark:bg-[#0e1626] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                Opções de Planos & Upgrade Disponíveis
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Escolha o plano ideal para a escala de atendimento da sua empresa. Valores e módulos sincronizados em tempo real.
              </p>
            </div>

            <div className={cn(
              'grid grid-cols-1 gap-5',
              availablePlans.length === 1 ? 'md:grid-cols-1 max-w-md' : availablePlans.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'
            )}>
              {availablePlans.map((planOption, index) => {
                const isCurrentPlan = planOption.id === limits.plan.id;
                const isPopular = availablePlans.length >= 3 ? index === 1 : planOption.code === 'PROFISSIONAL';
                const planFeatures = Array.isArray(planOption.features) ? planOption.features : [];
                const waRaw = (platformSettings.support_whatsapp || '5511999999999').replace(/\D/g, '');
                const waNum = waRaw.startsWith('55') ? waRaw : `55${waRaw}`;
                const priceLabel = planOption.monthly_price === 0 ? 'Gratuito' : `${formatCurrency(planOption.monthly_price)}/mês`;
                const waUpgradeUrl = `https://wa.me/${waNum}?text=${encodeURIComponent(
                  `Olá! Sou da empresa *${currentCompany.trade_name}* (CNPJ: ${currentCompany.cnpj || 'Não informado'}) e gostaria de migrar para o *${planOption.name}* (${priceLabel}).`
                )}`;

                return (
                  <div
                    key={planOption.id}
                    className={`rounded-xl border p-5 flex flex-col justify-between relative transition-all ${
                      isCurrentPlan
                        ? 'border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20 ring-2 ring-emerald-500/20 shadow-sm'
                        : isPopular
                          ? 'border-emerald-600/30 dark:border-emerald-500/40 bg-slate-50/50 dark:bg-slate-900/50 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    {isPopular && !isCurrentPlan && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                        <span className="bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider px-3 py-0.5 rounded-full shadow-xs">
                          Mais Popular
                        </span>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {planOption.name}
                        </span>
                        {isCurrentPlan && (
                          <Badge className="bg-emerald-500 text-white text-[10px] font-bold">
                            SEU PLANO
                          </Badge>
                        )}
                      </div>

                      <div className="mt-3 flex items-baseline gap-1">
                        <span className="text-2xl font-black text-slate-900 dark:text-slate-100">
                          {planOption.monthly_price === 0 ? 'Grátis' : formatCurrency(planOption.monthly_price)}
                        </span>
                        {planOption.monthly_price > 0 && (
                          <span className="text-xs text-slate-500 font-semibold">/mês</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {planOption.description || 'Plano completo para gestão de atendimentos e oficina.'}
                      </p>

                      <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                        <li className="flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <strong>Até {planOption.max_users} colaboradores inclusos</strong>
                        </li>
                        <li className="flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>Adicional: {formatCurrency(planOption.extra_user_price || 15)}/mês por usuário extra</span>
                        </li>
                        {planFeatures.map((feat, fIdx) => (
                          <li key={fIdx} className="flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                      {isCurrentPlan ? (
                        <Button disabled variant="outline" className="w-full text-xs font-bold rounded-xl">
                          Plano Atual
                        </Button>
                      ) : (
                        <a
                          href={waUpgradeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`block text-center w-full py-2 px-3 rounded-xl text-xs font-bold transition-all ${
                            isPopular
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20'
                              : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          Solicitar {planOption.name}
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: BIBLIOTECA FLEXÍVEL DE PRÉ-CADASTROS (EXCLUSIVO ADMINISTRADOR) */}
      {activeTab === 'precadastros' && (currentUser?.role === 'ADMINISTRADOR' || currentUser?.role === 'SUPER_ADMIN') && (
        <div className="space-y-4">
          <PresetCatalogWizard
            mode="inline"
            onComplete={() => refreshUser()}
          />
        </div>
      )}

      {/* TAB 8: SINCRONIZAÇÃO OFFLINE (NÍVEL 1) & HUB LOCAL LAN (NÍVEL 2) */}
      {activeTab === 'sincronizacao' && hasPermission('manage_company') && (
        <SyncSettingsTab
          tenantId={currentCompany.id}
          companyName={currentCompany.trade_name || 'Agil OS'}
          settings={settings}
          performedByName={currentUser?.full_name || 'Administrador'}
          onSettingsUpdated={(updated) => setSettings(updated)}
        />
      )}

      {/* TAB 9: API OFICIAL DO WHATSAPP (META CLOUD API) */}
      {activeTab === 'whatsapp' && hasPermission('manage_company') && (
        <WhatsAppSettingsTab currentCompany={currentCompany} />
      )}

      {/* MODAL: ADICIONAR NOVO USUÁRIO */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Cadastrar Novo Usuário</h3>
              <Button size="sm" variant="ghost" onClick={() => setShowAddModal(false)} className="h-8 w-8 p-0 text-slate-400">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleAddUser} className="space-y-3 flex-1 overflow-y-auto pr-1">
              <div>
                <label className="text-xs font-semibold mb-1 flex items-center text-slate-700 dark:text-slate-300">
                  <span>Nome Completo</span>
                  <span className="text-red-500 font-bold ml-1">*</span>
                </label>
                <Input
                  required
                  value={fullName}
                  onChange={e => setFullName(sanitizeSingleSpaceInput(e.target.value))}
                  onBlur={() => setFullName(prev => normalizeSingleSpaceText(prev))}
                  placeholder="Ex: Roberto Técnico"
                  className="text-xs rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold mb-1 flex items-center text-slate-700 dark:text-slate-300">
                    <span>E-mail Corporativo</span>
                    <span className="text-red-500 font-bold ml-1">*</span>
                  </label>
                  <Input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="usuario@supreme.com.br" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">Telefone / Whats</label>
                  <Input value={phone} onChange={e => setPhone(e.target.value)} placeholder="(11) 98888-0000" className="text-xs rounded-xl" />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 flex items-center text-slate-700 dark:text-slate-300">
                  <span>Grupo de Permissões Inicial</span>
                  <span className="text-red-500 font-bold ml-1">*</span>
                </label>
                <Select value={selectedGroupId} onChange={e => setSelectedGroupId(e.target.value)} className="text-xs rounded-xl">
                  {assignablePermissionGroups.map(g => (
                    <option key={g.id} value={g.id}>{g.name} ({g.default_role})</option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">Senha Provisória (gerada automaticamente se vazia)</label>
                <Input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Mínimo 8 caracteres (auto se vazia)" className="text-xs rounded-xl" />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowAddModal(false)} className="rounded-xl text-xs">
                  Cancelar
                </Button>
                <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs">
                  Cadastrar Usuário
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR / EDITAR GRUPO DE PERMISSÕES */}
      {showGroupModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingGroup ? `Editar Grupo: ${editingGroup.name}` : 'Criar Novo Grupo de Permissões'}
              </h3>
              <Button size="sm" variant="ghost" onClick={() => setShowGroupModal(false)} className="h-8 w-8 p-0 text-slate-400">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleSaveGroup} className="space-y-3 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold mb-1 flex items-center text-slate-700 dark:text-slate-300">
                    <span>Nome do Grupo</span>
                    <span className="text-red-500 font-bold ml-1">*</span>
                  </label>
                  <Input required value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="Ex: Técnicos Nível 2" className="text-xs rounded-xl" />
                </div>

                <div>
                  <label className="text-xs font-semibold mb-1 flex items-center text-slate-700 dark:text-slate-300">
                    <span>Função Base Herdada</span>
                    <span className="text-red-500 font-bold ml-1">*</span>
                  </label>
                  <Select value={groupDefaultRole} onChange={e => setGroupDefaultRole(e.target.value as any)} className="text-xs rounded-xl">
                    <option value="ATENDENTE">Atendente</option>
                    <option value="TECNICO">Técnico</option>
                    <option value="ADMINISTRADOR">Administrador</option>
                  </Select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">Descrição do Grupo</label>
                <Input value={groupDescription} onChange={e => setGroupDescription(e.target.value)} placeholder="Ex: Acesso total à oficina com restrição financeira" className="text-xs rounded-xl" />
              </div>

              {/* Limite de Desconto Padrão do Grupo */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Limite Máximo de Desconto Padrão do Grupo (%)
                  </label>
                  <span className="text-xs font-mono font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                    {groupMaxDiscount}% Máx
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Desconto percentual padrão permitido para usuários deste grupo no momento da baixa/entrega.
                </p>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={groupMaxDiscount}
                  onChange={e => setGroupMaxDiscount(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  className="h-8 text-xs font-bold rounded-lg"
                  placeholder="Ex: 10"
                />
              </div>

              {/* Timeout de Inatividade Padrão do Grupo */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5 text-blue-500" />
                    <span>Auto-Logout por Inatividade do Grupo</span>
                  </label>
                  <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-800">
                    {groupInactivityTimeout === 0 ? 'Desativado' : `${groupInactivityTimeout} min`}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Desconecta automaticamente usuários inativos após o tempo estipulado.
                </p>
                <select
                  value={groupInactivityTimeout}
                  onChange={e => setGroupInactivityTimeout(Number(e.target.value))}
                  className="w-full h-8 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 text-slate-800 dark:text-slate-200"
                >
                  <option value={0}>0 — Desativado (Permanecer conectado)</option>
                  <option value={5}>5 minutos de inatividade</option>
                  <option value={10}>10 minutos de inatividade</option>
                  <option value={15}>15 minutos de inatividade</option>
                  <option value={30}>30 minutos de inatividade</option>
                  <option value={60}>60 minutos (1 hora)</option>
                  <option value={120}>120 minutos (2 horas)</option>
                </select>
              </div>

              {/* Permissions Checklist */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Permissões Habilitadas para este Grupo ({AVAILABLE_PERMISSIONS.filter(p => Boolean(groupPermissions[p.key])).length} ativas):
                  </span>
                  <div className="flex gap-2 text-[11px]">
                    <button type="button" onClick={() => handleSelectAllGroupPermissions(true)} className="text-emerald-600 hover:underline font-semibold">Marcar Todas</button>
                    <span className="text-slate-300">|</span>
                    <button type="button" onClick={() => handleSelectAllGroupPermissions(false)} className="text-slate-400 hover:underline">Desmarcar</button>
                  </div>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {(['Balcão', 'Financeiro & Caixa', 'Oficina', 'Gestão'] as const).map(cat => (
                    <div key={cat} className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 pt-1">
                        {cat}
                      </div>
                      {AVAILABLE_PERMISSIONS.filter(p => p.category === cat).map(p => (
                        <label key={p.key} className="flex items-start gap-2.5 p-2 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs cursor-pointer hover:bg-slate-100 transition-colors">
                          <input
                            type="checkbox"
                            checked={Boolean(groupPermissions[p.key])}
                            onChange={() => toggleGroupPermission(p.key)}
                            className="mt-0.5 w-3.5 h-3.5 text-emerald-600 rounded"
                          />
                          <div>
                            <span className="font-bold text-slate-800 dark:text-slate-200">{p.label}</span>
                            <p className="text-[10px] text-slate-400">{p.description}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowGroupModal(false)} className="rounded-xl text-xs">
                  Cancelar
                </Button>
                <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs">
                  {editingGroup ? 'Salvar Alterações' : 'Criar Grupo'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ALTERAR GRUPO E PERMISSÕES DO USUÁRIO */}
      {showPermissionsModal && editingUser && (() => {
        const availableEditGroups = getAvailableGroupsForUserEdit(editingUser);
        const currentEditGroup = permissionGroups.find(g => g.id === editingUser.group_id);
        const selectEditGroups =
          currentEditGroup && !availableEditGroups.some(g => g.id === currentEditGroup.id)
            ? [currentEditGroup, ...availableEditGroups]
            : availableEditGroups;
        const selectedEditGroup = permissionGroups.find(g => g.id === editUserGroupId);
        const isGroupChanged = Boolean(selectedEditGroup && selectedEditGroup.id !== editingUser.group_id);

        return (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {hasRbacModule
                    ? `Grupo e Permissões de ${editingUser.full_name}`
                    : `Alterar Grupo de ${editingUser.full_name}`}
                </h3>
                <p className="text-xs text-slate-500">
                  Grupo atual: <strong>{getGroupNameForUser(editingUser)}</strong> ({editingUser.role})
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setShowPermissionsModal(false)} className="h-8 w-8 p-0 text-slate-400">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-3 flex-1 overflow-y-auto pr-1">
              {/* Seleção do Grupo de Permissões */}
              <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-xl border border-indigo-200 dark:border-indigo-800/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Grupo de Permissões</span>
                  </label>
                  {hasRbacModule && selectedEditGroup && (
                    <button
                      type="button"
                      onClick={handleResetPermissionsToGroupDefault}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Restaurar padrão do grupo
                    </button>
                  )}
                </div>

                <Select
                  value={editUserGroupId}
                  onChange={e => handleChangeEditingUserGroup(e.target.value)}
                  className="h-9 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900"
                >
                  {selectEditGroups.map(g => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.default_role})
                    </option>
                  ))}
                </Select>

                {isGroupChanged && selectedEditGroup && (
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-2.5 py-1.5">
                    {getGroupNameForUser(editingUser)} → {selectedEditGroup.name} (Função base: {selectedEditGroup.default_role})
                  </div>
                )}

                {editingUser.id === currentUser.id && currentUser.role !== 'SUPER_ADMIN' && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Por segurança, sua própria função base ({editingUser.role}) não pode ser alterada neste menu.
                  </p>
                )}
              </div>

              {/* Card de Sessão Ativa do Usuário */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Sessão & Dispositivo Conectado</span>
                  </span>
                  {editingUser.active_session_token ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 animate-pulse">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      Online
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                      Offline
                    </span>
                  )}
                </div>
                {editingUser.active_session_token ? (
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                    <div className="text-slate-600 dark:text-slate-400 space-y-0.5">
                      <div><strong>Dispositivo:</strong> {editingUser.active_session_device || 'Web'}</div>
                      {editingUser.active_session_at && (
                        <div className="text-[10px] text-slate-400">Ativo desde: {formatDateTime(editingUser.active_session_at)}</div>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleTerminateSession(editingUser)}
                      className="h-7 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-800/60 dark:hover:bg-rose-950/40 rounded-lg gap-1"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>Desconectar</span>
                    </Button>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400">
                    O usuário não possui nenhuma sessão ativa no momento.
                  </p>
                )}
              </div>

              {hasRbacModule && (
                <>
                  <p className="text-xs text-slate-500">
                    Você pode conceder ou revogar permissões e ajustar o limite de desconto deste colaborador:
                  </p>

                  {/* Limite de Desconto Individual */}
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Limite Máximo de Desconto deste Usuário (%)
                      </label>
                      <span className="text-xs font-mono font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                        {userMaxDiscount}% Máx
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Sobrescreve o limite do grupo apenas para este usuário específico na baixa de comandas.
                    </p>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={userMaxDiscount}
                      onChange={e => setUserMaxDiscount(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                      className="h-8 text-xs font-bold rounded-lg"
                      placeholder="Ex: 15"
                    />
                  </div>

                  {/* Timeout de Inatividade Individual */}
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-blue-500" />
                        <span>Auto-Logout por Inatividade deste Usuário</span>
                      </label>
                      <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-800">
                        {userInactivityTimeout === 0 ? 'Desativado' : `${userInactivityTimeout} min`}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Desconecta a sessão deste colaborador após o período de inatividade configurado.
                    </p>
                    <select
                      value={userInactivityTimeout}
                      onChange={e => setUserInactivityTimeout(Number(e.target.value))}
                      className="w-full h-8 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 text-slate-800 dark:text-slate-200"
                    >
                      <option value={0}>0 — Desativado (Permanecer conectado)</option>
                      <option value={5}>5 minutos de inatividade</option>
                      <option value={10}>10 minutos de inatividade</option>
                      <option value={15}>15 minutos de inatividade</option>
                      <option value={30}>30 minutos de inatividade</option>
                      <option value={60}>60 minutos (1 hora)</option>
                      <option value={120}>120 minutos (2 horas)</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    {(['Balcão', 'Financeiro & Caixa', 'Oficina', 'Gestão'] as const).map(cat => (
                      <div key={cat} className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 pt-1">
                          {cat}
                        </div>
                        {AVAILABLE_PERMISSIONS.filter(p => p.category === cat).map(p => (
                          <label key={p.key} className="flex items-start gap-2.5 p-2 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs cursor-pointer hover:bg-slate-100 transition-colors">
                            <input
                              type="checkbox"
                              checked={Boolean(userPermissions[p.key])}
                              onChange={() => togglePermission(p.key)}
                              className="mt-0.5 w-3.5 h-3.5 text-emerald-600 rounded"
                            />
                            <div>
                              <span className="font-bold text-slate-800 dark:text-slate-200">{p.label}</span>
                              <p className="text-[10px] text-slate-400">{p.description}</p>
                            </div>
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowPermissionsModal(false)} className="rounded-xl text-xs">
                Cancelar
              </Button>
              <Button type="button" size="sm" onClick={handleSavePermissions} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs">
                Salvar Alterações
              </Button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* MODAL: RESETAR SENHA DO USUÁRIO */}
      {userToResetPass && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-600" />
                <span>Redefinir Senha de Acesso</span>
              </h3>
              <Button size="sm" variant="ghost" onClick={() => setUserToResetPass(null)} className="h-7 w-7 p-0 text-slate-400">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
              <p className="text-xs text-slate-500">
                Defina uma nova senha para o usuário <strong>{userToResetPass.full_name}</strong> ({userToResetPass.email}):
              </p>

              <div>
                <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">Nova Senha</label>
                <Input
                  type="password"
                  required
                  value={adminNewPass}
                  onChange={e => setAdminNewPass(e.target.value)}
                  placeholder="Mínimo 4 caracteres"
                  className="text-xs rounded-xl"
                />
              </div>

              {resetSuccess && (
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Senha redefinida com sucesso!</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setUserToResetPass(null)} className="rounded-xl text-xs">
                  Cancelar
                </Button>
                <Button type="submit" size="sm" className="bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs">
                  Redefinir Senha
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ALTERAR E-MAIL DE ACESSO DO USUÁRIO */}
      {userToChangeEmail && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-blue-600" />
                <span>Alterar E-mail de Acesso</span>
              </h3>
              <Button
                size="sm"
                variant="ghost"
                disabled={isChangingEmail}
                onClick={handleCloseChangeEmail}
                className="h-7 w-7 p-0 text-slate-400"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleChangeUserEmailSubmit} className="space-y-3">
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {userToChangeEmail.full_name}
                  </span>
                  <Badge className={cn(getRoleBadgeConfig(userToChangeEmail.role).className, 'text-[10px] font-bold shrink-0')}>
                    {getRoleBadgeConfig(userToChangeEmail.role).label}
                  </Badge>
                </div>
                <div className="text-[11px] text-slate-500">
                  E-mail atual:{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {userToChangeEmail.email}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">
                  Novo E-mail de Acesso *
                </label>
                <Input
                  type="email"
                  required
                  disabled={isChangingEmail}
                  value={newUserEmail}
                  onChange={e => {
                    setNewUserEmail(e.target.value);
                    if (emailChangeError) setEmailChangeError('');
                  }}
                  placeholder="colaborador@empresa.com.br"
                  className="text-xs rounded-xl"
                />
              </div>

              <div>
                <label className="text-xs font-semibold mb-1 block text-slate-700 dark:text-slate-300">
                  Confirmar Novo E-mail *
                </label>
                <Input
                  type="email"
                  required
                  disabled={isChangingEmail}
                  value={confirmUserEmail}
                  onChange={e => {
                    setConfirmUserEmail(e.target.value);
                    if (emailChangeError) setEmailChangeError('');
                  }}
                  placeholder="Repita o novo e-mail"
                  className="text-xs rounded-xl"
                />
              </div>

              <p className="text-[11px] text-slate-500 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 rounded-xl p-2.5 leading-relaxed">
                O colaborador continuará utilizando a senha atual e passará a acessar o sistema com o novo e-mail.
                {userToChangeEmail.id !== currentUser?.id && ' Se houver sessão ativa em outro dispositivo, ela será desconectada por segurança.'}
              </p>

              {emailChangeError && (
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  {emailChangeError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isChangingEmail}
                  onClick={handleCloseChangeEmail}
                  className="rounded-xl text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isChangingEmail}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs"
                >
                  {isChangingEmail ? 'Salvando...' : 'Salvar Novo E-mail'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: TERMOS DE USO & LGPD */}
      {showTermsModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#0e1626] rounded-3xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Termos de Uso, Licença & LGPD
                  </h3>
                  <p className="text-xs text-slate-500">
                    Formalização legal de uso da plataforma SaaS e proteção de dados
                  </p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setShowTermsModal(false)} 
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1 text-xs text-slate-600 dark:text-slate-300">
              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    Licença Corporativa Agil OS v2
                  </span>
                  <Badge className="bg-emerald-600 text-white text-[10px]">Versão 2026.1</Badge>
                </div>
                <p className="text-[11px] text-slate-500">
                  Empresa Licenciada: <strong>{companyData.trade_name || currentCompany.trade_name}</strong> | CNPJ: {companyData.cnpj || 'Sob cadastramento'}
                </p>
              </div>

              <div className="space-y-3 leading-relaxed">
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    1. Objeto e Concessão de Licença
                  </h4>
                  <p>
                    O presente termo formaliza a concessão de licença de uso temporária, não exclusiva e intransferível do software de gestão técnica <strong>Agil OS v2</strong>. O sistema destina-se ao gerenciamento de ordens de serviço, recarga de cartuchos, oficinas de manutenção, bancadas técnicas e automação de atendimento.
                  </p>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    2. Titularidade e Portabilidade dos Dados do Lojista
                  </h4>
                  <p>
                    Todos os dados inseridos pela empresa licenciada (clientes, histórico de comandas, peças, diagnósticos, laudos e valores) são de <strong>propriedade exclusiva da empresa contratante</strong>. O software garante a qualquer momento a extração completa e portabilidade desses dados em formatos abertos e estruturados (JSON e CSV), sem retenção forçada.
                  </p>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    3. Conformidade com a LGPD (Lei Geral de Proteção de Dados - Lei nº 13.709/2018)
                  </h4>
                  <p>
                    A empresa licenciada atua como <strong>Controladora</strong> dos dados pessoais de seus clientes cadastrados. A plataforma atua como <strong>Operadora</strong> e disponibiliza mecanismos de privacidade e segurança avançados, incluindo criptografia de senhas com salteamento SHA-256, isolamento multi-inquilino a nível de banco e função de <strong>Anonimização de Titulares (Art. 18 da LGPD)</strong> para atendimento a solicitações de exclusão de dados pessoais.
                  </p>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    4. Continuidade Operacional e Modo Offline
                  </h4>
                  <p>
                    O Agil OS v2 dispõe de camada de resiliência com fila outbox local. Em caso de instabilidade na conexão de internet, o lojista e seus atendentes mantêm a capacidade de emitir comandas no balcão e registrar serviços na bancada. As mutações locais são armazenadas com segurança e reenviadas automaticamente quando a conexão é restabelecida.
                  </p>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    5. Responsabilidades de Acesso e Auditoria
                  </h4>
                  <p>
                    O acesso à plataforma é individualizado. É responsabilidade de cada usuário guardar o sigilo de sua credencial. Todas as operações críticas (concessão de descontos acima da alçada, cancelamentos de comanda, entregas com valor zerado e alterações de parâmetros) são registradas com trilha de auditoria contendo nome do operador, data e hora.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-[11px] text-slate-500">
                  {companyData.terms_accepted_at ? (
                    <span className="text-emerald-600 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Termo aceito por {companyData.terms_accepted_by} em {new Date(companyData.terms_accepted_at).toLocaleDateString('pt-BR')}
                    </span>
                  ) : (
                    <span>Ao clicar em &quot;Aceitar Termos&quot;, você declara ciência e concordância legal em nome da empresa.</span>
                  )}
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowTermsModal(false)}
                    className="rounded-xl text-xs h-9"
                  >
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAcceptTerms}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs gap-1.5 h-9"
                  >
                    <Check className="w-4 h-4" />
                    <span>{companyData.terms_accepted_at ? 'Revalidar Aceite' : 'Aceitar Termos Digitalmente'}</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CompanySettingsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Carregando configurações...</div>}>
      <CompanySettingsContent />
    </Suspense>
  );
}
