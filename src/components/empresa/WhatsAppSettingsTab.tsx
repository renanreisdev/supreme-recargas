'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Sparkles,
  KeyRound,
  Copy,
  Send,
  RefreshCw,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Save,
  ShieldCheck,
  RotateCcw,
  MessageSquare,
  Eye
} from 'lucide-react';
import {
  Company,
  WhatsAppMessageLog,
  WhatsAppMessageTemplateKey,
  WhatsAppMessageTemplates,
  WhatsAppOfficialConfigView
} from '@/types';
import { AppStore } from '@/lib/store';
import {
  WHATSAPP_TEMPLATE_GUIDES,
  fetchWhatsAppOfficialConfig,
  saveWhatsAppOfficialConfig,
  testWhatsAppOfficialConnection
} from '@/lib/whatsapp-official';
import {
  DEFAULT_WHATSAPP_MESSAGE_TEMPLATES,
  WHATSAPP_MESSAGE_TEMPLATE_META,
  convertTemplateToMetaPositional,
  renderWhatsAppMessageTemplate,
  resolveWhatsAppMessageTemplates
} from '@/lib/whatsapp-messages';
import { formatDateTime } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface WhatsAppSettingsTabProps {
  currentCompany: Company;
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  SENT: {
    label: 'Enviado',
    className: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800'
  },
  DELIVERED: {
    label: 'Entregue',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
  },
  READ: {
    label: 'Lido',
    className: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
  },
  FAILED: {
    label: 'Falhou',
    className: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
  },
  QUEUED: {
    label: 'Na fila',
    className: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  }
};

