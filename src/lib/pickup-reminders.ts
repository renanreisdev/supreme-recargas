import {
  PickupReminderConfig,
  PickupReminderEntry,
  ServiceOrder
} from '@/types';

export const DEFAULT_PICKUP_REMINDER_CONFIG: PickupReminderConfig = {
  enabled: true,
  first_alert_days: 7,
  recurrence_days: 5,
  max_reminders: 4,
  critical_days: 30,
  dispatch_mode: 'MANUAL_WHATSAPP_WEB'
};

export type PickupAgingStage = 'ON_TIME' | 'ALERT' | 'CRITICAL';

export interface OrderPickupEvaluation {
  readyAt: Date;
  daysReady: number;
  stage: PickupAgingStage;
  sentCount: number;
  lastReminder: PickupReminderEntry | null;
  activeSnoozeUntil: string | null;
  isSnoozed: boolean;
  reachedMaxReminders: boolean;
  isDueToday: boolean;
  nextReminderInDays: number | null;
  nextReminderNumber: number;
}

export interface PendingPickupOrderItem {
  order: ServiceOrder;
  evaluation: OrderPickupEvaluation;
}

export interface OverduePickupBadgeSummary {
  total: number;
  alertCount: number;
  criticalCount: number;
  dueTodayCount: number;
  badgeCount: number;
}

export function normalizePickupReminderConfig(
  raw?: Partial<PickupReminderConfig> | null
): PickupReminderConfig {
  const firstRaw =
    raw?.first_alert_days !== undefined && raw?.first_alert_days !== null && Number.isFinite(Number(raw.first_alert_days))
      ? Number(raw.first_alert_days)
      : DEFAULT_PICKUP_REMINDER_CONFIG.first_alert_days;
  const firstAlertDays = Math.max(1, Math.round(firstRaw));

  const recurrenceRaw =
    raw?.recurrence_days !== undefined && raw?.recurrence_days !== null && Number.isFinite(Number(raw.recurrence_days))
      ? Number(raw.recurrence_days)
      : DEFAULT_PICKUP_REMINDER_CONFIG.recurrence_days;
  const recurrenceDays = Math.max(1, Math.round(recurrenceRaw));

  const maxRaw = raw?.max_reminders !== undefined && raw?.max_reminders !== null
    ? Number(raw.max_reminders)
    : DEFAULT_PICKUP_REMINDER_CONFIG.max_reminders;
  const maxReminders = Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.round(maxRaw) : DEFAULT_PICKUP_REMINDER_CONFIG.max_reminders;

  const critNum =
    raw?.critical_days !== undefined && raw?.critical_days !== null && Number.isFinite(Number(raw.critical_days))
      ? Number(raw.critical_days)
      : DEFAULT_PICKUP_REMINDER_CONFIG.critical_days;
  const criticalRaw = Math.max(2, Math.round(critNum));
  const criticalDays = Math.max(firstAlertDays + 1, criticalRaw);
  const dispatchMode =
    raw?.dispatch_mode === 'AUTO_WHATSAPP_API' ? 'AUTO_WHATSAPP_API' : 'MANUAL_WHATSAPP_WEB';

  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_PICKUP_REMINDER_CONFIG.enabled,
    first_alert_days: firstAlertDays,
    recurrence_days: recurrenceDays,
    max_reminders: maxReminders,
    critical_days: criticalDays,
    dispatch_mode: dispatchMode
  };
}

