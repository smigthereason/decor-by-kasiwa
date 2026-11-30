-- Read-only diagnostic. No payment, order or stock changes.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH bounds AS (
 SELECT '2026-11-01T00:00:00+03:00'::timestamptz AS start_at,
        '2026-12-01T00:00:00+03:00'::timestamptz AS end_at
), orders AS (
 SELECT 'Paystack' AS source, o.payment_status, o.stock_status,
 EXISTS(SELECT 1 FROM public.dbk55_paid_pos_settlements p
  WHERE p.order_id=o.order_id AND p.payment_provider='paystack' AND p.financial_status='PAID'
  AND p.provider_payment_id=o.provider_transaction_id AND p.provider_receipt=o.provider_transaction_id
  AND p.amount_minor=o.amount_minor AND p.currency='KES') AS settlement_matches
 FROM public.dbk64_online_orders o CROSS JOIN bounds b WHERE o.created_at>=b.start_at AND o.created_at<b.end_at
 UNION ALL
 SELECT 'M-PESA', o.payment_status, o.stock_status,
 EXISTS(SELECT 1 FROM public.dbk55_paid_pos_settlements p
  WHERE p.order_id=o.order_id AND p.payment_provider='daraja' AND p.financial_status='PAID'
  AND p.provider_payment_id=o.checkout_id AND p.provider_receipt=o.receipt_number
  AND p.amount_minor=o.amount_minor AND p.currency='KES')
 FROM public.dbk68_daraja_orders o CROSS JOIN bounds b WHERE o.created_at>=b.start_at AND o.created_at<b.end_at
)
SELECT source, count(*) AS records,
 count(*) FILTER (WHERE payment_status='PAID' AND stock_status<>'COMMITTED') AS previously_blocking_paid_rows,
 count(*) FILTER (WHERE payment_status='PAID' AND stock_status='REVIEW_REQUIRED' AND settlement_matches) AS verified_review_rows,
 count(*) FILTER (WHERE payment_status='PAID' AND stock_status<>'COMMITTED' AND NOT (stock_status='REVIEW_REQUIRED' AND settlement_matches)) AS still_blocking_rows
FROM orders GROUP BY source ORDER BY source;
WITH bounds AS (SELECT '2026-11-01T00:00:00+03:00'::timestamptz AS start_at,'2026-12-01T00:00:00+03:00'::timestamptz AS end_at)
SELECT 'manual' AS source,count(*) AS records FROM public.dbk62_manual_sales s JOIN public.dbk56_pos_orders o ON o.order_id=s.order_id CROSS JOIN bounds b WHERE o.created_at>=b.start_at AND o.created_at<b.end_at
UNION ALL SELECT 'refunds',count(*) FROM public.dbk63_pos_refunds r CROSS JOIN bounds b WHERE r.recorded_at>=b.start_at AND r.recorded_at<b.end_at
UNION ALL SELECT 'WhatsApp',count(*) FROM public.dbk36_wa_prod_payment_orders o CROSS JOIN bounds b WHERE o.status='paid' AND o.paid_at>=b.start_at AND o.paid_at<b.end_at;
ROLLBACK;
