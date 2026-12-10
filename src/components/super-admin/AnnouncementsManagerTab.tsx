'use client';

import React, { useEffect, useState } from 'react';
import {
  Megaphone,
  Plus,
  Edit3,
  Trash2,
  Eye,
  CheckCircle2,
  PauseCircle,
  Sparkles,
  Image as ImageIcon,
  Save,
  X,
  RefreshCw,
  Users
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-context';
import { toast } from '@/lib/toast';
import { formatDate } from '@/lib/utils';
import { TUTORIAL_CATALOG, sanitizeSafeUrl } from '@/lib/tutorials';
import {
  ANNOUNCEMENT_TEMPLATES,
  AnnouncementTemplate,
  deleteAnnouncement,
  fetchAllAnnouncementsForSuperAdmin,
  saveAnnouncement
} from '@/lib/announcements';
import { AnnouncementPopupModal } from '@/components/help/AnnouncementsModal';
import type {
  AnnouncementCategory,
  AnnouncementDisplayMode,
  SystemAnnouncement,
  UserRole
} from '@/types';

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'ADMINISTRADOR', label: 'Administradores' },
  { value: 'ATENDENTE', label: 'Atendentes / Balcão' },
  { value: 'TECNICO', label: 'Técnicos de Bancada' }
];

const PERMISSION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'view_dashboard', label: 'Visualizar Dashboard' },
  { value: 'create_entry', label: 'Abrir OS' },
  { value: 'view_entries', label: 'Ver Entradas / OS' },
  { value: 'technical_workbench', label: 'Bancada Técnica' },
  { value: 'register_delivery', label: 'Registrar Retirada' },
  { value: 'manage_cash_register', label: 'Frente de Caixa' },
  { value: 'manage_users', label: 'Gerenciar Equipe' },
  { value: 'manage_company', label: 'Configurações da Empresa' },
  { value: 'view_financial_reports', label: 'Relatórios Financeiros' }
];

