import {
  ServiceOrder,
  WhatsAppEventType,
  WhatsAppMessageLog,
  WhatsAppOfficialConfigView
} from '@/types';
import { AppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';

export interface WhatsAppTemplateGuide {
  eventType: Exclude<WhatsAppEventType, 'TEST'>;
  title: string;
  defaultTemplateName: string;
  category: 'UTILITY';
  suggestedBody: string;
  variablesDescription: string;
}

export const WHATSAPP_TEMPLATE_GUIDES: WhatsAppTemplateGuide[] = [
  {
    eventType: 'ORDER_OPENED',
    title: 'Abertura de OS',
    defaultTemplateName: 'agilos_os_aberta',
    category: 'UTILITY',
    suggestedBody:
      'Olá {{1}}! Sua Ordem de Serviço #{{2}} foi aberta na {{3}} ({{4}}). Acompanhe o andamento online: {{5}}',
    variablesDescription: '{{1}} Nome do cliente • {{2}} Nº OS • {{3}} Nome da loja • {{4}} Itens • {{5}} Link de rastreio'
  },
  {
    eventType: 'ORDER_READY',
    title: 'OS Pronta p/ Retirada',
    defaultTemplateName: 'agilos_os_pronta',
    category: 'UTILITY',
    suggestedBody:
      'Olá {{1}}! Seus equipamentos da OS #{{2}} já estão prontos para retirada na {{3}}. Valor total: {{4}}. Consulte detalhes: {{5}}',
    variablesDescription: '{{1}} Nome do cliente • {{2}} Nº OS • {{3}} Nome da loja • {{4}} Valor formatado • {{5}} Link de rastreio'
  },
  {
    eventType: 'QUALITY_REVIEW',
    title: 'Aprovação de Qualidade (Fotos)',
    defaultTemplateName: 'agilos_aprovacao_qualidade',
    category: 'UTILITY',
    suggestedBody:
      'Olá {{1}}! A oficina técnica da {{3}} enviou fotos e testes da OS #{{2}} para sua aprovação antes da retirada. Acesse aqui: {{4}}',
    variablesDescription: '{{1}} Nome do cliente • {{2}} Nº OS • {{3}} Nome da loja • {{4}} Link de rastreio'
  },
  {
    eventType: 'ORDER_DELIVERED',
    title: 'Entrega & Baixa da OS',
    defaultTemplateName: 'agilos_os_entregue',
    category: 'UTILITY',
    suggestedBody:
      'Olá {{1}}! Confirmamos a entrega da OS #{{2}} na {{3}} em {{4}}. Obrigado pela preferência! Comprovante digital: {{5}}',
    variablesDescription: '{{1}} Nome do cliente • {{2}} Nº OS • {{3}} Nome da loja • {{4}} Data/hora • {{5}} Link de rastreio'
  },
  {
    eventType: 'PICKUP_REMINDER',
    title: 'Lembrete de Retirada Pendente',
    defaultTemplateName: 'agilos_lembrete_retirada',
    category: 'UTILITY',
    suggestedBody:
      'Olá {{1}}! Lembrete da {{3}}: sua OS #{{2}} está pronta para retirada há {{4}} dias. Valor total: {{5}}. Acesse os detalhes: {{6}}',
    variablesDescription: '{{1}} Nome do cliente • {{2}} Nº OS • {{3}} Nome da loja • {{4}} Dias pronta • {{5}} Valor formatado • {{6}} Link de rastreio'
  }
];

export function normalizeBrazilWhatsAppE164(rawPhone?: string | null): string | null {
  const digits = (rawPhone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return null;
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if (digits.length >= 12 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function maskWhatsAppAccessToken(token?: string | null): string {
  const clean = (token || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function buildWhatsAppTemplateBodyParams(
  eventType: Exclude<WhatsAppEventType, 'TEST'>,
  params: {
    customerName?: string;
    orderNumber: string;
    companyName: string;
    itemsSummary?: string;
    totalFormatted?: string;
    trackingUrl?: string;
    deliveredAtFormatted?: string;
    daysReady?: number;
  }
): string[] {
  const customerName = (params.customerName || 'Cliente').trim() || 'Cliente';
  const orderNumber = (params.orderNumber || '').trim();
  const companyName = (params.companyName || 'Agil OS').trim();
  const trackingUrl = (params.trackingUrl || '').trim();

  switch (eventType) {
    case 'ORDER_OPENED':
      return [
        customerName,
        orderNumber,
        companyName,
        (params.itemsSummary || 'Itens recebidos').trim(),
        trackingUrl || '-'
      ];
    case 'ORDER_READY':
      return [
        customerName,
        orderNumber,
        companyName,
        (params.totalFormatted || 'R$ 0,00').trim(),
        trackingUrl || '-'
      ];
    case 'QUALITY_REVIEW':
      return [customerName, orderNumber, companyName, trackingUrl || '-'];
    case 'ORDER_DELIVERED':
      return [
        customerName,
        orderNumber,
        companyName,
        (params.deliveredAtFormatted || new Date().toLocaleString('pt-BR')).trim(),
        trackingUrl || '-'
      ];
    case 'PICKUP_REMINDER':
      return [
        customerName,
        orderNumber,
        companyName,
        String(Math.max(0, Math.round(params.daysReady ?? 0))),
        (params.totalFormatted || 'R$ 0,00').trim(),
        trackingUrl || '-'
      ];
  }
}

function getEdgeAuthContext(): {
  endpointUrl: string;
  anonKey: string;
  userId: string;
  sessionToken: string;
} | { error: string } {
  if (typeof window === 'undefined') {
    return { error: 'Contexto de navegador indisponível.' };
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return { error: 'Configuração Supabase (NEXT_PUBLIC_SUPABASE_URL) indisponível.' };
  }

  try {
    const rawUser =
      window.localStorage.getItem('supreme_auth_user') ||
      window.localStorage.getItem('supreme_auth_user_v1');
    if (!rawUser) {
      return { error: 'Sessão local inválida ou expirada. Faça login novamente para gerenciar a API Oficial do WhatsApp.' };
    }
    const parsedUser = JSON.parse(rawUser);
    if (!parsedUser?.id) {
      return { error: 'Sessão local inválida ou expirada. Faça login novamente para gerenciar a API Oficial do WhatsApp.' };
    }

    const storeToken = AppStore.getAllProfiles().find(p => p.id === String(parsedUser.id))?.active_session_token;

    const sessionToken = (
      window.localStorage.getItem('supreme_session_token') ||
      window.localStorage.getItem('supreme_auth_session_v1') ||
      parsedUser?.active_session_token ||
      storeToken ||
      ''
    ).trim();

    if (!sessionToken) {
      return { error: 'Sessão local inválida ou expirada. Faça login novamente para gerenciar a API Oficial do WhatsApp.' };
    }

    return {
      endpointUrl: `${supabaseUrl}/functions/v1/whatsapp-official`,
      anonKey,
      userId: String(parsedUser.id),
      sessionToken
    };
  } catch {
    return { error: 'Sessão local inválida ou expirada. Faça login novamente para gerenciar a API Oficial do WhatsApp.' };
  }
}

async function callWhatsAppEdgeFunction<T = any>(payload: Record<string, unknown>): Promise<T> {
  const ctx = getEdgeAuthContext();
  if ('error' in ctx) {
    throw new Error(ctx.error);
  }

  let bearerToken = ctx.anonKey;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData?.session?.access_token) {
      bearerToken = sessionData.session.access_token;
    }
  } catch {
    // Fallback para anonKey em ambiente offline/testes
  }

  const resp = await fetch(ctx.endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: ctx.anonKey,
      Authorization: `Bearer ${bearerToken}`,
      'x-agilos-user-id': ctx.userId,
      'x-agilos-session-token': ctx.sessionToken
    },
    body: JSON.stringify(payload)
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok && data?.ok !== false) {
    throw new Error(data?.error || `Falha na requisição WhatsApp API (HTTP ${resp.status}).`);
  }
  return data as T;
}

export async function fetchWhatsAppOfficialConfig(
  tenantId: string,
  serviceOrderId?: string
): Promise<{ config: WhatsAppOfficialConfigView; logs: WhatsAppMessageLog[] }> {
  const res = await callWhatsAppEdgeFunction<{
    ok: boolean;
    config: WhatsAppOfficialConfigView;
    logs: WhatsAppMessageLog[];
    error?: string;
  }>({
    action: 'get_config',
    tenant_id: tenantId,
    ...(serviceOrderId ? { service_order_id: serviceOrderId } : {})
  });
  if (!res.ok) {
    throw new Error(res.error || 'Erro ao carregar configurações da API Oficial.');
  }
  return { config: res.config, logs: res.logs || [] };
}

export async function saveWhatsAppOfficialConfig(
  tenantId: string,
  configPatch: Partial<WhatsAppOfficialConfigView> & {
    access_token?: string;
    clear_access_token?: boolean;
    app_secret?: string;
    clear_app_secret?: boolean;
  }
): Promise<WhatsAppOfficialConfigView> {
  const res = await callWhatsAppEdgeFunction<{
    ok: boolean;
    config: WhatsAppOfficialConfigView;
    error?: string;
  }>({
    action: 'save_config',
    tenant_id: tenantId,
    ...configPatch
  });
  if (!res.ok) {
    throw new Error(res.error || 'Erro ao salvar configurações da API Oficial.');
  }
  return res.config;
}

export async function testWhatsAppOfficialConnection(
  tenantId: string,
  params: {
    phone_number_id?: string;
    access_token?: string;
    api_version?: string;
    test_recipient_phone?: string;
    test_template_name?: string;
  }
): Promise<{
  ok: boolean;
  verified_phone_display?: string;
  verified_business_name?: string;
  meta_message_id?: string | null;
  error?: string | null;
  config?: WhatsAppOfficialConfigView;
}> {
  return callWhatsAppEdgeFunction({
    action: 'test_connection',
    tenant_id: tenantId,
    ...params
  });
}

export async function dispatchWhatsAppOfficialOrderNotification(params: {
  tenantId: string;
  companyName: string;
  order: ServiceOrder;
  eventType: Exclude<WhatsAppEventType, 'TEST'>;
  forceManual?: boolean;
  throwOnError?: boolean;
  daysReady?: number;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string; error?: string; meta_message_id?: string | null }> {
  try {
    if (!AppStore.isModuleEnabledForTenant(params.tenantId, 'whatsapp_api')) {
      return { ok: false, skipped: true, reason: 'Módulo API Oficial do WhatsApp não incluído no plano.' };
    }

    const customer = params.order.customer;
    if (!customer?.phone) {
      return { ok: false, skipped: true, reason: 'Cliente sem telefone cadastrado.' };
    }
    if (customer.whatsapp_opt_in === false && !params.forceManual) {
      return { ok: false, skipped: true, reason: 'Cliente optou por não receber mensagens automáticas.' };
    }

    const e164 = normalizeBrazilWhatsAppE164(customer.phone);
    if (!e164) {
      return { ok: false, skipped: true, reason: 'Telefone inválido para envio via WhatsApp.' };
    }

    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://agilos.supremeapps.com.br';
    const trackingUrl = params.order.tracking_token
      ? `${origin}/acompanhar/${params.order.tracking_token}`
      : origin;
    const itemsSummary = (params.order.items || [])
      .map(it => it.model?.name || it.internal_identifier || 'Item')
      .slice(0, 3)
      .join(', ');
    const totalFormatted = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(Number(params.order.total_amount) || 0);

    const bodyParams = buildWhatsAppTemplateBodyParams(params.eventType, {
      customerName: customer.name,
      orderNumber: params.order.order_number,
      companyName: params.companyName,
      itemsSummary,
      totalFormatted,
      trackingUrl,
      deliveredAtFormatted: params.order.delivery_info?.delivered_at
        ? new Date(params.order.delivery_info.delivered_at).toLocaleString('pt-BR')
        : new Date().toLocaleString('pt-BR'),
      daysReady: params.daysReady
    });

    return await callWhatsAppEdgeFunction({
      action: 'send_order_notification',
      tenant_id: params.tenantId,
      event_type: params.eventType,
      force_manual: Boolean(params.forceManual),
      service_order_id: params.order.id,
      order_number: params.order.order_number,
      customer_name: customer.name,
      recipient_phone: e164,
      body_params: bodyParams
    });
  } catch (err: any) {
    if (params.throwOnError) {
      throw err;
    }
    return {
      ok: false,
      skipped: true,
      error: err?.message || 'Falha ao acionar envio automático via WhatsApp.'
    };
  }
}