export function WhatsAppSettingsTab({ currentCompany }: WhatsAppSettingsTabProps) {
  const isModuleEnabled = AppStore.isModuleEnabledForTenant(currentCompany.id, 'whatsapp_api');
  const currentPlan = AppStore.getEffectiveLimits(currentCompany.id).plan;

  const [subTab, setSubTab] = useState<'mensagens' | 'api'>(isModuleEnabled ? 'api' : 'mensagens');

  // Customizable manual / WhatsApp Web messages state (available on ALL plans)
  const [messageTemplates, setMessageTemplates] = useState<Record<WhatsAppMessageTemplateKey, string>>(() =>
    resolveWhatsAppMessageTemplates(AppStore.getSettings(currentCompany.id).whatsapp_message_templates)
  );
  const [isSavingMessages, setIsSavingMessages] = useState(false);
  const textareaRefs = React.useRef<Partial<Record<WhatsAppMessageTemplateKey, HTMLTextAreaElement | null>>>({});

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [config, setConfig] = useState<WhatsAppOfficialConfigView | null>(null);
  const [logs, setLogs] = useState<WhatsAppMessageLog[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable form state
  const [enabled, setEnabled] = useState(false);
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessTokenInput, setAccessTokenInput] = useState('');
  const [clearAccessToken, setClearAccessToken] = useState(false);
  const [appSecretInput, setAppSecretInput] = useState('');
  const [clearAppSecret, setClearAppSecret] = useState(false);
  const [apiVersion, setApiVersion] = useState('v21.0');
  const [triggerOnOpen, setTriggerOnOpen] = useState(false);
  const [triggerOnReady, setTriggerOnReady] = useState(true);
  const [triggerOnQualityReview, setTriggerOnQualityReview] = useState(true);
  const [triggerOnDelivered, setTriggerOnDelivered] = useState(false);
  const [triggerOnPickupReminder, setTriggerOnPickupReminder] = useState(false);
  const [templateOrderOpened, setTemplateOrderOpened] = useState('agilos_os_aberta');
  const [templateOrderReady, setTemplateOrderReady] = useState('agilos_os_pronta');
  const [templateQualityReview, setTemplateQualityReview] = useState('agilos_aprovacao_qualidade');
  const [templateOrderDelivered, setTemplateOrderDelivered] = useState('agilos_os_entregue');
  const [templatePickupReminder, setTemplatePickupReminder] = useState('agilos_lembrete_retirada');
  const [templateLanguage, setTemplateLanguage] = useState('pt_BR');

  // Test box & guide
  const [testRecipientPhone, setTestRecipientPhone] = useState('');
  const [testTemplateName, setTestTemplateName] = useState('hello_world');
  const [showTemplatesGuide, setShowTemplatesGuide] = useState(false);

  const applyConfigToState = (cfg: WhatsAppOfficialConfigView) => {
    setConfig(cfg);
    setEnabled(cfg.enabled);
    setPhoneNumberId(cfg.phone_number_id || '');
    setWabaId(cfg.waba_id || '');
    setAccessTokenInput('');
    setClearAccessToken(false);
    setAppSecretInput('');
    setClearAppSecret(false);
    setApiVersion(cfg.api_version || 'v21.0');
    setTriggerOnOpen(cfg.trigger_on_open);
    setTriggerOnReady(cfg.trigger_on_ready);
    setTriggerOnQualityReview(cfg.trigger_on_quality_review);
    setTriggerOnDelivered(cfg.trigger_on_delivered);
    setTriggerOnPickupReminder(Boolean(cfg.trigger_on_pickup_reminder));
    setTemplateOrderOpened(cfg.template_order_opened || 'agilos_os_aberta');
    setTemplateOrderReady(cfg.template_order_ready || 'agilos_os_pronta');
    setTemplateQualityReview(cfg.template_quality_review || 'agilos_aprovacao_qualidade');
    setTemplateOrderDelivered(cfg.template_order_delivered || 'agilos_os_entregue');
    setTemplatePickupReminder(cfg.template_pickup_reminder || 'agilos_lembrete_retirada');
    setTemplateLanguage(cfg.template_language || 'pt_BR');
  };

  const loadConfigAndLogs = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetchWhatsAppOfficialConfig(currentCompany.id);
      applyConfigToState(res.config);
      setLogs(res.logs);
    } catch (err: any) {
      setLoadError(err?.message || 'Não foi possível carregar as configurações do WhatsApp.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const companySettings = AppStore.getSettings(currentCompany.id);
    setMessageTemplates(resolveWhatsAppMessageTemplates(companySettings.whatsapp_message_templates));
  }, [currentCompany.id]);

  useEffect(() => {
    if (isModuleEnabled) {
      void loadConfigAndLogs();
    } else {
      setIsLoading(false);
      setSubTab(prev => (prev === 'api' && !isModuleEnabled ? 'mensagens' : prev));
    }
  }, [currentCompany.id, isModuleEnabled]);

  const handleSaveMessageTemplates = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingMessages(true);
    try {
      const payload: WhatsAppMessageTemplates = {
        order_opened: messageTemplates.order_opened.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_opened,
        order_in_progress:
          messageTemplates.order_in_progress.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_in_progress,
        quality_review:
          messageTemplates.quality_review.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.quality_review,
        order_ready: messageTemplates.order_ready.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_ready,
        order_delivered:
          messageTemplates.order_delivered.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_delivered,
        pickup_reminder:
          messageTemplates.pickup_reminder.trim() || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.pickup_reminder
      };
      AppStore.updateSettings(currentCompany.id, {
        whatsapp_message_templates: payload
      });
      setMessageTemplates(resolveWhatsAppMessageTemplates(payload));
      toast.success('Mensagens padrão do WhatsApp salvas para esta empresa!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar mensagens padrão.');
    } finally {
      setIsSavingMessages(false);
    }
  };

  const handleRestoreAllDefaultMessages = () => {
    const defaults = { ...DEFAULT_WHATSAPP_MESSAGE_TEMPLATES };
    setMessageTemplates(defaults);
    AppStore.updateSettings(currentCompany.id, {
      whatsapp_message_templates: defaults
    });
    toast.success('Todas as mensagens foram restauradas para o padrão do sistema!');
  };

  const handleInsertVariable = (key: WhatsAppMessageTemplateKey, token: string) => {
    const tokenText = `{{${token}}}`;
    const el = textareaRefs.current[key];
    const current = messageTemplates[key] || '';
    if (!el) {
      setMessageTemplates(prev => ({ ...prev, [key]: `${current}${tokenText}` }));
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const updated = `${current.slice(0, start)}${tokenText}${current.slice(end)}`;
    setMessageTemplates(prev => ({ ...prev, [key]: updated }));
    setTimeout(() => {
      el.focus();
      const nextPos = start + tokenText.length;
      el.setSelectionRange(nextPos, nextPos);
    }, 0);
  };

  const renderWhatsAppBubblePreview = (rawText: string) => {
    const parts = rawText.split(/(\*[^*\n]+\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <strong key={idx} className="font-bold text-slate-900 dark:text-white">
            {part.slice(1, -1)}
          </strong>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enabled && !phoneNumberId.trim()) {
      toast.warning('Informe o Phone Number ID da Meta para ativar os envios automáticos.');
      return;
    }
    if (enabled && !accessTokenInput.trim() && (!config?.has_access_token || clearAccessToken)) {
      toast.warning('Informe o Access Token da Meta para ativar os envios automáticos.');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveWhatsAppOfficialConfig(currentCompany.id, {
        enabled,
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim(),
        ...(accessTokenInput.trim() ? { access_token: accessTokenInput.trim() } : {}),
        ...(clearAccessToken ? { clear_access_token: true } : {}),
        ...(appSecretInput.trim() ? { app_secret: appSecretInput.trim() } : {}),
        ...(clearAppSecret ? { clear_app_secret: true } : {}),
        api_version: apiVersion.trim() || 'v21.0',
        trigger_on_open: triggerOnOpen,
        trigger_on_ready: triggerOnReady,
        trigger_on_quality_review: triggerOnQualityReview,
        trigger_on_delivered: triggerOnDelivered,
        trigger_on_pickup_reminder: triggerOnPickupReminder,
        template_order_opened: templateOrderOpened.trim() || 'agilos_os_aberta',
        template_order_ready: templateOrderReady.trim() || 'agilos_os_pronta',
        template_quality_review: templateQualityReview.trim() || 'agilos_aprovacao_qualidade',
        template_order_delivered: templateOrderDelivered.trim() || 'agilos_os_entregue',
        template_pickup_reminder: templatePickupReminder.trim() || 'agilos_lembrete_retirada',
        template_language: templateLanguage
      });
      applyConfigToState(saved);
      toast.success('Configurações da API Oficial do WhatsApp salvas com segurança!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar configurações do WhatsApp.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    try {
      const res = await testWhatsAppOfficialConnection(currentCompany.id, {
        phone_number_id: phoneNumberId.trim() || undefined,
        access_token: accessTokenInput.trim() || undefined,
        api_version: apiVersion.trim() || 'v21.0',
        test_recipient_phone: testRecipientPhone.trim() || undefined,
        test_template_name: testTemplateName.trim() || 'hello_world'
      });

      if (res.config) {
        applyConfigToState(res.config);
      }
      if (res.ok) {
        toast.success(
          res.meta_message_id
            ? `Conexão validada (${res.verified_business_name || res.verified_phone_display || 'Meta OK'}) e mensagem teste enviada!`
            : `Conexão validada com a Meta: ${res.verified_business_name || 'Conta OK'} (${res.verified_phone_display || ''})`
        );
      } else {
        toast.error(res.error || 'Falha no teste de conexão.');
      }
      await loadConfigAndLogs();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao testar conexão com a Meta.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleCopy = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    toast.success(`${label} copiado!`);
  };

  return (
    <div className="space-y-5">
      {/* Top Sub-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-2 rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('mensagens')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              subTab === 'mensagens'
                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Mensagens Padrão (WhatsApp Web &amp; Manual)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('api')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              subTab === 'api'
                ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>API Oficial (Meta Cloud)</span>
            {!isModuleEnabled && (
              <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] border-0">
                PRO
              </Badge>
            )}
          </button>
        </div>

        <span className="text-[11px] text-slate-500 dark:text-slate-400 px-2">
          {subTab === 'mensagens'
            ? 'Disponível em todos os planos • Aplicado nos botões de envio manual'
            : 'Disparo automático via Cloud API oficial da Meta'}
        </span>
      </div>

      {subTab === 'mensagens' ? (
        <form onSubmit={handleSaveMessageTemplates} className="space-y-5">
          <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1626] shadow-sm">
            <CardHeader className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-extrabold text-slate-900 dark:text-white">
                      Personalizar Mensagens Padrão do WhatsApp
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Edite os textos usados quando a equipe envia avisos pelo WhatsApp Web/App (Nova Entrada, Bancada, Entradas e Detalhes da OS). Use *texto* para negrito e clique nas variáveis para inserir no cursor.
                    </CardDescription>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRestoreAllDefaultMessages}
                  className="h-9 text-xs font-bold rounded-xl gap-1.5 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurar Todos os Padrões</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-5 space-y-6">
              {WHATSAPP_MESSAGE_TEMPLATE_META.map(meta => {
                const currentValue = messageTemplates[meta.key] ?? DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[meta.key];
                const sampleVars: Record<string, string> = {};
                meta.variables.forEach(v => {
                  sampleVars[v.token] = v.sample;
                });
                const previewText = renderWhatsAppMessageTemplate(currentValue, sampleVars);

                return (
                  <div
                    key={meta.key}
                    className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-3.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {meta.title}
                          </h4>
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-0 text-[10px] font-bold">
                            {meta.whereUsed}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {meta.subtitle}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {meta.metaOrderedTokens && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleCopy(
                                convertTemplateToMetaPositional(currentValue, meta.metaOrderedTokens!),
                                `Texto p/ template Meta (${meta.title})`
                              )
                            }
                            className="h-8 text-[11px] font-bold rounded-xl gap-1.5"
                            title="Converte variáveis nomeadas para {{1}}, {{2}}... para cadastrar na Meta Business"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar p/ Template Meta ({'{{1}}, {{2}}...'})</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setMessageTemplates(prev => ({
                              ...prev,
                              [meta.key]: DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[meta.key]
                            }))
                          }
                          className="h-8 text-[11px] font-bold rounded-xl gap-1 text-slate-600 dark:text-slate-300"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restaurar padrão</span>
                        </Button>
                      </div>
                    </div>

                    {/* Variable Insertion Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-400 mr-1">
                        Inserir variável:
                      </span>
                      {meta.variables.map(v => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() => handleInsertVariable(meta.key, v.token)}
                          title={`${v.label} (ex: ${v.sample})`}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                        >
                          +{`{{${v.token}}}`} <span className="font-sans font-normal text-slate-400">({v.label})</span>
                        </button>
                      ))}
                    </div>

                    {/* Editor & Live Preview Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <span>Texto da mensagem</span>
                          <span className="font-mono">{currentValue.length} caracteres</span>
                        </div>
                        <textarea
                          ref={el => {
                            textareaRefs.current[meta.key] = el;
                          }}
                          rows={6}
                          value={currentValue}
                          onChange={e =>
                            setMessageTemplates(prev => ({
                              ...prev,
                              [meta.key]: e.target.value
                            }))
                          }
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <Eye className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Prévia no WhatsApp (dados de exemplo)</span>
                        </div>
                        <div className="min-h-[136px] rounded-2xl p-3.5 bg-[#e5ddd5] dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
                          <div className="bg-[#dcf8c6] dark:bg-emerald-950/70 border border-emerald-200/70 dark:border-emerald-800/60 rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed shadow-sm">
                            {renderWhatsAppBubblePreview(previewText)}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 text-right mt-1.5 font-medium">
                            Prévia visual com negrito *...*
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  disabled={isSavingMessages}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl px-5 h-10 text-xs gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingMessages ? 'Salvando...' : 'Salvar Mensagens Padrão'}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      ) : !isModuleEnabled ? (
        <Card className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-[#0e1626] p-6 sm:p-8 shadow-sm">
          <div className="max-w-2xl mx-auto text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Módulo opcional — Não incluído no {currentPlan?.name || 'plano atual'}
              </p>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                API Oficial do WhatsApp (Meta Cloud API)
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Esta loja continua utilizando normalmente o envio manual gratuito em 1 clique pelo WhatsApp Web/App com mensagens personalizadas na aba ao lado.
                Para liberar disparos automáticos pela API Oficial da Meta (abertura de OS, OS pronta e aprovação por foto), ative o módulo no plano da empresa.
              </p>
            </div>
            <div className="pt-2">
              <Link
                href="/empresa?tab=assinatura"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>Ver Planos &amp; Assinatura</span>
              </Link>
            </div>
          </div>
        </Card>
      ) : (
      <>
      {loadError && (
        <div className="p-3.5 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={loadConfigAndLogs} className="h-8 text-xs">
            Tentar novamente
          </Button>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        {/* Main Activation & Security Card */}
        <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1626] shadow-sm">
          <CardHeader className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-extrabold text-slate-900 dark:text-white">
                    API Oficial do WhatsApp (Meta Cloud API)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Conecte a conta Meta Business da própria loja (BYO). Token protegido apenas no servidor, sem exposição no navegador.
                  </CardDescription>
                </div>
              </div>

              {config?.verified_phone_display && (
                <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 text-[11px] font-bold gap-1.5 self-start sm:self-center">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {config.verified_business_name ? `${config.verified_business_name} • ` : ''}
                    {config.verified_phone_display}
                  </span>
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            {isLoading ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Carregando configuração segura do WhatsApp...
              </div>
            ) : (
              <>
                <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer hover:border-emerald-400 transition-colors">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={e => setEnabled(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="space-y-0.5">
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white block">
                      Ativar envios automáticos pela API Oficial do WhatsApp nesta empresa
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Quando ativado, o sistema dispara notificações automáticas nos eventos selecionados abaixo para clientes com telefone válido e autorização ativa. Se desativado, o envio manual por 1 clique segue funcionando gratuitamente.
                    </p>
                  </div>
                </label>

                {/* Credentials Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Phone Number ID (Meta) {enabled && <span className="text-red-500">*</span>}
                    </label>
                    <Input
                      value={phoneNumberId}
                      onChange={e => setPhoneNumberId(e.target.value)}
                      placeholder="Ex: 512345678901234"
                      className="h-10 text-xs font-mono rounded-xl"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      WABA ID / Conta WhatsApp Business (Opcional)
                    </label>
                    <Input
                      value={wabaId}
                      onChange={e => setWabaId(e.target.value)}
                      placeholder="Ex: 109876543210987"
                      className="h-10 text-xs font-mono rounded-xl"
                    />
                  </div>

                  <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Access Token Permanente (Usuário do Sistema Meta)</span>
                        </label>
                        {config?.has_access_token && !clearAccessToken && (
                          <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 text-[10px] font-mono">
                            Salvo: {config.access_token_masked}
                          </Badge>
                        )}
                      </div>
                      <Input
                        type="password"
                        value={accessTokenInput}
                        onChange={e => {
                          setAccessTokenInput(e.target.value);
                          if (e.target.value) setClearAccessToken(false);
                        }}
                        placeholder={
                          config?.has_access_token && !clearAccessToken
                            ? 'Token já armazenado no servidor (preencha apenas para substituir)'
                            : 'Cole aqui o token EAA...'
                        }
                        className="h-10 text-xs font-mono rounded-xl"
                      />
                      {config?.has_access_token && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearAccessToken(v => !v);
                            setAccessTokenInput('');
                          }}
                          className="text-[11px] text-rose-600 hover:underline font-semibold mt-1"
                        >
                          {clearAccessToken ? 'Cancelar remoção de token' : 'Remover token salvo'}
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        Versão Graph API &amp; Idioma Template
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          value={apiVersion}
                          onChange={e => setApiVersion(e.target.value)}
                          placeholder="v21.0"
                          className="h-10 text-xs font-mono rounded-xl"
                        />
                        <Select
                          value={templateLanguage}
                          onChange={e => setTemplateLanguage(e.target.value)}
                          className="h-10 text-xs rounded-xl"
                        >
                          <option value="pt_BR">pt_BR</option>
                          <option value="en_US">en_US</option>
                          <option value="es">es</option>
                        </Select>
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>App Secret da Meta (Validação HMAC X-Hub-Signature-256 do Webhook)</span>
                        </label>
                        {config?.has_app_secret && !clearAppSecret && (
                          <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 text-[10px] font-mono">
                            Salvo: {config.app_secret_masked}
                          </Badge>
                        )}
                      </div>
                      <Input
                        type="password"
                        value={appSecretInput}
                        onChange={e => {
                          setAppSecretInput(e.target.value);
                          if (e.target.value) setClearAppSecret(false);
                        }}
                        placeholder={
                          config?.has_app_secret && !clearAppSecret
                            ? 'App Secret armazenado no servidor (preencha apenas para substituir)'
                            : 'Chave secreta do App no painel Meta for Developers'
                        }
                        className="h-10 text-xs font-mono rounded-xl"
                      />
                      {config?.has_app_secret && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearAppSecret(v => !v);
                            setAppSecretInput('');
                          }}
                          className="text-[11px] text-rose-600 hover:underline font-semibold mt-1"
                        >
                          {clearAppSecret ? 'Cancelar remoção de App Secret' : 'Remover App Secret salvo'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Triggers & Templates */}
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Gatilhos Automáticos &amp; Nomes dos Templates na Meta
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowTemplatesGuide(v => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Guia de Templates Meta (Copiar &amp; Colar)</span>
                      {showTemplatesGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {showTemplatesGuide && (
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Cadastre estes modelos na categoria <strong>Utilidade (Utility)</strong> no{' '}
                        <span className="font-mono font-semibold">Gerenciador do WhatsApp → Modelos de Mensagem</span> da sua conta Meta Business:
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {WHATSAPP_TEMPLATE_GUIDES.map(g => (
                          <div
                            key={g.eventType}
                            className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900 dark:text-white">{g.title}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(g.suggestedBody, `Texto ${g.title}`)}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 hover:underline"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copiar</span>
                              </button>
                            </div>
                            <div className="text-[10.5px] font-mono text-sky-700 dark:text-sky-300">
                              Nome sugerido: {g.defaultTemplateName}
                            </div>
                            <p className="text-[11px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                              {g.suggestedBody}
                            </p>
                            <p className="text-[10px] text-slate-400">{g.variablesDescription}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={triggerOnOpen}
                          onChange={e => setTriggerOnOpen(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <span>1. Ao Abrir Nova OS no Balcão</span>
                      </label>
                      <Input
                        value={templateOrderOpened}
                        onChange={e => setTemplateOrderOpened(e.target.value)}
                        placeholder="agilos_os_aberta"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={triggerOnReady}
                          onChange={e => setTriggerOnReady(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <span>2. Quando a OS Ficar Pronta na Bancada</span>
                      </label>
                      <Input
                        value={templateOrderReady}
                        onChange={e => setTemplateOrderReady(e.target.value)}
                        placeholder="agilos_os_pronta"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={triggerOnQualityReview}
                          onChange={e => setTriggerOnQualityReview(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <span>3. Ao Solicitar Aprovação de Qualidade (Fotos)</span>
                      </label>
                      <Input
                        value={templateQualityReview}
                        onChange={e => setTemplateQualityReview(e.target.value)}
                        placeholder="agilos_aprovacao_qualidade"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={triggerOnDelivered}
                          onChange={e => setTriggerOnDelivered(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <span>4. Ao Dar Baixa / Entregar OS</span>
                      </label>
                      <Input
                        value={templateOrderDelivered}
                        onChange={e => setTemplateOrderDelivered(e.target.value)}
                        placeholder="agilos_os_entregue"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 md:col-span-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={triggerOnPickupReminder}
                          onChange={e => setTriggerOnPickupReminder(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <span>5. Lembrete de Retirada Pendente (conforme Régua de OS Não Retiradas)</span>
                      </label>
                      <Input
                        value={templatePickupReminder}
                        onChange={e => setTemplatePickupReminder(e.target.value)}
                        placeholder="agilos_lembrete_retirada"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>
                  </div>
                </div>

                {/* Test Connection & Send Test Box */}
                <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Validar Credenciais &amp; Enviar Teste</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <Input
                      value={testRecipientPhone}
                      onChange={e => setTestRecipientPhone(e.target.value)}
                      placeholder="Telefone p/ teste opcional (ex: 11999998888)"
                      className="h-9 text-xs rounded-xl bg-white dark:bg-slate-900"
                    />
                    <Input
                      value={testTemplateName}
                      onChange={e => setTestTemplateName(e.target.value)}
                      placeholder="Template teste (hello_world)"
                      className="h-9 text-xs font-mono rounded-xl bg-white dark:bg-slate-900"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleTestConnection}
                      disabled={isTesting}
                      className="h-9 text-xs font-bold rounded-xl gap-1.5 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isTesting ? 'Testando...' : testRecipientPhone.trim() ? 'Validar & Enviar Teste' : 'Validar Credenciais Meta'}</span>
                    </Button>
                  </div>
                </div>

                {/* Webhook Details */}
                {config && (
                  <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                    <div className="font-extrabold text-slate-800 dark:text-slate-200">
                      Webhook de Status (Configure uma vez no App da Meta para ver Entregue/Lido)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-slate-400 block">URL de Callback</span>
                          <span className="font-mono text-[11px] truncate block text-slate-800 dark:text-slate-200">
                            {config.webhook_url}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCopy(config.webhook_url, 'URL do Webhook')}
                          className="h-7 px-2 shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-slate-400 block">Verify Token</span>
                          <span className="font-mono text-[11px] truncate block text-slate-800 dark:text-slate-200">
                            {config.webhook_verify_token}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCopy(config.webhook_verify_token, 'Verify Token')}
                          className="h-7 px-2 shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button
                    type="submit"
                    disabled={isSaving}
                    data-save-shortcut="true"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-10 px-5 rounded-xl gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSaving ? 'Salvando...' : 'Salvar Configurações do WhatsApp'}</span>
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </form>

      {/* Recent Dispatch Logs */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1626] shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Histórico Recente de Disparos Oficiais
            </h4>
            <p className="text-[11px] text-slate-500">
              Acompanhe envios, entregas e eventuais falhas da API Meta nesta loja.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={loadConfigAndLogs}
            className="h-8 text-xs rounded-xl gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar</span>
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-[10.5px] font-bold uppercase text-slate-400">
                <th className="py-2.5 px-4">Data / Hora</th>
                <th className="py-2.5 px-4">OS / Destinatário</th>
                <th className="py-2.5 px-4">Evento / Template</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Detalhe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    Nenhum disparo oficial registrado ainda para esta loja.
                  </td>
                </tr>
              ) : (
                logs.map(log => {
                  const st = STATUS_BADGE[log.status] || STATUS_BADGE.SENT;
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-500 text-[11px]">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {log.order_number ? `OS #${log.order_number} • ` : ''}
                          {log.customer_name || 'Cliente'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">+{log.recipient_phone}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">{log.event_type}</div>
                        <div className="font-mono text-[10.5px] text-slate-400">{log.template_name}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <Badge className={`${st.className} text-[10px] font-bold border`}>{st.label}</Badge>
                      </td>
                      <td className="py-2.5 px-4 text-[11px] text-slate-500 max-w-xs truncate" title={log.error_message || log.meta_message_id || ''}>
                        {log.error_message ? (
                          <span className="text-rose-600 dark:text-rose-400 font-medium">{log.error_message}</span>
                        ) : log.meta_message_id ? (
                          <span className="font-mono text-[10px]">{log.meta_message_id}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
      </>
      )}
    </div>
  );
}
