-- ============================================================================
-- MIGRATION 0038: BACKFILL SERVICE_ORDER_ITEMS.COMPLETED_AT FROM HISTORY
-- Restores the actual technician bench completion timestamp on items whose
-- completed_at was null or overwritten at counter delivery time.
-- ============================================================================

WITH latest_tech_completion AS (
  SELECT DISTINCT ON (h.item_id)
    h.item_id,
    h.created_at AS tech_completed_at
  FROM public.order_status_history h
  JOIN public.service_order_items i ON i.id = h.item_id
  JOIN public.service_orders o ON o.id = i.service_order_id
  WHERE (
    UPPER(COALESCE(h.new_status, '')) IN ('FINALIZADO', 'CONCLUIDO', 'COM_PROBLEMA')
    OR EXISTS (
      SELECT 1
      FROM public.workflow_states ws
      WHERE ws.code = h.new_status
        AND (ws.is_final = TRUE OR ws.stage_type = 'CONCLUIDO')
    )
  )
    AND h.created_at <= COALESCE(o.delivered_at, o.closed_at, NOW())
  ORDER BY h.item_id, h.created_at DESC
)
UPDATE public.service_order_items i
SET completed_at = ltc.tech_completed_at
FROM latest_tech_completion ltc
JOIN public.service_orders o ON o.id = (
  SELECT soi.service_order_id FROM public.service_order_items soi WHERE soi.id = ltc.item_id
)
WHERE i.id = ltc.item_id
  AND (
    i.completed_at IS NULL
    OR (
      o.status = 'ENTREGUE'
      AND COALESCE(o.delivered_at, o.closed_at) IS NOT NULL
      AND ABS(EXTRACT(EPOCH FROM (i.completed_at - COALESCE(o.delivered_at, o.closed_at)))) < 5
    )
  );
