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
  ShieldCheck
} from 'lucide-react';
import {
  Company,
  WhatsAppMessageLog,
  WhatsAppOfficialConfigView
} from '@/types';
import { AppStore } from '@/lib/store';
import {
  WHATSAPP_TEMPLATE_GUIDES,
  fetchWhatsAppOfficialConfig,
  saveWhatsAppOfficialConfig,
  testWhatsAppOfficialConnection
} from '@/lib/whatsapp-official';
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
  const [apiVersion, setApiVersion] = useState('v21.0');
  const [triggerOnOpen, setTriggerOnOpen] = useState(false);
  const [triggerOnReady, setTriggerOnReady] = useState(true);
  const [triggerOnQualityReview, setTriggerOnQualityReview] = useState(true);
  const [triggerOnDelivered, setTriggerOnDelivered] = useState(false);
  const [templateOrderOpened, setTemplateOrderOpened] = useState('agilos_os_aberta');
  const [templateOrderReady, setTemplateOrderReady] = useState('agilos_os_pronta');
  const [templateQualityReview, setTemplateQualityReview] = useState('agilos_aprovacao_qualidade');
  const [templateOrderDelivered, setTemplateOrderDelivered] = useState('agilos_os_entregue');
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
    setApiVersion(cfg.api_version || 'v21.0');
    setTriggerOnOpen(cfg.trigger_on_open);
    setTriggerOnReady(cfg.trigger_on_ready);
    setTriggerOnQualityReview(cfg.trigger_on_quality_review);
    setTriggerOnDelivered(cfg.trigger_on_delivered);
    setTemplateOrderOpened(cfg.template_order_opened || 'agilos_os_aberta');
    setTemplateOrderReady(cfg.template_order_ready || 'agilos_os_pronta');
    setTemplateQualityReview(cfg.template_quality_review || 'agilos_aprovacao_qualidade');
    setTemplateOrderDelivered(cfg.template_order_delivered || 'agilos_os_entregue');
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
    if (isModuleEnabled) {
      void loadConfigAndLogs();
    } else {
      setIsLoading(false);
    }
  }, [currentCompany.id, isModuleEnabled]);

  if (!isModuleEnabled) {
    return (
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
              Esta loja continua utilizando normalmente o envio manual gratuito em 1 clique pelo WhatsApp Web/App.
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
    );
  }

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
        api_version: apiVersion.trim() || 'v21.0',
        trigger_on_open: triggerOnOpen,
        trigger_on_ready: triggerOnReady,
        trigger_on_quality_review: triggerOnQualityReview,
        trigger_on_delivered: triggerOnDelivered,
        template_order_opened: templateOrderOpened.trim() || 'agilos_os_aberta',
        template_order_ready: templateOrderReady.trim() || 'agilos_os_pronta',
        template_quality_review: templateQualityReview.trim() || 'agilos_aprovacao_qualidade',
        template_order_delivered: templateOrderDelivered.trim() || 'agilos_os_entregue',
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
    </div>
  );
}