export function AnnouncementsManagerTab() {
  const { currentUser } = useAuth();
  const [items, setItems] = useState<SystemAnnouncement[]>([]);
  const [readCounts, setReadCounts] = useState<Record<string, number>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [bulletsText, setBulletsText] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('NOVIDADE');
  const [displayMode, setDisplayMode] = useState<AnnouncementDisplayMode>('POPUP_ONCE');
  const [versionTag, setVersionTag] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [tutorialId, setTutorialId] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('');
  const [targetRoles, setTargetRoles] = useState<UserRole[]>([]);
  const [requiredPermissions, setRequiredPermissions] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [previewItem, setPreviewItem] = useState<SystemAnnouncement | null>(null);

  const loadList = async () => {
    setIsLoading(true);
    try {
      const res = await fetchAllAnnouncementsForSuperAdmin();
      setItems(res.items);
      setReadCounts(res.readCounts);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar avisos de novidades.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSummary('');
    setBulletsText('');
    setCategory('NOVIDADE');
    setDisplayMode('POPUP_ONCE');
    setVersionTag('');
    setImageUrl('');
    setTutorialId('');
    setActionUrl('');
    setActionLabel('');
    setTargetRoles([]);
    setRequiredPermissions([]);
    setExpiresAt('');
    setIsPublished(true);
  };

  const applyTemplate = (tpl: AnnouncementTemplate) => {
    setEditingId(null);
    setTitle(tpl.data.title);
    setSummary(tpl.data.summary);
    setBulletsText(tpl.data.bullets.join('\n'));
    setCategory(tpl.data.category);
    setDisplayMode(tpl.data.display_mode);
    setTargetRoles(tpl.data.target_roles);
    setRequiredPermissions(tpl.data.required_permissions);
    setTutorialId(tpl.data.tutorial_id || '');
    setActionUrl(tpl.data.action_url || '');
    setActionLabel(tpl.data.action_label || '');
    setVersionTag(tpl.data.version_tag || '');
    setImageUrl('');
    setIsPublished(false);
    toast.info(`Modelo "${tpl.label}" preenchido. Revise e marque "Publicar" quando estiver pronto.`);
  };

  const loadForEdit = (item: SystemAnnouncement) => {
    setEditingId(item.id);
    setTitle(item.title);
    setSummary(item.summary);
    setBulletsText(item.bullets.join('\n'));
    setCategory(item.category);
    setDisplayMode(item.display_mode);
    setVersionTag(item.version_tag || '');
    setImageUrl(item.image_url || '');
    setTutorialId(item.tutorial_id || '');
    setActionUrl(item.action_url || '');
    setActionLabel(item.action_label || '');
    setTargetRoles(item.target_roles || []);
    setRequiredPermissions(item.required_permissions || []);
    setExpiresAt(item.expires_at ? item.expires_at.slice(0, 10) : '');
    setIsPublished(item.is_published);
  };

  const toggleRole = (role: UserRole) => {
    setTargetRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const togglePermission = (perm: string) => {
    setRequiredPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const buildPreviewAnnouncement = (): SystemAnnouncement => ({
    id: editingId || 'preview',
    title: title.trim() || 'Título do Aviso',
    summary: summary.trim() || 'Resumo curto explicando o benefício prático para o usuário.',
    bullets: bulletsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
    category,
    display_mode: displayMode,
    target_roles: targetRoles,
    required_permissions: requiredPermissions,
    image_url: sanitizeSafeUrl(imageUrl),
    tutorial_id: tutorialId || null,
    action_url: sanitizeSafeUrl(actionUrl),
    action_label: actionLabel.trim() || null,
    version_tag: versionTag.trim() || null,
    is_published: isPublished,
    created_at: new Date().toISOString()
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) {
      toast.error('Informe título e resumo do aviso.');
      return;
    }

    if (imageUrl.trim() && !sanitizeSafeUrl(imageUrl)) {
      toast.error('A URL da imagem/GIF precisa começar com https:// ou /.');
      return;
    }
    if (actionUrl.trim() && !sanitizeSafeUrl(actionUrl)) {
      toast.error('A URL de ação precisa começar com https:// ou / (ex.: /empresa).');
      return;
    }

    setIsSaving(true);
    try {
      const existing = editingId ? items.find((i) => i.id === editingId) : undefined;
      await saveAnnouncement({
        id: editingId || undefined,
        title,
        summary,
        bullets: bulletsText.split('\n').map((l) => l.trim()).filter(Boolean),
        category,
        display_mode: displayMode,
        target_roles: targetRoles,
        required_permissions: requiredPermissions,
        image_url: imageUrl,
        tutorial_id: tutorialId || null,
        action_url: actionUrl,
        action_label: actionLabel,
        version_tag: versionTag,
        is_published: isPublished,
        published_at: isPublished ? existing?.published_at || new Date().toISOString() : null,
        expires_at: expiresAt ? new Date(`${expiresAt}T23:59:59Z`).toISOString() : null,
        created_by: currentUser?.id || null
      });
      toast.success(editingId ? 'Aviso atualizado com sucesso!' : 'Aviso criado com sucesso!');
      resetForm();
      await loadList();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar aviso.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePublish = async (item: SystemAnnouncement) => {
    try {
      await saveAnnouncement({
        ...item,
        is_published: !item.is_published,
        published_at: !item.is_published ? item.published_at || new Date().toISOString() : null
      });
      toast.success(!item.is_published ? 'Aviso publicado para os usuários!' : 'Aviso pausado (rascunho).');
      await loadList();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao alterar status.');
    }
  };

  const handleDelete = async (item: SystemAnnouncement) => {
    try {
      await deleteAnnouncement(item.id);
      toast.success('Aviso excluído.');
      if (editingId === item.id) resetForm();
      await loadList();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir aviso.');
    }
  };

  const safePreviewImage = sanitizeSafeUrl(imageUrl);

  return (
    <div className="space-y-6">
      {/* Templates 1-Click */}
      <Card className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-500" />
            <span>Modelos Prontos de Novidades Recentes</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Clique em um modelo para preencher o formulário já segmentado por perfil e conectado ao tutorial correspondente.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {ANNOUNCEMENT_TEMPLATES.map((tpl) => (
            <Button
              key={tpl.key}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => applyTemplate(tpl)}
              className="text-xs font-semibold rounded-xl border-purple-300 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/40"
            >
              <Plus className="w-3.5 h-3.5 mr-1 text-purple-600" />
              {tpl.label}
            </Button>
          ))}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form */}
        <Card className="lg:col-span-6 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-emerald-500" />
                <span>{editingId ? 'Editar Aviso de Novidade' : 'Novo Aviso de Novidade'}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Publique apenas mudanças relevantes de uso. Usuários novos não recebem pop-ups antigos.
              </CardDescription>
            </div>
            {editingId && (
              <Button type="button" variant="ghost" size="sm" onClick={resetForm} className="text-xs">
                <X className="w-3.5 h-3.5 mr-1" />
                Cancelar edição
              </Button>
            )}
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">Título *</label>
                  <Input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Linha do Tempo da OS liberada para o Balcão"
                    className="text-xs rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">Versão (opcional)</label>
                  <Input
                    value={versionTag}
                    onChange={(e) => setVersionTag(e.target.value)}
                    placeholder="Ex.: v1.4.0"
                    className="text-xs font-mono rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300 block">Resumo objetivo *</label>
                <textarea
                  required
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Explique em 1 ou 2 frases o que mudou na prática."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                  Pontos principais (1 por linha)
                </label>
                <textarea
                  rows={3}
                  value={bulletsText}
                  onChange={(e) => setBulletsText(e.target.value)}
                  placeholder={'Ex.:\nAcesse os detalhes da OS para ver o histórico completo.\nNão altera as restrições do log de auditoria.'}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">Categoria</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-semibold"
                  >
                    <option value="NOVIDADE">Novidade</option>
                    <option value="MELHORIA">Melhoria</option>
                    <option value="IMPORTANTE">Importante</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">Modo de Exibição</label>
                  <select
                    value={displayMode}
                    onChange={(e) => setDisplayMode(e.target.value as AnnouncementDisplayMode)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-semibold"
                  >
                    <option value="POPUP_ONCE">Pop-up 1x + Sino Novidades</option>
                    <option value="BADGE_ONLY">Apenas Sino Novidades (discreto)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">
                    Tutorial ligado (botão &ldquo;Ver como usar&rdquo;)
                  </label>
                  <select
                    value={tutorialId}
                    onChange={(e) => setTutorialId(e.target.value)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                  >
                    <option value="">Nenhum tutorial vinculado</option>
                    {TUTORIAL_CATALOG.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">
                    Expira em (opcional)
                  </label>
                  <Input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="text-xs rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">
                    Rota do botão (opcional)
                  </label>
                  <Input
                    value={actionUrl}
                    onChange={(e) => setActionUrl(e.target.value)}
                    placeholder="Ex.: /empresa?tab=sincronizacao"
                    className="text-xs font-mono rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">
                    Texto do botão (opcional)
                  </label>
                  <Input
                    value={actionLabel}
                    onChange={(e) => setActionLabel(e.target.value)}
                    placeholder="Ex.: Abrir Configuração"
                    className="text-xs rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                  <span>URL de Print ou GIF curto (opcional, https:// ou /...)</span>
                </label>
                <Input
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://... ou /guides/exemplo.gif"
                  className="text-xs font-mono rounded-xl"
                />
                {safePreviewImage && (
                  <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950 p-1">
                    <img src={safePreviewImage} alt="Prévia do print" className="max-h-32 mx-auto object-contain" />
                  </div>
                )}
              </div>

              {/* Audience Segmentation */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div>
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    Perfis que verão este aviso
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Deixe tudo desmarcado para exibir para toda a equipe.
                  </span>
                  <div className="flex flex-wrap gap-2 mt-1.5">
                    {ROLE_OPTIONS.map((opt) => {
                      const active = targetRoles.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleRole(opt.value)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                            active
                              ? 'bg-purple-600 text-white border-purple-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    Exigir ao menos uma permissão (opcional)
                  </span>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {PERMISSION_OPTIONS.map((perm) => {
                      const active = requiredPermissions.includes(perm.value);
                      return (
                        <button
                          key={perm.value}
                          type="button"
                          onClick={() => togglePermission(perm.value)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {perm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600"
                />
                <span>Publicar imediatamente para os usuários elegíveis</span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewItem(buildPreviewAnnouncement())}
                  className="text-xs font-semibold rounded-xl gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Pré-visualizar Pop-up
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isSaving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Salvar Aviso'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Published / Draft List */}
        <Card className="lg:col-span-6 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold">Avisos Cadastrados ({items.length})</CardTitle>
              <CardDescription className="text-xs">
                Controle o que está publicado, edite ou consulte quantos usuários já visualizaram.
              </CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={loadList} className="h-8 px-2.5 text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </Button>
          </CardHeader>

          <CardContent className="space-y-3 max-h-[760px] overflow-y-auto">
            {isLoading && items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Carregando avisos...</div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                Nenhum aviso criado ainda. Use um modelo acima ou cadastre o primeiro aviso ao lado.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            item.is_published
                              ? 'bg-emerald-600 text-white text-[10px]'
                              : 'bg-slate-500 text-white text-[10px]'
                          }
                        >
                          {item.is_published ? 'Publicado' : 'Rascunho'}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {item.category}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {item.display_mode === 'POPUP_ONCE' ? 'Pop-up 1x' : 'Sino discreto'}
                        </Badge>
                        {item.version_tag && (
                          <span className="font-mono text-[10px] font-bold text-slate-500">
                            {item.version_tag}
                          </span>
                        )}
                      </div>
                      <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                        {item.summary}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-slate-500">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Users className="w-3 h-3" />
                        {readCounts[item.id] || 0} leitura(s)
                      </span>
                      <span>
                        Público: {item.target_roles.length > 0 ? item.target_roles.join(', ') : 'Todos'}
                      </span>
                      <span>{formatDate(item.published_at || item.created_at)}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setPreviewItem(item)}
                        className="h-7 px-2 text-[11px]"
                        title="Pré-visualizar"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleTogglePublish(item)}
                        className="h-7 px-2 text-[11px]"
                        title={item.is_published ? 'Pausar aviso' : 'Publicar aviso'}
                      >
                        {item.is_published ? (
                          <PauseCircle className="w-3.5 h-3.5 text-amber-500" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => loadForEdit(item)}
                        className="h-7 px-2 text-[11px]"
                        title="Editar"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(item)}
                        className="h-7 px-2 text-[11px] text-rose-600 hover:text-rose-700"
                        title="Excluir"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <AnnouncementPopupModal
        announcement={previewItem}
        previewMode={true}
        onDismiss={() => setPreviewItem(null)}
      />
    </div>
  );
}
