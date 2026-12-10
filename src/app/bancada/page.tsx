'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  Wrench, 
  Search, 
  Clock, 
  AlertCircle, 
  CheckCircle2, 
  ArrowRight, 
  Scale, 
  CheckSquare, 
  ShieldAlert, 
  User, 
  FileText, 
  Check, 
  X,
  Sliders,
  PlusCircle,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  Kanban,
  GripVertical,
  Eye,
  MessageCircle,
  Camera,
  Image as ImageIcon,
  ThumbsUp,
  ThumbsDown,
  StickyNote,
  Volume2,
  VolumeX,
  Keyboard,
  Bell
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { sanitizeSingleSpaceInput } from '@/lib/utils';
import { isSafeImageDataUrl } from '@/lib/security';
import { useEscapeKey } from '@/lib/use-escape-key';
import {
  DEFAULT_CARTRIDGE_VERDICTS,
  DEFAULT_WORKBENCH_VERDICTS,
  normalizeTechnicalVerdicts,
  shouldWaiveChargeForVerdict
} from '@/lib/verdicts';
import {
  DEFAULT_KANBAN_ALERT_SETTINGS,
  KANBAN_SOUND_OPTIONS,
  KanbanAlertSettings,
  KanbanSoundType,
  detectNewIncomingOrders,
  loadKanbanAlertSettings,
  playKanbanAlertSound,
  resolveVerdictKeyboardShortcut,
  saveKanbanAlertSettings,
  unlockKanbanAudioContext
} from '@/lib/kanban-alerts';
import {
  formatShortcutForDisplay,
  matchesShortcutEvent
} from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import {
  ServiceOrderItem,
  WorkflowState,
  CompanySettings,
  KanbanColumnColor,
  StageType,
  ItemCategory,
  ItemQualityPhoto,
  ItemQualityReview,
  TechnicalVerdictOption
} from '@/types';

async function compressQualityImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível inicializar o processador de imagem seguro.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = () => reject(new Error('Falha ao processar a imagem selecionada.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}
import { formatCurrency, formatDate, cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { DialogModal, DialogModalProps } from '@/components/ui/dialog-modal';
import { ItemServicesPanel } from '@/components/os/ItemServicesPanel';
import { ItemModelSwapPanel } from '@/components/ItemModelSwapPanel';
import { dispatchWhatsAppOfficialOrderNotification } from '@/lib/whatsapp-official';
import { buildWhatsAppOrderMessage, buildWhatsAppWebUrl } from '@/lib/whatsapp-messages';
import { toast } from '@/lib/toast';

const COLOR_MAP: Record<string, { bg: string; border: string; text: string; headerBg: string; badge: string }> = {
  amber: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-amber-800 dark:text-amber-300',
    headerBg: 'bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/60 dark:border-amber-900/40',
    badge: 'bg-amber-600 text-white'
  },
  purple: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-purple-800 dark:text-purple-300',
    headerBg: 'bg-purple-50 dark:bg-purple-950/40 border-b border-purple-200/60 dark:border-purple-900/40',
    badge: 'bg-purple-600 text-white'
  },
  blue: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-blue-800 dark:text-blue-300',
    headerBg: 'bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200/60 dark:border-blue-900/40',
    badge: 'bg-blue-600 text-white'
  },
  emerald: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-emerald-800 dark:text-emerald-300',
    headerBg: 'bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200/60 dark:border-emerald-900/40',
    badge: 'bg-emerald-600 text-white'
  },
  rose: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-rose-800 dark:text-rose-300',
    headerBg: 'bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200/60 dark:border-rose-900/40',
    badge: 'bg-rose-600 text-white'
  },
  indigo: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-indigo-800 dark:text-indigo-300',
    headerBg: 'bg-indigo-50 dark:bg-indigo-950/40 border-b border-indigo-200/60 dark:border-indigo-900/40',
    badge: 'bg-indigo-600 text-white'
  },
  teal: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-teal-800 dark:text-teal-300',
    headerBg: 'bg-teal-50 dark:bg-teal-950/40 border-b border-teal-200/60 dark:border-teal-900/40',
    badge: 'bg-teal-600 text-white'
  },
  slate: {
    bg: 'bg-slate-50/70 dark:bg-[#0e1626]/70',
    border: 'border-slate-200 dark:border-slate-800',
    text: 'text-slate-800 dark:text-slate-300',
    headerBg: 'bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700',
    badge: 'bg-slate-700 text-white'
  }
};