export function getOrderReadyDate(order: ServiceOrder): Date {
  const itemCompletedDates = (order.items || [])
    .map(it => it.completed_at)
    .filter((d): d is string => Boolean(d))
    .map(d => new Date(d).getTime())
    .filter(ms => Number.isFinite(ms));

  if (itemCompletedDates.length > 0) {
    return new Date(Math.max(...itemCompletedDates));
  }

  const fallbackIso =
    order.closed_at ||
    order.updated_at ||
    order.opened_at ||
    order.created_at;
  const parsed = new Date(fallbackIso);
  return Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

export function evaluateOrderPickupStatus(
  order: ServiceOrder,
  rawConfig?: Partial<PickupReminderConfig> | null,
  now: Date = new Date()
): OrderPickupEvaluation {
  const config = normalizePickupReminderConfig(rawConfig);
  const readyAt = getOrderReadyDate(order);
  const daysReady = Math.max(0, Math.floor((now.getTime() - readyAt.getTime()) / 86400000));

  const entries = Array.isArray(order.pickup_reminders) ? [...order.pickup_reminders] : [];
  entries.sort((a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime());

  const sentReminders = entries.filter(
    r => (r.channel === 'WHATSAPP_WEB' || r.channel === 'WHATSAPP_API') && r.status !== 'FAILED'
  );
  const sentCount = sentReminders.length;
  const lastReminder = sentReminders[0] || null;
  const daysSinceLastReminder = lastReminder
    ? Math.max(0, Math.floor((now.getTime() - new Date(lastReminder.sent_at).getTime()) / 86400000))
    : null;

  const latestWithSnooze = entries.find(r => Boolean(r.snooze_until));
  let activeSnoozeUntil: string | null = null;
  let isSnoozed = false;
  if (latestWithSnooze?.snooze_until) {
    const snoozeMs = new Date(latestWithSnooze.snooze_until).getTime();
    if (Number.isFinite(snoozeMs) && snoozeMs > now.getTime()) {
      isSnoozed = true;
      activeSnoozeUntil = latestWithSnooze.snooze_until;
    }
  }

  const stage: PickupAgingStage =
    daysReady >= config.critical_days
      ? 'CRITICAL'
      : daysReady >= config.first_alert_days
        ? 'ALERT'
        : 'ON_TIME';

  const reachedMaxReminders = config.max_reminders > 0 && sentCount >= config.max_reminders;
  const isDueToday =
    config.enabled &&
    !isSnoozed &&
    !reachedMaxReminders &&
    daysReady >= config.first_alert_days &&
    (sentCount === 0 || (daysSinceLastReminder !== null && daysSinceLastReminder >= config.recurrence_days));

  let nextReminderInDays: number | null = null;
  if (config.enabled && !reachedMaxReminders) {
    if (isSnoozed && activeSnoozeUntil) {
      nextReminderInDays = Math.max(
        1,
        Math.ceil((new Date(activeSnoozeUntil).getTime() - now.getTime()) / 86400000)
      );
    } else if (isDueToday) {
      nextReminderInDays = 0;
    } else if (sentCount === 0) {
      nextReminderInDays = Math.max(1, config.first_alert_days - daysReady);
    } else {
      nextReminderInDays = Math.max(1, config.recurrence_days - (daysSinceLastReminder ?? 0));
    }
  }

  return {
    readyAt,
    daysReady,
    stage,
    sentCount,
    lastReminder,
    activeSnoozeUntil,
    isSnoozed,
    reachedMaxReminders,
    isDueToday,
    nextReminderInDays,
    nextReminderNumber: sentCount + 1
  };
}

export function getPendingPickupOrders(
  orders: ServiceOrder[],
  rawConfig?: Partial<PickupReminderConfig> | null,
  now: Date = new Date()
): PendingPickupOrderItem[] {
  const config = normalizePickupReminderConfig(rawConfig);
  return orders
    .filter(order => order.status === 'PRONTA')
    .map(order => ({
      order,
      evaluation: evaluateOrderPickupStatus(order, config, now)
    }))
    .sort((a, b) => b.evaluation.daysReady - a.evaluation.daysReady);
}

/**
 * Resume as OS prontas em atraso de retirada.
 * `badgeCount` contabiliza apenas pendências acionáveis no dia (`isDueToday`)
 * ou OS em Atraso Crítico (`stage === 'CRITICAL'`), ocultando o badge de itens
 * em alerta que já foram avisados e ainda aguardam a recorrência/adiamento.
 */
export function getOverduePickupSummary(
  orders: ServiceOrder[],
  rawConfig?: Partial<PickupReminderConfig> | null,
  now: Date = new Date()
): OverduePickupBadgeSummary {
  const pending = getPendingPickupOrders(orders, rawConfig, now);
  let alertCount = 0;
  let criticalCount = 0;
  let dueTodayCount = 0;
  let badgeCount = 0;

  for (const item of pending) {
    if (item.evaluation.stage === 'ALERT') alertCount += 1;
    if (item.evaluation.stage === 'CRITICAL') criticalCount += 1;
    if (item.evaluation.isDueToday) dueTodayCount += 1;
    if (item.evaluation.isDueToday || item.evaluation.stage === 'CRITICAL') {
      badgeCount += 1;
    }
  }

  return {
    total: alertCount + criticalCount,
    alertCount,
    criticalCount,
    dueTodayCount,
    badgeCount
  };
}