function TechnicianWorkbenchContent() {
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get('search') || '';
  const urlTech = searchParams.get('tech') || '';
  const urlStage = searchParams.get('stage') || '';
  const { currentCompany, currentUser, hasPermission } = useAuth();
  const [items, setItems] = useState<ServiceOrderItem[]>([]);
  const [workflowStates, setWorkflowStates] = useState<WorkflowState[]>([]);
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [settings, setSettings] = useState<CompanySettings>(AppStore.getSettings(currentCompany.id));
  const [searchFilter, setSearchFilter] = useState(urlSearch);
  const [technicianFilter, setTechnicianFilter] = useState<string>(urlTech || 'ALL');
  const [highlightedStageCode, setHighlightedStageCode] = useState<string>(urlStage);
  const stageAppliedRef = useRef(false);
  const techParamAppliedRef = useRef(false);
  const [selectedItem, setSelectedItem] = useState<ServiceOrderItem | null>(null);

  // Technical Edit Modal State
  const [inputWeight, setInputWeight] = useState<string>('');
  const [outputWeight, setOutputWeight] = useState<string>('');
  const [resultCode, setResultCode] = useState<string>('100% OK / Concluído');
  const [resultDesc, setResultDesc] = useState('');
  const [techNotes, setTechNotes] = useState('');
  const [targetStatus, setTargetStatus] = useState<string>('EM_RECARGA');
  const [modalAssignedTechId, setModalAssignedTechId] = useState<string>('');
  const [checklistState, setChecklistState] = useState<Array<{ item: string; checked: boolean }>>([]);
  const [qualityPhotos, setQualityPhotos] = useState<ItemQualityPhoto[]>([]);
  const [requestQualityApproval, setRequestQualityApproval] = useState(false);
  const [qualityTechNote, setQualityTechNote] = useState('');
  const [isProcessingPhotos, setIsProcessingPhotos] = useState(false);
  const [resetQualityDecision, setResetQualityDecision] = useState(false);
  const [lightboxPhotoUrl, setLightboxPhotoUrl] = useState<string | null>(null);

  // Workflow / Columns Customization Modal State
  const [showWorkflowModal, setShowWorkflowModal] = useState(false);
  const [showStateFormModal, setShowStateFormModal] = useState(false);
  const [editingStateId, setEditingStateId] = useState<string | null>(null);
  const [formStateName, setFormStateName] = useState('');
  const [formStateCode, setFormStateCode] = useState('');
  const [formStateColor, setFormStateColor] = useState<KanbanColumnColor>('blue');
  const [formStateStageType, setFormStateStageType] = useState<StageType>('EM_ANDAMENTO');
  const [formStateIsInitial, setFormStateIsInitial] = useState(false);
  const [formStateIsFinal, setFormStateIsFinal] = useState(false);

  // Global Dialog Modal (Replaces standard browser alert & confirm)
  const [dialogModal, setDialogModal] = useState<DialogModalProps | null>(null);

  // Drag & Drop Kanban State
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverColumnCode, setDragOverColumnCode] = useState<string | null>(null);

  // Incoming OS Sound Alert State & Refs
  const [alertSettings, setAlertSettings] = useState<KanbanAlertSettings>(() =>
    loadKanbanAlertSettings(currentCompany.id, currentUser?.id)
  );
  const [showAlertPopover, setShowAlertPopover] = useState(false);
  const [newlyArrivedOrderIds, setNewlyArrivedOrderIds] = useState<Set<string>>(new Set());
  const alertPopoverRef = useRef<HTMLDivElement | null>(null);
  const alertSettingsRef = useRef<KanbanAlertSettings>(DEFAULT_KANBAN_ALERT_SETTINGS);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const techFormRef = useRef<HTMLFormElement | null>(null);
  const statusSelectRef = useRef<HTMLSelectElement | null>(null);
  const { uiPrefs } = useUserUiPreferences();

  const canEditTech = hasPermission('update_tech_status') || hasPermission('technical_update') || currentUser?.role === 'ADMINISTRADOR';
  const canManageKanban = hasPermission('customize_kanban') || currentUser?.role === 'ADMINISTRADOR';
  const canChangeTechnician = hasPermission('change_assigned_technician') || currentUser?.role === 'ADMINISTRADOR';
  const canTransferAssignedItem = hasPermission('transfer_assigned_tech_order') || currentUser?.role === 'ADMINISTRADOR';
  const canEditOtherTechOrder = hasPermission('edit_other_technician_orders') || currentUser?.role === 'ADMINISTRADOR';
  const canAdjustItemServices = hasPermission('adjust_item_services') || currentUser?.role === 'ADMINISTRADOR';
  const canChangeItemModel = hasPermission('change_item_model') || currentUser?.role === 'ADMINISTRADOR';

  const resolveVerdictsForItem = (item: ServiceOrderItem | null, catList: ItemCategory[] = categories): TechnicalVerdictOption[] => {
    if (!item) return [];
    const cat = catList.find(c => c.id === item.category_id || c.id === item.model?.category_id);
    const isScaleInspection = cat?.inspection_type === 'SCALE';
    const customVerdicts = normalizeTechnicalVerdicts(cat?.technical_verdicts);
    return customVerdicts.length > 0
      ? customVerdicts
      : isScaleInspection
        ? DEFAULT_CARTRIDGE_VERDICTS
        : DEFAULT_WORKBENCH_VERDICTS;
  };

  const updateAlertSettings = (patch: Partial<KanbanAlertSettings>, previewSound = false) => {
    const next = saveKanbanAlertSettings(
      currentCompany.id,
      { ...alertSettingsRef.current, ...patch },
      currentUser?.id
    );
    alertSettingsRef.current = next;
    setAlertSettings(next);
    if (previewSound && next.enabled && next.volume > 0) {
      unlockKanbanAudioContext();
      playKanbanAlertSound(next);
    }
  };

  useEffect(() => {
    alertSettingsRef.current = alertSettings;
  }, [alertSettings]);

  const hasOpenKanbanOverlay = Boolean(
    dialogModal?.isOpen ||
    lightboxPhotoUrl ||
    showStateFormModal ||
    showWorkflowModal ||
    showAlertPopover ||
    selectedItem
  );
  useEscapeKey(hasOpenKanbanOverlay, () => {
    if (dialogModal?.isOpen) {
      setDialogModal(null);
    } else if (lightboxPhotoUrl) {
      setLightboxPhotoUrl(null);
    } else if (showStateFormModal) {
      setShowStateFormModal(false);
    } else if (showWorkflowModal) {
      setShowWorkflowModal(false);
    } else if (showAlertPopover) {
      setShowAlertPopover(false);
    } else if (selectedItem) {
      setSelectedItem(null);
    }
  });

  const loadData = (isInitialSeed = false) => {
    const allItems = AppStore.getCartridges(currentCompany.id);
    const states = AppStore.getWorkflowStates(currentCompany.id);
    const cats = AppStore.getCategories(currentCompany.id);
    const stt = AppStore.getSettings(currentCompany.id);

    const currentOrderIds = new Set(allItems.map(it => it.service_order_id).filter(Boolean));
    if (isInitialSeed || knownOrderIdsRef.current === null) {
      knownOrderIdsRef.current = currentOrderIds;
    } else {
      const incoming = detectNewIncomingOrders(knownOrderIdsRef.current, allItems);
      for (const id of currentOrderIds) {
        knownOrderIdsRef.current.add(id);
      }
      if (incoming.length > 0) {
        playKanbanAlertSound(alertSettingsRef.current);
        if (incoming.length === 1) {
          toast.info(`Nova OS na Bancada: #${incoming[0].orderNumber} — ${incoming[0].customerName} (${incoming[0].firstModelName})`);
        } else {
          toast.info(`${incoming.length} novas OS entraram na Bancada!`);
        }
        setNewlyArrivedOrderIds(prev => {
          const next = new Set(prev);
          for (const inc of incoming) next.add(inc.orderId);
          return next;
        });
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          setNewlyArrivedOrderIds(new Set());
        }, 10000);
      }
    }

    const loadedTechs = AppStore.getEligibleTechnicians(currentCompany.id);
    setItems(allItems);
    setWorkflowStates(states);
    setCategories(cats);
    setSettings(stt);
    setTechnicians(loadedTechs);

    if (urlTech && !techParamAppliedRef.current) {
      techParamAppliedRef.current = true;
      const upper = urlTech.toUpperCase();
      if (upper === 'ALL' || upper === 'UNASSIGNED' || upper === 'MINE') {
        setTechnicianFilter(upper);
      } else {
        const matched = loadedTechs.find(
          (t: any) =>
            t.id === urlTech ||
            (t.full_name || '').trim().toLowerCase() === urlTech.trim().toLowerCase()
        );
        if (matched) {
          setTechnicianFilter(matched.id);
        }
      }
    }
  };

  useEffect(() => {
    if (!highlightedStageCode || stageAppliedRef.current) return;
    const el = document.querySelector(`[data-kanban-stage="${highlightedStageCode}"]`);
    if (el) {
      stageAppliedRef.current = true;
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [highlightedStageCode, workflowStates]);

  useEffect(() => {
    const loadedAlerts = loadKanbanAlertSettings(currentCompany.id, currentUser?.id);
    alertSettingsRef.current = loadedAlerts;
    setAlertSettings(loadedAlerts);
    knownOrderIdsRef.current = null;
    loadData(true);
    const handleUpdate = () => loadData(false);
    window.addEventListener('supreme_store_updated', handleUpdate);
    return () => {
      window.removeEventListener('supreme_store_updated', handleUpdate);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, [currentCompany.id, currentUser?.id]);

  // Unlock Web Audio API on first user gesture on Kanban screen
  useEffect(() => {
    const unlock = () => unlockKanbanAudioContext();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Close sound alert popover when clicking outside
  useEffect(() => {
    if (!showAlertPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (alertPopoverRef.current && !alertPopoverRef.current.contains(e.target as Node)) {
        setShowAlertPopover(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [showAlertPopover]);

  // Keyboard shortcuts for fast verdict switching inside the open OS modal
  useEffect(() => {
    if (!selectedItem || dialogModal) return;
    const isOtherTech = Boolean(selectedItem.assigned_technician_id && currentUser?.id && selectedItem.assigned_technician_id !== currentUser.id);
    const isReadOnly = isOtherTech && !canEditOtherTechOrder;
    const activeVerdicts = resolveVerdictsForItem(selectedItem);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      const isTypingTarget =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        e.preventDefault();
        if (lightboxPhotoUrl) {
          setLightboxPhotoUrl(null);
        } else {
          setSelectedItem(null);
        }
        return;
      }

      if (isReadOnly) return;

      if (matchesShortcutEvent(e, uiPrefs.shortcuts.global_save)) {
        e.preventDefault();
        techFormRef.current?.requestSubmit();
        return;
      }

      if (matchesShortcutEvent(e, uiPrefs.shortcuts.kanban_status_focus)) {
        e.preventDefault();
        statusSelectRef.current?.focus();
        return;
      }

      if (workflowStates.length > 0 && matchesShortcutEvent(e, uiPrefs.shortcuts.kanban_status_next)) {
        e.preventDefault();
        const currIdx = workflowStates.findIndex(st => st.code === targetStatus);
        const nextIdx = currIdx === -1 ? 0 : (currIdx + 1) % workflowStates.length;
        const nextState = workflowStates[nextIdx];
        if (nextState) {
          setTargetStatus(nextState.code);
          toast.info(`Situação: ${nextState.name}`);
        }
        return;
      }

      if (workflowStates.length > 0 && matchesShortcutEvent(e, uiPrefs.shortcuts.kanban_status_prev)) {
        e.preventDefault();
        const currIdx = workflowStates.findIndex(st => st.code === targetStatus);
        const prevIdx =
          currIdx === -1
            ? workflowStates.length - 1
            : (currIdx - 1 + workflowStates.length) % workflowStates.length;
        const prevState = workflowStates[prevIdx];
        if (prevState) {
          setTargetStatus(prevState.code);
          toast.info(`Situação: ${prevState.name}`);
        }
        return;
      }

      if (activeVerdicts.length > 0 && matchesShortcutEvent(e, uiPrefs.shortcuts.kanban_verdict_next)) {
        e.preventDefault();
        const currIdx = activeVerdicts.findIndex(v => v.label === resultCode);
        const nextIdx = currIdx === -1 ? 0 : (currIdx + 1) % activeVerdicts.length;
        const chosen = activeVerdicts[nextIdx];
        if (chosen) {
          setResultCode(chosen.label);
          toast.info(`Parecer [${nextIdx + 1}]: ${chosen.label}${chosen.waive_charge ? ' (R$ 0,00)' : ''}`);
        }
        return;
      }

      if (activeVerdicts.length > 0 && matchesShortcutEvent(e, uiPrefs.shortcuts.kanban_verdict_prev)) {
        e.preventDefault();
        const currIdx = activeVerdicts.findIndex(v => v.label === resultCode);
        const prevIdx =
          currIdx === -1
            ? activeVerdicts.length - 1
            : (currIdx - 1 + activeVerdicts.length) % activeVerdicts.length;
        const chosen = activeVerdicts[prevIdx];
        if (chosen) {
          setResultCode(chosen.label);
          toast.info(`Parecer [${prevIdx + 1}]: ${chosen.label}${chosen.waive_charge ? ' (R$ 0,00)' : ''}`);
        }
        return;
      }

      const action = resolveVerdictKeyboardShortcut({
        key: e.key,
        code: e.code,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        isTypingTarget,
        verdictCount: activeVerdicts.length
      });

      if (!action) return;

      if (action.type === 'SELECT_INDEX') {
        const chosen = activeVerdicts[action.index];
        if (!chosen) return;
        e.preventDefault();
        setResultCode(chosen.label);
        toast.info(`Parecer [${action.index + 1}]: ${chosen.label}${chosen.waive_charge ? ' (R$ 0,00)' : ''}`);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedItem,
    dialogModal,
    lightboxPhotoUrl,
    resultCode,
    targetStatus,
    workflowStates,
    categories,
    currentUser?.id,
    canEditOtherTechOrder,
    uiPrefs.shortcuts
  ]);

  if (!currentUser) return null;

  if (!hasPermission('technical_workbench') && currentUser.role === 'ATENDENTE') {
    return (
      <div className="p-8 text-center space-y-4 max-w-lg mx-auto mt-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl">
        <div className="w-16 h-16 bg-amber-100 dark:bg-amber-950/60 rounded-2xl flex items-center justify-center mx-auto text-amber-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Acesso Restrito à Oficina Técnica</h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          O perfil de <strong>Atendente</strong> não possui permissão para gerenciar a bancada técnica. Utilize as funções de Balcão e Recepção.
        </p>
      </div>
    );
  }

  // Open Technical Execution Modal
  const handleOpenItem = (item: ServiceOrderItem) => {
    setSelectedItem(item);
    const inWeight = item.custom_field_values?.input_weight_grams !== undefined 
      ? item.custom_field_values.input_weight_grams.toString() 
      : '';
    const outWeight = item.custom_field_values?.output_weight_grams !== undefined 
      ? item.custom_field_values.output_weight_grams.toString() 
      : '';

    const cat = categories.find(c => c.id === item.category_id || c.id === item.model?.category_id);
    const isScaleInspection = cat?.inspection_type === 'SCALE';
    const customVerdicts = normalizeTechnicalVerdicts(cat?.technical_verdicts);
    const verdicts = customVerdicts.length > 0
      ? customVerdicts
      : isScaleInspection
        ? DEFAULT_CARTRIDGE_VERDICTS
        : DEFAULT_WORKBENCH_VERDICTS;

    setInputWeight(inWeight);
    setOutputWeight(outWeight);
    setResultCode(item.result_code || verdicts[0]?.label || '100% OK / Concluído');
    setResultDesc(item.result_description || '');
    setTechNotes(item.technical_notes || '');
    setTargetStatus(item.status);
    setModalAssignedTechId(item.assigned_technician_id || '');
    const resolvedChecklist =
      item.checklist && item.checklist.length > 0
        ? item.checklist
        : (cat?.checklist_items || []).map(c => ({ item: c, checked: false }));
    setChecklistState(resolvedChecklist);

    const existingReview: ItemQualityReview | undefined = item.custom_field_values?.quality_review || item.quality_review;
    setQualityPhotos(Array.isArray(existingReview?.photos) ? existingReview.photos : []);
    setRequestQualityApproval(Boolean(existingReview?.request_approval));
    setQualityTechNote(existingReview?.technician_note || '');
    setResetQualityDecision(false);
  };

  const handleUploadQualityPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = Math.max(0, 6 - qualityPhotos.length);
    if (remainingSlots === 0) {
      toast.warning('Limite de 6 fotos por item atingido.');
      e.target.value = '';
      return;
    }

    const files = Array.from(fileList).slice(0, remainingSlots);
    setIsProcessingPhotos(true);
    try {
      const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
      const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
      const processed: ItemQualityPhoto[] = [];
      for (const file of files) {
        if (!ALLOWED_PHOTO_TYPES.has((file.type || '').toLowerCase())) {
          toast.warning(`Formato inválido em "${file.name}". Use apenas JPEG, PNG ou WEBP.`);
          continue;
        }
        if (file.size > MAX_PHOTO_BYTES) {
          toast.warning(`Arquivo "${file.name}" excede o limite de 5 MB.`);
          continue;
        }
        const dataUrl = await compressQualityImageFile(file);
        processed.push({
          id: `qfoto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          data_url: dataUrl,
          caption: '',
          uploaded_by: currentUser?.full_name || 'Técnico',
          uploaded_at: new Date().toISOString()
        });
      }
      if (processed.length > 0) {
        setQualityPhotos(prev => [...prev, ...processed]);
        setRequestQualityApproval(true);
        setResetQualityDecision(true);
        toast.success(`${processed.length} foto(s) anexada(s)! Salve as alterações para disponibilizar ao cliente.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível processar a imagem.');
    } finally {
      setIsProcessingPhotos(false);
      e.target.value = '';
    }
  };

  const handleRemoveQualityPhoto = (photoId: string) => {
    setQualityPhotos(prev => prev.filter(p => p.id !== photoId));
  };

  const handleUpdateQualityPhotoCaption = (photoId: string, caption: string) => {
    setQualityPhotos(prev => prev.map(p => (p.id === photoId ? { ...p, caption } : p)));
  };

  const buildUpdatedQualityReview = (existing?: ItemQualityReview): ItemQualityReview | undefined => {
    if (qualityPhotos.length === 0 && !requestQualityApproval && !qualityTechNote.trim() && !existing) {
      return undefined;
    }
    const nowIso = new Date().toISOString();
    const shouldReset = resetQualityDecision || (!existing && requestQualityApproval);
    return {
      photos: qualityPhotos,
      request_approval: requestQualityApproval,
      technician_note: qualityTechNote.trim() || undefined,
      decision: shouldReset ? 'PENDING' : (existing?.decision || 'PENDING'),
      customer_feedback: shouldReset ? undefined : existing?.customer_feedback,
      decided_at: shouldReset ? undefined : existing?.decided_at,
      updated_at: nowIso
    };
  };

  const handleToggleChecklist = (idx: number) => {
    if (!selectedItem) return;
    const isOtherTech = Boolean(selectedItem.assigned_technician_id && selectedItem.assigned_technician_id !== currentUser.id);
    if (isOtherTech && !canEditOtherTechOrder) return;
    setChecklistState(prev => prev.map((c, i) => i === idx ? { ...c, checked: !c.checked } : c));
  };

  const handleClaimItem = (item: ServiceOrderItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    // Se já tem técnico atribuído e não é o usuário logado
    if (item.assigned_technician_id && item.assigned_technician_id !== currentUser.id) {
      if (!canTransferAssignedItem) {
        setDialogModal({
          isOpen: true,
          type: 'warning',
          title: 'Permissão Insuficiente',
          subtitle: `Responsável: ${item.assigned_technician_name || 'Outro Técnico'}`,
          message: `Este item já está sob responsabilidade de "${item.assigned_technician_name || 'outro técnico'}". Seu perfil não possui a permissão "Transferir OS de Outro Técnico (Puxar para Si)".`,
          isAlertOnly: true,
          confirmLabel: 'Entendido',
          onConfirm: () => setDialogModal(null)
        });
        return;
      }

      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Transferir Responsabilidade do Item?',
        subtitle: `Atualmente com: ${item.assigned_technician_name || 'Outro Técnico'}`,
        message: `Deseja transferir a responsabilidade deste item (${item.model?.name || 'Item'} - S/N: ${item.internal_identifier}) para você (${currentUser.full_name})?`,
        confirmLabel: 'Sim, Transferir para Mim',
        cancelLabel: 'Cancelar',
        onCancel: () => setDialogModal(null),
        onConfirm: () => {
          setDialogModal(null);
          AppStore.assignOrderItemTechnician(item.id, currentUser.id, currentUser.full_name, currentUser.full_name);
          toast.success(`Item "${item.model?.name || 'Item'}" transferido para você!`);
          loadData();
        }
      });
      return;
    }

    // Se não tem técnico: assume diretamente
    AppStore.assignOrderItemTechnician(item.id, currentUser.id, currentUser.full_name, currentUser.full_name);
    toast.success(`Item "${item.model?.name || 'Item'}" atribuído a você!`);
    loadData();
  };

  const handleSaveTechUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !canEditTech) return;

    // Verificar se o item é de outro técnico e se o usuário tem permissão para editar
    const isOtherTech = Boolean(selectedItem.assigned_technician_id && selectedItem.assigned_technician_id !== currentUser.id);
    if (isOtherTech && !canEditOtherTechOrder) {
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Permissão Insuficiente',
        subtitle: 'Apenas visualização autorizada',
        message: `Esta OS está sob responsabilidade do técnico "${selectedItem.assigned_technician_name || 'outro profissional'}". Seu usuário não possui a permissão "Alterar / Editar OS de Outro Técnico".`,
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }

    // Verificar se o técnico foi alterado e validar permissão específica
    if (modalAssignedTechId && modalAssignedTechId !== (selectedItem.assigned_technician_id || '')) {
      if (modalAssignedTechId === currentUser.id) {
        // Puxando item já atribuído a outro técnico para si
        if (selectedItem.assigned_technician_id && selectedItem.assigned_technician_id !== currentUser.id && !canTransferAssignedItem) {
          setDialogModal({
            isOpen: true,
            type: 'warning',
            title: 'Permissão Insuficiente',
            subtitle: 'Transferência de item não autorizada',
            message: 'Seu perfil de usuário não possui a permissão "Transferir OS de Outro Técnico (Puxar para Si)".',
            isAlertOnly: true,
            confirmLabel: 'Entendido',
            onConfirm: () => setDialogModal(null)
          });
          return;
        }
      } else {
        // Reatribuindo para outro técnico (não para si)
        if (!canChangeTechnician) {
          setDialogModal({
            isOpen: true,
            type: 'warning',
            title: 'Permissão Insuficiente',
            subtitle: 'Alteração de técnico não autorizada',
            message: 'Seu perfil de usuário não possui a permissão "Alterar Técnico da OS para Outro Técnico".',
            isAlertOnly: true,
            confirmLabel: 'Entendido',
            onConfirm: () => setDialogModal(null)
          });
          return;
        }
      }
    }

    try {
      const inNum = inputWeight ? parseFloat(inputWeight) : undefined;
      const outNum = outputWeight ? parseFloat(outputWeight) : undefined;
      const assignedTechProfile = technicians.find(t => t.id === modalAssignedTechId);
      const prevOrderStatus = AppStore.getServiceOrderById(selectedItem.service_order_id)?.status;
      const updatedQualityReview = buildUpdatedQualityReview(
        selectedItem.custom_field_values?.quality_review || selectedItem.quality_review
      );

      const updatedItem = AppStore.updateOrderItemStatus(selectedItem.id, {
        status: targetStatus,
        result_code: resultCode,
        result_description: resultDesc,
        technical_notes: techNotes,
        assigned_technician_id: modalAssignedTechId || selectedItem.assigned_technician_id || currentUser.id,
        assigned_technician_name: assignedTechProfile ? assignedTechProfile.full_name : (modalAssignedTechId ? undefined : (selectedItem.assigned_technician_name || currentUser.full_name)),
        custom_field_values: {
          ...(selectedItem.custom_field_values || {}),
          input_weight_grams: inNum,
          output_weight_grams: outNum,
          ...(updatedQualityReview !== undefined ? { quality_review: updatedQualityReview } : {})
        },
        checklist: checklistState
      }, currentUser.full_name);

      const refreshedOrder = AppStore.getServiceOrderById(selectedItem.service_order_id);
      if (refreshedOrder) {
        if (prevOrderStatus !== 'PRONTA' && refreshedOrder.status === 'PRONTA') {
          void dispatchWhatsAppOfficialOrderNotification({
            tenantId: currentCompany.id,
            companyName: currentCompany.trade_name || 'Agil OS',
            order: refreshedOrder,
            eventType: 'ORDER_READY'
          });
        } else if (requestQualityApproval && qualityPhotos.length > 0) {
          void dispatchWhatsAppOfficialOrderNotification({
            tenantId: currentCompany.id,
            companyName: currentCompany.trade_name || 'Agil OS',
            order: refreshedOrder,
            eventType: 'QUALITY_REVIEW'
          });
        }
      }

      const catForToast = categories.find(c => c.id === selectedItem.category_id || c.id === selectedItem.model?.category_id);
      const isWaiveToast = shouldWaiveChargeForVerdict(catForToast?.technical_verdicts, resultCode);
      if (isWaiveToast && updatedItem.total_amount === 0) {
        toast.success(`Parecer "${resultCode}" salvo! Valor do item (${selectedItem.internal_identifier}) zerado para R$ 0,00.`);
      } else {
        toast.success(`Atualização técnica do item (${selectedItem.internal_identifier}) salva com sucesso!`);
      }
      setSelectedItem(null);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar atualização técnica.');
    }
  };

  const handleQuickApprove = () => {
    if (!selectedItem || !canEditTech) return;

    // Verificar se o item é de outro técnico e se o usuário tem permissão para editar
    const isOtherTech = Boolean(selectedItem.assigned_technician_id && selectedItem.assigned_technician_id !== currentUser.id);
    if (isOtherTech && !canEditOtherTechOrder) {
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Permissão Insuficiente',
        subtitle: 'Apenas visualização autorizada',
        message: `Esta OS está sob responsabilidade do técnico "${selectedItem.assigned_technician_name || 'outro profissional'}". Seu usuário não possui permissão para aprovar ou alterar itens de outros técnicos.`,
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }

    try {
      const outNum = outputWeight ? parseFloat(outputWeight) : undefined;
      const cat = categories.find(c => c.id === selectedItem.category_id || c.id === selectedItem.model?.category_id);
      const isScaleInspection = cat?.inspection_type === 'SCALE';
      const customVerdicts = normalizeTechnicalVerdicts(cat?.technical_verdicts);
      const verdicts = customVerdicts.length > 0
        ? customVerdicts
        : isScaleInspection
          ? DEFAULT_CARTRIDGE_VERDICTS
          : DEFAULT_WORKBENCH_VERDICTS;

      const prevOrderStatus = AppStore.getServiceOrderById(selectedItem.service_order_id)?.status;
      const successVerdict = verdicts[0]?.label || '100% OK / Concluído';
      const updatedQualityReview = buildUpdatedQualityReview(
        selectedItem.custom_field_values?.quality_review || selectedItem.quality_review
      );

      AppStore.updateOrderItemStatus(selectedItem.id, {
        status: 'FINALIZADO',
        result_code: successVerdict,
        technical_notes: techNotes || 'Testado, aprovado e finalizado na bancada técnica.',
        assigned_technician_id: selectedItem.assigned_technician_id || currentUser.id,
        assigned_technician_name: selectedItem.assigned_technician_name || currentUser.full_name,
        custom_field_values: {
          ...(selectedItem.custom_field_values || {}),
          output_weight_grams: outNum,
          ...(updatedQualityReview !== undefined ? { quality_review: updatedQualityReview } : {})
        },
        checklist: checklistState
      }, currentUser.full_name);

      const refreshedOrder = AppStore.getServiceOrderById(selectedItem.service_order_id);
      if (refreshedOrder && prevOrderStatus !== 'PRONTA' && refreshedOrder.status === 'PRONTA') {
        void dispatchWhatsAppOfficialOrderNotification({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name || 'Agil OS',
          order: refreshedOrder,
          eventType: 'ORDER_READY'
        });
      }

      toast.success(`Item (${selectedItem.internal_identifier}) aprovado e marcado como Pronto!`);
      setSelectedItem(null);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao aprovar item.');
    }
  };

  const handleSendWhatsAppNotification = (item: ServiceOrderItem) => {
    const allOrders = AppStore.getServiceOrders(currentCompany.id);
    const order = allOrders.find(o => o.id === item.service_order_id);
    const phone = order?.customer?.phone || item.customer?.phone || '';

    const qr: ItemQualityReview | undefined = item.custom_field_values?.quality_review || item.quality_review;
    const hasPendingPhotoReview = Boolean(qr?.request_approval && qr?.decision === 'PENDING' && (qr?.photos?.length || 0) > 0);
    const isReady = AppStore.isItemStatusCompleted(currentCompany.id, item.status, workflowStates) && (item.status || '').toUpperCase() !== 'ENTREGUE';

    const templateKey = hasPendingPhotoReview
      ? 'quality_review'
      : isReady
        ? 'order_ready'
        : 'order_in_progress';

    const message = buildWhatsAppOrderMessage({
      tenantId: currentCompany.id,
      companyName: currentCompany.trade_name,
      order,
      item,
      templateKey,
      statusLabel: item.status
    });
    const waUrl = buildWhatsAppWebUrl(phone, message);
    if (!waUrl) {
      toast.warning('Este item não possui telefone do cliente para envio.');
      return;
    }

    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  // ==========================================
  // KANBAN DRAG & DROP HANDLERS
  // ==========================================
  const handleDragStart = (e: React.DragEvent, itemId: string) => {
    if (!canEditTech) return;
    const item = items.find(it => it.id === itemId);
    if (item && item.assigned_technician_id && item.assigned_technician_id !== currentUser.id && !canEditOtherTechOrder) {
      e.preventDefault();
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Ação Não Permitida',
        subtitle: `Responsável: ${item.assigned_technician_name || 'Outro Técnico'}`,
        message: 'Você pode visualizar este item, mas não possui permissão para alterar ou movimentar a etapa de uma OS atribuída a outro técnico.',
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }
    e.dataTransfer.setData('text/plain', itemId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedItemId(itemId);
  };

  const handleDragEnd = () => {
    setDraggedItemId(null);
    setDragOverColumnCode(null);
  };

  const handleDragOverColumn = (e: React.DragEvent, stateCode: string) => {
    if (!canEditTech) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumnCode !== stateCode) {
      setDragOverColumnCode(stateCode);
    }
  };

  const handleDragLeaveColumn = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOverColumnCode(null);
  };

  const handleDropOnColumn = (e: React.DragEvent, targetStateCode: string) => {
    if (!canEditTech) return;
    e.preventDefault();
    const itemId = e.dataTransfer.getData('text/plain') || draggedItemId;
    setDragOverColumnCode(null);
    setDraggedItemId(null);

    if (!itemId) return;

    const item = items.find(it => it.id === itemId);
    if (!item) return;

    if (item.assigned_technician_id && item.assigned_technician_id !== currentUser.id && !canEditOtherTechOrder) {
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Ação Não Permitida',
        subtitle: `Responsável: ${item.assigned_technician_name || 'Outro Técnico'}`,
        message: 'Você não possui permissão para alterar a etapa ou dados de uma OS atribuída a outro técnico.',
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }

    // Don't update if already in target column
    if (item.status === targetStateCode) return;

    const targetState = workflowStates.find(s => s.code === targetStateCode);
    if (!targetState) return;

    try {
      const prevOrderStatus = AppStore.getServiceOrderById(item.service_order_id)?.status;
      AppStore.updateOrderItemStatus(
        itemId,
        {
          status: targetStateCode,
          current_state_id: targetState.id,
          assigned_technician_id: item.assigned_technician_id || currentUser?.id,
          assigned_technician_name: item.assigned_technician_name || (item.assigned_technician_id ? undefined : currentUser?.full_name),
          technical_notes: item.technical_notes || `Movido para ${targetState.name} no Kanban`
        },
        currentUser?.full_name || 'Técnico'
      );
      const refreshedOrder = AppStore.getServiceOrderById(item.service_order_id);
      if (refreshedOrder && prevOrderStatus !== 'PRONTA' && refreshedOrder.status === 'PRONTA') {
        void dispatchWhatsAppOfficialOrderNotification({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name || 'Agil OS',
          order: refreshedOrder,
          eventType: 'ORDER_READY'
        });
      }
      loadData();
    } catch (err: any) {
      setDialogModal({
        isOpen: true,
        type: 'danger',
        title: 'Erro ao Mover Item',
        message: err?.message || 'Não foi possível mover o item para a coluna selecionada.',
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
    }
  };

  // ==========================================
  // WORKFLOW STAGES CUSTOMIZATION HANDLERS
  // ==========================================
  const handleOpenAddState = () => {
    setEditingStateId(null);
    setFormStateName('');
    setFormStateCode('');
    setFormStateColor('blue');
    setFormStateStageType('EM_ANDAMENTO');
    setFormStateIsInitial(false);
    setFormStateIsFinal(false);
    setShowStateFormModal(true);
  };

  const handleOpenEditState = (st: WorkflowState) => {
    setEditingStateId(st.id);
    setFormStateName(st.name);
    setFormStateCode(st.code);
    setFormStateColor(st.color || 'blue');
    setFormStateStageType(st.stage_type || 'EM_ANDAMENTO');
    setFormStateIsInitial(Boolean(st.is_initial));
    setFormStateIsFinal(Boolean(st.is_final));
    setShowStateFormModal(true);
  };

  const handleSaveStateForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formStateName.trim()) return;

    const payload: Partial<WorkflowState> = {
      tenant_id: currentCompany.id,
      name: formStateName.trim(),
      code: (formStateCode || formStateName.toUpperCase().replace(/\s+/g, '_')).trim(),
      color: formStateColor,
      stage_type: formStateStageType,
      is_initial: formStateIsInitial,
      is_final: formStateIsFinal
    };

    if (editingStateId) {
      AppStore.updateWorkflowState(editingStateId, payload, currentUser.full_name);
    } else {
      AppStore.addWorkflowState(currentCompany.id, payload as any, currentUser.full_name);
    }

    setShowStateFormModal(false);
    loadData();
  };

  const handleDeleteState = (id: string, name: string) => {
    if (workflowStates.length <= 2) {
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Operação Não Permitida',
        subtitle: 'Limite mínimo atingido',
        message: 'O Kanban da bancada técnica precisa ter pelo menos 2 etapas operacionais.',
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }

    setDialogModal({
      isOpen: true,
      type: 'danger',
      title: 'Remover Coluna do Kanban?',
      subtitle: 'Esta ação não poderá ser desfeita',
      message: `Deseja realmente remover a coluna "${name}" do Kanban?`,
      confirmLabel: 'Sim, Remover Coluna',
      cancelLabel: 'Cancelar',
      onCancel: () => setDialogModal(null),
      onConfirm: () => {
        setDialogModal(null);
        AppStore.deleteWorkflowState(id, currentUser.full_name);
        loadData();
      }
    });
  };

  const handleMoveState = (index: number, direction: 'UP' | 'DOWN') => {
    const newIndex = direction === 'UP' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= workflowStates.length) return;
    
    const reordered = [...workflowStates];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(newIndex, 0, moved);

    const stateIds = reordered.map(s => s.id);
    AppStore.reorderWorkflowStates(currentCompany.id, stateIds, currentUser.full_name);
    loadData();
  };

  // Filter items based on search and technician filter
  const filteredItems = items.filter(it => {
    if (searchFilter.trim()) {
      const query = searchFilter.toLowerCase().trim();
      const modelName = it.model?.name || '';
      const serial = it.internal_identifier || '';
      const cust = it.customer_name || '';
      const osNum = it.order_number || '';
      const tech = it.assigned_technician_name || '';
      const notes = it.order_notes || '';
      const matches = modelName.toLowerCase().includes(query) ||
        serial.toLowerCase().includes(query) ||
        cust.toLowerCase().includes(query) ||
        osNum.toLowerCase().includes(query) ||
        tech.toLowerCase().includes(query) ||
        notes.toLowerCase().includes(query);
      if (!matches) return false;
    }

    // Technician filter (default: 'ALL')
    if (technicianFilter === 'ALL') return true;
    if (technicianFilter === 'UNASSIGNED') return !it.assigned_technician_id;
    if (technicianFilter === 'MINE') return it.assigned_technician_id === currentUser.id;
    return it.assigned_technician_id === technicianFilter;
  });

  const getItemsForState = (statusCode: string) => {
    return filteredItems.filter(it => it.status === statusCode);
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Global Dialog Modal */}
      {dialogModal && <DialogModal {...dialogModal} />}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-amber-500 text-white shadow-md shadow-amber-500/20">
              <Wrench className="w-5 h-5" />
            </span>
            Bancada Técnica & Oficina (Kanban)
          </h1>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Fila operacional em tempo real, diagnósticos, pesagem e aprovação técnica.
          </p>
        </div>

        {/* Search, Technician Filter & Customization Buttons */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Buscar por OS, serial ou cliente..."
              value={searchFilter}
              onChange={e => setSearchFilter(sanitizeSingleSpaceInput(e.target.value))}
              className="pl-9 pr-8 h-10 text-xs rounded-xl"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-56">
            <Select
              value={technicianFilter}
              onChange={e => setTechnicianFilter(e.target.value)}
              className="h-10 text-xs rounded-xl font-medium border-slate-300 dark:border-slate-700"
              title="Filtrar itens por técnico responsável"
            >
              <option value="ALL">👤 Todos os Técnicos (Padrão)</option>
              <option value="UNASSIGNED">⚡ Sem Técnico (Disponíveis)</option>
              <option value="MINE">⭐ Meus Itens ({currentUser.full_name})</option>
              {technicians.map(tech => (
                <option key={tech.id} value={tech.id}>
                  👤 {tech.full_name} ({tech.group_name || (tech.role === 'TECNICO' ? 'Técnico' : tech.role === 'ADMINISTRADOR' ? 'Admin' : 'Equipe')})
                </option>
              ))}
            </Select>
          </div>

          {/* Alert Sound Config Popover (all workbench users) */}
          <div ref={alertPopoverRef} className="relative">
            <Button
              type="button"
              onClick={() => {
                unlockKanbanAudioContext();
                setShowAlertPopover(v => !v);
              }}
              variant="outline"
              className={`h-10 px-3 text-xs font-bold rounded-xl gap-1.5 shrink-0 transition-colors ${
                alertSettings.enabled && alertSettings.volume > 0
                  ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-100/70'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
              title="Configurar alerta sonoro quando entrar nova OS no Kanban"
            >
              {alertSettings.enabled && alertSettings.volume > 0 ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>
                {alertSettings.enabled && alertSettings.volume > 0
                  ? `Alerta (${alertSettings.volume}%)`
                  : 'Alerta Mudo'}
              </span>
            </Button>

            {showAlertPopover && (
              <div className="absolute right-0 top-full mt-2 w-72 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl z-40 space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                    <Bell className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Alerta de Nova OS</span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={alertSettings.enabled}
                      onChange={e => updateAlertSettings({ enabled: e.target.checked }, e.target.checked)}
                      className="w-3.5 h-3.5 rounded text-emerald-600"
                    />
                    <span className={alertSettings.enabled ? 'text-emerald-600' : 'text-slate-400'}>
                      {alertSettings.enabled ? 'Ativado' : 'Desativado'}
                    </span>
                  </label>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Tipo do Som
                  </label>
                  <Select
                    value={alertSettings.soundType}
                    onChange={e => updateAlertSettings({ soundType: e.target.value as KanbanSoundType }, true)}
                    className="h-9 text-xs rounded-xl"
                  >
                    {KANBAN_SOUND_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    <span>Altura / Volume</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {alertSettings.volume}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={alertSettings.volume}
                      onChange={e => updateAlertSettings({ volume: Number(e.target.value), enabled: Number(e.target.value) > 0 })}
                      className="w-full accent-emerald-600 cursor-pointer"
                    />
                    <Volume2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    unlockKanbanAudioContext();
                    playKanbanAlertSound({
                      ...alertSettings,
                      enabled: true,
                      volume: Math.max(alertSettings.volume, 25)
                    });
                  }}
                  className="w-full h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Testar Som</span>
                </Button>
              </div>
            )}
          </div>

          {canManageKanban && (
            <Button
              onClick={() => setShowWorkflowModal(true)}
              variant="outline"
              className="h-10 px-3 text-xs font-bold rounded-xl border-slate-300 dark:border-slate-700 gap-1.5 shrink-0 hover:border-emerald-500"
              title="Personalizar Colunas e Situações do Kanban"
            >
              <Sliders className="w-3.5 h-3.5 text-emerald-600" />
              <span>Personalizar Kanban</span>
            </Button>
          )}
        </div>
      </div>

      {/* Kanban Board */}
      <div data-tour="workbench-board" className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
        {workflowStates.map(state => {
          const colItems = getItemsForState(state.code);
          const colorStyles = COLOR_MAP[state.color] || COLOR_MAP.slate;
          const isDragOver = dragOverColumnCode === state.code;
          const isStageHighlighted = highlightedStageCode === state.code;

          return (
            <div
              key={state.code}
              data-kanban-stage={state.code}
              onDragOver={(e) => handleDragOverColumn(e, state.code)}
              onDragLeave={handleDragLeaveColumn}
              onDrop={(e) => handleDropOnColumn(e, state.code)}
              className={`w-80 shrink-0 rounded-2xl border transition-all duration-150 flex flex-col max-h-[calc(100vh-220px)] shadow-sm ${colorStyles.border} ${colorStyles.bg} ${
                isDragOver
                  ? 'ring-2 ring-emerald-500 border-emerald-500 bg-emerald-500/10 shadow-lg scale-[1.01]'
                  : isStageHighlighted
                    ? 'ring-2 ring-emerald-500 border-emerald-500 shadow-lg'
                    : ''
              }`}
            >
              {/* Column Header */}
              <div className={`p-3.5 ${colorStyles.headerBg} rounded-t-2xl flex items-center justify-between`}>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400 dark:bg-slate-500" />
                  <h3 className={`text-xs font-extrabold tracking-wide uppercase ${colorStyles.text}`}>
                    {state.name}
                  </h3>
                  {isStageHighlighted && (
                    <button
                      type="button"
                      onClick={() => setHighlightedStageCode('')}
                      className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                      title="Limpar destaque da etapa"
                    >
                      Destaque ×
                    </button>
                  )}
                </div>
                <Badge className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${colorStyles.badge}`}>
                  {colItems.length}
                </Badge>
              </div>

              {/* Column Content / Cards List */}
              <div className="p-3 space-y-3 overflow-y-auto flex-1 scrollbar-thin">
                {colItems.length === 0 ? (
                  <div className={`py-8 text-center border border-dashed rounded-xl transition-colors ${
                    isDragOver 
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30' 
                      : 'border-slate-200 dark:border-slate-800'
                  }`}>
                    <p className={`text-[11px] font-medium ${isDragOver ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>
                      {isDragOver ? 'Soltar item aqui' : 'Nenhum item nesta etapa'}
                    </p>
                  </div>
                ) : (
                  colItems.map(item => {
                    const inW = item.custom_field_values?.input_weight_grams;
                    const outW = item.custom_field_values?.output_weight_grams;
                    const diffW = (outW !== undefined && inW !== undefined) ? (outW - inW).toFixed(1) : null;
                    const isBeingDragged = draggedItemId === item.id;
                    const isNewlyArrived = newlyArrivedOrderIds.has(item.service_order_id);
                    const displayModelName = settings.item_description_display_mode === 'FULL'
                      ? (item.model?.description || item.model?.name || 'Modelo não especificado')
                      : (item.model?.name || 'Modelo não especificado');

                    return (
                      <div
                        key={item.id}
                        draggable={canEditTech}
                        onDragStart={(e) => handleDragStart(e, item.id)}
                        onDragEnd={handleDragEnd}
                        onClick={() => handleOpenItem(item)}
                        className={`bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md hover:border-emerald-500/40 transition-all space-y-2.5 group select-none ${
                          canEditTech ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                        } ${
                          isBeingDragged ? 'opacity-40 scale-95 border-dashed border-emerald-500 ring-2 ring-emerald-500/30' : ''
                        } ${
                          isNewlyArrived ? 'ring-2 ring-emerald-500 border-emerald-400 shadow-md shadow-emerald-500/15' : ''
                        }`}
                      >
                        {/* OS Header & Identifier */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-1.5 overflow-hidden">
                            {canEditTech && (
                              <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-emerald-500 shrink-0 mt-0.5 transition-colors" />
                            )}
                            <div className="overflow-hidden">
                              <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <span>OS #{item.order_number || '2026-000000'}</span>
                                {isNewlyArrived && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white font-sans text-[10px] font-bold">
                                    Nova
                                  </span>
                                )}
                              </span>
                              <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-emerald-600 transition-colors truncate" title={displayModelName}>
                                {displayModelName}
                              </div>
                            </div>
                          </div>
                          {item.internal_identifier && (
                            <Badge
                              title={`Número de Série / Identificador: ${item.internal_identifier}`}
                              className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-slate-700 font-mono text-xs font-extrabold uppercase shrink-0 px-2 py-0.5"
                            >
                              #{item.internal_identifier}
                            </Badge>
                          )}
                        </div>

                        {/* Customer */}
                        {item.customer_name && (
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="truncate" title={item.customer_name}>{item.customer_name}</span>
                          </div>
                        )}

                        {/* Services preview */}
                        {item.services && item.services.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {item.services.map((srv, sIdx) => (
                              <span
                                key={sIdx}
                                className={cn(
                                  'text-[9px] px-1.5 py-0.5 rounded font-medium',
                                  srv.status === 'CANCELADO'
                                    ? 'bg-slate-100/60 dark:bg-slate-900/60 text-slate-400 line-through'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                )}
                              >
                                {srv.service_name || 'Serviço'}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Order notes preview on card */}
                        {item.order_notes?.trim() && (
                          <div
                            title={item.order_notes.trim()}
                            className="px-2 py-1 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-[10px] text-amber-900 dark:text-amber-200 flex items-start gap-1 leading-snug"
                          >
                            <StickyNote className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                            <span className="line-clamp-2 break-words">{item.order_notes.trim()}</span>
                          </div>
                        )}

                        {/* Weight info if refill */}
                        {(inW !== undefined || outW !== undefined) && (
                          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between text-[10px] text-slate-500">
                            <span className="flex items-center gap-1">
                              <Scale className="w-3 h-3 text-amber-500" />
                              Entrada: {inW !== undefined ? `${inW}g` : '--'}
                            </span>
                            {diffW !== null && (
                              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                +{diffW}g líquido
                              </span>
                            )}
                          </div>
                        )}

                        {/* Quality Photo Review Badge */}
                        {(() => {
                          const qr: ItemQualityReview | undefined = item.custom_field_values?.quality_review || item.quality_review;
                          const photoCount = qr?.photos?.length || 0;
                          if (photoCount === 0 && !qr?.request_approval) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-1 pt-1">
                              {qr?.request_approval && qr.decision === 'APPROVED' && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                  <ThumbsUp className="w-2.5 h-2.5" />
                                  Qualidade Aceita ({photoCount})
                                </span>
                              )}
                              {qr?.request_approval && qr.decision === 'REJECTED' && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                  <ThumbsDown className="w-2.5 h-2.5" />
                                  Qualidade Recusada ({photoCount})
                                </span>
                              )}
                              {qr?.request_approval && qr.decision === 'PENDING' && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                  <Camera className="w-2.5 h-2.5" />
                                  Aguard. Aceite ({photoCount} foto{photoCount === 1 ? '' : 's'})
                                </span>
                              )}
                              {!qr?.request_approval && photoCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  <Camera className="w-2.5 h-2.5" />
                                  {photoCount} foto{photoCount === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Technician Info / Claim Button */}
                        {(() => {
                          const resolvedTechName =
                            item.assigned_technician_name ||
                            (item.assigned_technician_id
                              ? technicians.find(t => t.id === item.assigned_technician_id)?.full_name || 'Técnico atribuído'
                              : '');

                          return (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-1 text-[10px]">
                              {resolvedTechName ? (
                                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium truncate" title={`Técnico Responsável: ${resolvedTechName}`}>
                                  <span className="w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-[9px] font-bold shrink-0">
                                    {resolvedTechName.charAt(0).toUpperCase()}
                                  </span>
                                  <span className="truncate">{resolvedTechName}</span>
                                  {item.assigned_technician_id !== currentUser.id && !canEditOtherTechOrder && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-normal shrink-0 flex items-center gap-0.5" title="Apenas visualização autorizada">
                                      <Eye className="w-2.5 h-2.5" />
                                      Leitura
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span>Sem Técnico</span>
                                </div>
                              )}

                              {(!item.assigned_technician_id || item.assigned_technician_id !== currentUser.id) && (
                                <button
                                  type="button"
                                  onClick={(e) => handleClaimItem(item, e)}
                                  className="px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800 transition-colors shrink-0"
                                  title={!item.assigned_technician_id ? "Assumir este item para mim" : "Transferir responsabilidade para mim"}
                                >
                                  {!item.assigned_technician_id ? '+ Pegar p/ Mim' : 'Transferir'}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* MODAL: EXECUÇÃO TÉCNICA DO ITEM */}
      {/* ========================================================================= */}
      {selectedItem && (() => {
        const itemCat = categories.find(c => c.id === selectedItem.category_id || c.id === selectedItem.model?.category_id);
        const isScaleInspection = itemCat?.inspection_type === 'SCALE';
        const modalModelName = settings.item_description_display_mode === 'FULL'
          ? (selectedItem.model?.description || selectedItem.model?.name || 'Equipamento')
          : (selectedItem.model?.name || 'Equipamento');
        const isOtherTech = Boolean(selectedItem.assigned_technician_id && selectedItem.assigned_technician_id !== currentUser.id);
        const isReadOnlyMode = isOtherTech && !canEditOtherTechOrder;
        const customVerdicts = normalizeTechnicalVerdicts(itemCat?.technical_verdicts);
        const availableVerdicts: TechnicalVerdictOption[] = customVerdicts.length > 0
          ? customVerdicts
          : isScaleInspection
            ? DEFAULT_CARTRIDGE_VERDICTS
            : DEFAULT_WORKBENCH_VERDICTS;
        const selectedVerdictMeta = availableVerdicts.find(v => v.label === resultCode);
        const hasMissingResultCode = Boolean(resultCode && !availableVerdicts.some(v => v.label === resultCode));
        const liveParentOrder = AppStore.getServiceOrders(currentCompany.id).find(o => o.id === selectedItem.service_order_id);
        const liveItem = liveParentOrder?.items?.find(it => it.id === selectedItem.id) || selectedItem;
        const currentItemAmount = Number(liveItem.total_amount) || 0;
        const projectedOrderTotal = Math.max(0, (Number(liveParentOrder?.total_amount) || 0) - currentItemAmount);
        const willExceedPaid = Boolean(
          selectedVerdictMeta?.waive_charge &&
          currentItemAmount > 0 &&
          liveParentOrder &&
          (Number(liveParentOrder.paid_amount) || 0) > projectedOrderTotal
        );

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl animate-in zoom-in-95 my-8">
              <div className="p-4 md:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50 dark:bg-slate-800/40">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                      OS #{selectedItem.order_number}
                    </span>
                    <Badge className="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-mono text-xs font-extrabold px-2 py-0.5">
                      {itemCat?.identifier_label || 'Nº de Série'}: {selectedItem.internal_identifier || 'Sem Nº de Série'}
                    </Badge>
                    {isReadOnlyMode && (
                      <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] gap-1">
                        <Eye className="w-3 h-3" />
                        Modo Visualização
                      </Badge>
                    )}
                  </div>
                  <h3 className="font-black text-slate-900 dark:text-slate-100 text-base sm:text-lg truncate" title={modalModelName}>
                    {modalModelName}
                  </h3>
                  {(selectedItem.customer_name || liveParentOrder?.customer?.name) && (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        Cliente: {selectedItem.customer_name || liveParentOrder?.customer?.name}
                      </span>
                    </div>
                  )}
                </div>
                <button onClick={() => setSelectedItem(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form ref={techFormRef} onSubmit={handleSaveTechUpdate} className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* Read-Only Notice if assigned to another technician */}
                {isReadOnlyMode && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
                    <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <div>
                      <span className="font-bold">Modo de Visualização:</span> Este item está atribuído ao técnico <strong>{selectedItem.assigned_technician_name || 'outro profissional'}</strong>. Você pode consultar os detalhes, mas não possui permissão para editar informações.
                    </div>
                  </div>
                )}

                {/* Order & Reception Observations */}
                {(selectedItem.order_notes?.trim() || selectedItem.reception_notes?.trim()) && (
                  <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
                    <StickyNote className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      {selectedItem.order_notes?.trim() && (
                        <div>
                          <span className="font-bold text-[11px] uppercase tracking-wide text-amber-800 dark:text-amber-300 block">
                            Observações da Comanda (Balcão)
                          </span>
                          <p className="whitespace-pre-line break-words leading-snug">{selectedItem.order_notes.trim()}</p>
                        </div>
                      )}
                      {selectedItem.reception_notes?.trim() && (
                        <div className="text-[11px] opacity-90 whitespace-pre-line break-words">
                          <span className="font-bold">Obs. do Item:</span> {selectedItem.reception_notes.trim()}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Target Status & Responsible Technician Selects */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Mover para Situação / Etapa:
                      </label>
                      {!isReadOnlyMode && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400"
                          title={`Focar: ${formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_focus)} | Voltar/Avançar: ${formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_prev)} / ${formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_next)}`}
                        >
                          <Keyboard className="w-3 h-3 text-emerald-600" />
                          <span>
                            {formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_prev)} / {formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_next)} ({formatShortcutForDisplay(uiPrefs.shortcuts.kanban_status_focus)})
                          </span>
                        </span>
                      )}
                    </div>
                    <Select
                      ref={statusSelectRef}
                      value={targetStatus}
                      onChange={e => setTargetStatus(e.target.value)}
                      disabled={isReadOnlyMode}
                      className="text-xs font-bold"
                    >
                      {workflowStates.map(st => (
                        <option key={st.code} value={st.code}>
                          {st.name} ({st.code})
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        Técnico Responsável:
                      </label>
                      {!canChangeTechnician && Boolean(selectedItem.assigned_technician_id) && (
                        <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px]">
                          Fixo
                        </Badge>
                      )}
                    </div>
                    <Select
                      value={modalAssignedTechId}
                      onChange={e => setModalAssignedTechId(e.target.value)}
                      disabled={isReadOnlyMode || (!canChangeTechnician && Boolean(selectedItem.assigned_technician_id))}
                      className="text-xs font-bold"
                    >
                      <option value="">-- Sem Técnico Atribuído --</option>
                      {technicians.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.full_name} ({t.group_name || (t.role === 'TECNICO' ? 'Técnico' : t.role === 'ADMINISTRADOR' ? 'Admin' : 'Equipe')})
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* Troca de Modelo / Item na Bancada (com registro histórico & auditoria) */}
                <ItemModelSwapPanel
                  orderId={selectedItem.service_order_id}
                  item={selectedItem}
                  tenantId={currentCompany.id}
                  canChangeModel={canChangeItemModel && !isReadOnlyMode}
                  currentUserName={currentUser.full_name || 'Técnico'}
                  displayMode={settings?.item_description_display_mode || 'BASIC'}
                  onUpdated={({ item: refreshedItem }) => {
                    setSelectedItem({
                      ...refreshedItem,
                      order_number: selectedItem.order_number,
                      order_notes: selectedItem.order_notes,
                      customer: selectedItem.customer,
                      customer_name: selectedItem.customer_name
                    });
                    loadData();
                  }}
                />

                {/* Ajuste / Troca de Serviços do Item na Bancada */}
                <ItemServicesPanel
                  orderId={selectedItem.service_order_id}
                  item={selectedItem}
                  tenantId={currentCompany.id}
                  canAdjust={canAdjustItemServices && !isReadOnlyMode}
                  currentUserName={currentUser.full_name || 'Técnico'}
                  technicianId={modalAssignedTechId || selectedItem.assigned_technician_id}
                  onUpdated={({ order }) => {
                    const refreshed = (order.items || []).find(it => it.id === selectedItem.id);
                    if (refreshed) {
                      setSelectedItem({
                        ...refreshed,
                        order_number: selectedItem.order_number,
                        order_notes: selectedItem.order_notes,
                        model: selectedItem.model,
                        customer: selectedItem.customer,
                        customer_name: selectedItem.customer_name
                      });
                    }
                    loadData();
                  }}
                />

                {/* Weight Scale Inputs ONLY IF INSPECTION TYPE IS SCALE */}
                {isScaleInspection && (
                  <div className="grid grid-cols-2 gap-3 bg-amber-50/50 dark:bg-amber-950/20 p-3 rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                    <div>
                      <label className="text-[11px] font-bold text-amber-900 dark:text-amber-300 block mb-1">
                        ⚖️ Peso de Entrada (g)
                      </label>
                      <Input
                        type="number"
                        step="0.1"
                        value={inputWeight}
                        onChange={e => setInputWeight(e.target.value)}
                        disabled={isReadOnlyMode}
                        placeholder="Ex: 28.5"
                        className="text-xs font-bold bg-white dark:bg-slate-900"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-amber-900 dark:text-amber-300 block mb-1">
                        ⚖️ Peso de Saída (g)
                      </label>
                      <Input
                        type="number"
                        step="0.1"
                        value={outputWeight}
                        onChange={e => setOutputWeight(e.target.value)}
                        disabled={isReadOnlyMode}
                        placeholder="Ex: 38.0"
                        className="text-xs font-bold bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                )}

                {/* Checklist verification if present */}
                {checklistState.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      Checklist de Inspeção do Equipamento:
                    </label>
                    <div className="space-y-1.5 bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                      {checklistState.map((chk, cIdx) => (
                        <label key={cIdx} className={cn("flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300", isReadOnlyMode ? "cursor-not-allowed opacity-80" : "cursor-pointer")}>
                          <input
                            type="checkbox"
                            checked={chk.checked}
                            disabled={isReadOnlyMode}
                            onChange={() => handleToggleChecklist(cIdx)}
                            className="w-3.5 h-3.5 text-emerald-600 rounded disabled:opacity-50"
                          />
                          <span>{chk.item}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Result Code & Notes */}
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          Parecer Técnico / Resultado:
                        </label>
                        {!isReadOnlyMode && (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400"
                            title={`Teclas 1 a 9 (ou Alt+1 a Alt+9 enquanto digita), ${formatShortcutForDisplay(uiPrefs.shortcuts.kanban_verdict_prev)}/${formatShortcutForDisplay(uiPrefs.shortcuts.kanban_verdict_next)} para alternar e ${formatShortcutForDisplay(uiPrefs.shortcuts.global_save)} para salvar`}
                          >
                            <Keyboard className="w-3 h-3 text-emerald-600" />
                            <span>1–9 / Alt+1–9</span>
                          </span>
                        )}
                      </div>
                      <Select
                        value={resultCode}
                        onChange={e => setResultCode(e.target.value)}
                        disabled={isReadOnlyMode}
                        className="text-xs"
                      >
                        {availableVerdicts.map((verdict, vIdx) => (
                          <option key={vIdx} value={verdict.label}>
                            {vIdx < 9 ? `[${vIdx + 1}] ` : ''}{verdict.label}{verdict.waive_charge ? ' — Não cobrar (R$ 0,00)' : ''}
                          </option>
                        ))}
                        {hasMissingResultCode && (
                          <option value={resultCode}>{resultCode}</option>
                        )}
                      </Select>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        Detalhe do Parecer:
                      </label>
                      <Input
                        value={resultDesc}
                        onChange={e => setResultDesc(e.target.value)}
                        disabled={isReadOnlyMode}
                        placeholder="Ex: Teste padrão perfeito"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  {!isReadOnlyMode && availableVerdicts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {availableVerdicts.slice(0, 9).map((verdict, vIdx) => {
                        const isSelected = verdict.label === resultCode;
                        return (
                          <button
                            key={verdict.label}
                            type="button"
                            onClick={() => setResultCode(verdict.label)}
                            title={`Atalho: tecla ${vIdx + 1} ou Alt+${vIdx + 1}`}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              isSelected
                                ? verdict.waive_charge
                                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                  : 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                            }`}
                          >
                            <kbd
                              className={`px-1 py-0.2 rounded text-[9px] font-mono font-extrabold ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {vIdx + 1}
                            </kbd>
                            <span className="truncate max-w-[180px]">{verdict.label}</span>
                            {verdict.waive_charge && (
                              <span className={`text-[9px] font-extrabold ${isSelected ? 'text-amber-100' : 'text-amber-600 dark:text-amber-400'}`}>
                                R$ 0
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <span className="text-[10px] text-slate-400 ml-auto hidden sm:inline">
                        {formatShortcutForDisplay(uiPrefs.shortcuts.kanban_verdict_prev)}/{formatShortcutForDisplay(uiPrefs.shortcuts.kanban_verdict_next)} alterna • {formatShortcutForDisplay(uiPrefs.shortcuts.global_save)} salva
                      </span>
                    </div>
                  )}

                  {selectedVerdictMeta?.waive_charge && (
                    <div className="p-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Parecer sem cobrança: {currentItemAmount > 0
                            ? `o valor deste item (${formatCurrency(currentItemAmount)}) será zerado para R$ 0,00 ao salvar.`
                            : 'este item permanecerá com valor zerado (R$ 0,00).'}
                        </p>
                        {willExceedPaid && (
                          <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            Atenção: esta OS já possui sinal/pagamento de {formatCurrency(liveParentOrder?.paid_amount || 0)} acima do novo total ({formatCurrency(projectedOrderTotal)}). Confira eventual estorno ou troco na entrega.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Observações Internas da Bancada:
                    </label>
                    <Input
                      value={techNotes}
                      onChange={e => setTechNotes(e.target.value)}
                      disabled={isReadOnlyMode}
                      placeholder="Anotações para controle interno..."
                      className="text-xs"
                    />
                  </div>
                </div>

                {/* Quality Photos & Customer Online Approval Section */}
                {(() => {
                  const savedReview: ItemQualityReview | undefined =
                    selectedItem.custom_field_values?.quality_review || selectedItem.quality_review;
                  const effectiveDecision = resetQualityDecision ? 'PENDING' : savedReview?.decision;

                  return (
                    <div className="p-3.5 rounded-2xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-900/50 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-extrabold text-purple-900 dark:text-purple-200 flex items-center gap-1.5">
                            <Camera className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                            <span>Fotos de Teste / Qualidade &amp; Aceite do Cliente</span>
                          </span>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Anexe fotos da qualidade para o cliente visualizar e aprovar na página de acompanhamento.
                          </p>
                        </div>

                        {!isReadOnlyMode && (
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors shrink-0">
                            <Camera className="w-3.5 h-3.5" />
                            <span>{isProcessingPhotos ? 'Processando...' : 'Adicionar Foto / Câmera'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              disabled={isProcessingPhotos}
                              onChange={handleUploadQualityPhotos}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>

                      {savedReview && savedReview.request_approval && (
                        <div
                          className={cn(
                            'p-2.5 rounded-xl border text-xs space-y-1',
                            effectiveDecision === 'APPROVED'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                              : effectiveDecision === 'REJECTED'
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                            <span className="flex items-center gap-1.5">
                              {effectiveDecision === 'APPROVED' ? (
                                <ThumbsUp className="w-3.5 h-3.5" />
                              ) : effectiveDecision === 'REJECTED' ? (
                                <ThumbsDown className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {effectiveDecision === 'APPROVED'
                                  ? 'Cliente ACEITOU esta qualidade pelo site'
                                  : effectiveDecision === 'REJECTED'
                                    ? 'Cliente NÃO ACEITOU esta qualidade pelo site'
                                    : 'Aguardando o cliente analisar as fotos no site de acompanhamento'}
                              </span>
                            </span>
                            {!isReadOnlyMode && effectiveDecision && effectiveDecision !== 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => setResetQualityDecision(true)}
                                className="text-[10px] underline font-semibold hover:opacity-80"
                              >
                                Solicitar nova análise
                              </button>
                            )}
                          </div>
                          {!resetQualityDecision && savedReview.customer_feedback && (
                            <p className="text-[11px]">Comentário do cliente: &quot;{savedReview.customer_feedback}&quot;</p>
                          )}
                          {!resetQualityDecision && savedReview.decided_at && (
                            <p className="text-[10px] opacity-80">
                              Respondido em {formatDate(savedReview.decided_at)} às{' '}
                              {new Date(savedReview.decided_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </p>
                          )}
                        </div>
                      )}

                      {qualityPhotos.some(photo => isSafeImageDataUrl(photo?.data_url)) && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {qualityPhotos.filter(photo => isSafeImageDataUrl(photo?.data_url)).map((photo, pIdx) => (
                            <div
                              key={photo.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
                            >
                              <div className="relative group h-24 bg-slate-100 dark:bg-slate-800">
                                <img
                                  src={photo.data_url}
                                  alt={photo.caption || `Foto ${pIdx + 1}`}
                                  onClick={() => setLightboxPhotoUrl(photo.data_url)}
                                  className="w-full h-full object-cover cursor-zoom-in"
                                />
                                {!isReadOnlyMode && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveQualityPhoto(photo.id)}
                                    className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-white hover:bg-rose-600 transition-colors"
                                    title="Remover foto"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                value={photo.caption || ''}
                                onChange={e => handleUpdateQualityPhotoCaption(photo.id, e.target.value)}
                                disabled={isReadOnlyMode}
                                placeholder="Legenda opcional..."
                                className="w-full px-2 py-1 text-[10px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <label
                        className={cn(
                          'flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200',
                          isReadOnlyMode ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={requestQualityApproval}
                          disabled={isReadOnlyMode}
                          onChange={e => setRequestQualityApproval(e.target.checked)}
                          className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
                        />
                        <span>Solicitar aceite/recusa desta qualidade pelo cliente na página de acompanhamento</span>
                      </label>

                      {(requestQualityApproval || qualityPhotos.length > 0) && (
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                            Explicação visível para o cliente no site:
                          </label>
                          <Input
                            value={qualityTechNote}
                            onChange={e => setQualityTechNote(e.target.value)}
                            disabled={isReadOnlyMode}
                            placeholder="Ex: Página de teste impressa com leve falha no ciano devido a desgaste natural dos bicos. Confirme se aceita."
                            className="text-xs bg-white dark:bg-slate-900"
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isReadOnlyMode ? (
                      <Button
                        type="button"
                        onClick={handleQuickApprove}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Aprovação Rápida (100% OK)
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400 flex items-center gap-1.5 font-medium">
                        <Eye className="w-3.5 h-3.5" />
                        Visualização de OS de outro técnico
                      </span>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleSendWhatsAppNotification(selectedItem)}
                      className="border-emerald-600/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold gap-1.5"
                      title="Enviar atualização de status no WhatsApp do cliente"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Avisar no WhatsApp</span>
                    </Button>
                  </div>

                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setSelectedItem(null)} className="text-xs">
                      Fechar
                    </Button>
                    {!isReadOnlyMode && (
                      <Button
                        type="submit"
                        data-save-shortcut="true"
                        className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold text-xs gap-2"
                      >
                        <span>Salvar Alterações</span>
                        {uiPrefs.shortcuts.global_save && (
                          <kbd className="hidden sm:inline-block px-1.5 py-0.2 rounded bg-slate-700 dark:bg-slate-200 text-slate-100 dark:text-slate-800 font-mono text-[10px]">
                            {formatShortcutForDisplay(uiPrefs.shortcuts.global_save)}
                          </kbd>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL: PERSONALIZAÇÃO GERAL DO KANBAN & ETAPAS */}
      {/* ========================================================================= */}
      {showWorkflowModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl animate-in zoom-in-95 my-8">
            <div className="p-4 md:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <Kanban className="w-5 h-5 text-emerald-600" />
                <h3 className="font-black text-slate-900 dark:text-slate-100 text-base">
                  Personalizar Colunas do Kanban
                </h3>
              </div>
              <button onClick={() => setShowWorkflowModal(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="flex justify-between items-center">
                <p className="text-xs text-slate-500">
                  Reordene as colunas ou adicione novas etapas conforme a rotina da sua oficina.
                </p>
                <Button onClick={handleOpenAddState} size="sm" className="bg-emerald-600 text-white text-xs font-bold gap-1">
                  <PlusCircle className="w-3.5 h-3.5" />
                  Nova Etapa
                </Button>
              </div>

              <div className="space-y-2">
                {workflowStates.map((st, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === workflowStates.length - 1;

                  return (
                    <div key={st.id} className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-0.5">
                          <button
                            onClick={() => handleMoveState(idx, 'UP')}
                            disabled={isFirst}
                            className={cn("p-1 rounded border text-slate-500", isFirst ? "opacity-30 cursor-not-allowed" : "hover:bg-slate-200 dark:hover:bg-slate-700")}
                            title="Mover para Cima"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleMoveState(idx, 'DOWN')}
                            disabled={isLast}
                            className={cn("p-1 rounded border text-slate-500", isLast ? "opacity-30 cursor-not-allowed" : "hover:bg-slate-200 dark:hover:bg-slate-700")}
                            title="Mover para Baixo"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="font-bold text-slate-900 dark:text-slate-100">{st.name}</span>
                        <Badge className="bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono text-[9px]">
                          {st.code}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleOpenEditState(st)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600"
                          title="Editar"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteState(st.id, st.name)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                          title="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button onClick={() => setShowWorkflowModal(false)} className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold">
                  Concluir
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CRIAR / EDITAR ETAPA ESPECÍFICA */}
      {/* ========================================================================= */}
      {showStateFormModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 my-8">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/40">
              <h3 className="font-black text-slate-900 dark:text-slate-100 text-sm">
                {editingStateId ? 'Editar Etapa do Kanban' : 'Nova Etapa do Kanban'}
              </h3>
              <button onClick={() => setShowStateFormModal(false)} className="p-1 rounded-lg text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStateForm} className="p-5 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center mb-1">
                  <span>Nome da Etapa</span>
                  <span className="text-red-500 font-bold ml-1">*</span>
                </label>
                <Input
                  value={formStateName}
                  onChange={e => setFormStateName(e.target.value)}
                  placeholder="Ex: Em Diagnóstico, Aguardando Peça..."
                  className="text-xs"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Código
                </label>
                <Input
                  value={formStateCode}
                  onChange={e => setFormStateCode(e.target.value)}
                  placeholder="Ex: AGUARDANDO_PECA"
                  className="text-xs font-mono uppercase"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Cor
                  </label>
                  <Select
                    value={formStateColor}
                    onChange={e => setFormStateColor(e.target.value as any)}
                    className="text-xs"
                  >
                    <option value="slate">Cinza</option>
                    <option value="amber">Amarelo</option>
                    <option value="purple">Roxo</option>
                    <option value="blue">Azul</option>
                    <option value="teal">Turquesa</option>
                    <option value="emerald">Verde</option>
                    <option value="rose">Rosa / Vermelho</option>
                  </Select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Tipo de Estágio
                  </label>
                  <Select
                    value={formStateStageType}
                    onChange={e => {
                      const nextType = e.target.value as StageType;
                      setFormStateStageType(nextType);
                      setFormStateIsFinal(nextType === 'CONCLUIDO');
                    }}
                    className="text-xs"
                  >
                    <option value="RECEBIDO">Entrada</option>
                    <option value="EM_ANDAMENTO">Em Execução</option>
                    <option value="AGUARDANDO_APROVACAO">Aguard. Aprovação</option>
                    <option value="CONCLUIDO">Concluído</option>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowStateFormModal(false)} className="text-xs">
                  Cancelar
                </Button>
                <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs">
                  Salvar
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox Modal for Quality Photo Inspection */}
      {lightboxPhotoUrl && isSafeImageDataUrl(lightboxPhotoUrl) && (
        <div
          onClick={() => setLightboxPhotoUrl(null)}
          className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxPhotoUrl(null)}
              className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/70 text-white hover:bg-rose-600 transition-colors"
              aria-label="Fechar foto"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="bg-black flex items-center justify-center max-h-[85vh]">
              <img src={lightboxPhotoUrl} alt="Foto técnica ampliada" className="max-h-[82vh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TechnicianWorkbenchPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-500">Carregando bancada...</div>}>
      <TechnicianWorkbenchContent />
    </Suspense>
  );
}
