-- DBK193: extend the live manual POS contract, without replacing earlier live fixes.
-- Run on a fresh isolated production clone first. No rows, gates, or grants changed.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $dbk193$
DECLARE
  sale text := pg_get_functiondef(to_regprocedure('public.dbk62_record_real_manual_sale(text,jsonb,jsonb)'));
  child text := pg_get_functiondef(to_regprocedure('public.dbk57_record_manual_sale(text,jsonb)'));
  payment text := pg_get_functiondef(to_regprocedure('public.dbk56_record_pos_payment(text,jsonb)'));
  refund text := pg_get_functiondef(to_regprocedure('public.dbk63_record_manual_refund(text,jsonb)'));
  old_sale text := $old$p_payload->'overpaymentApproved' IS NOT NULL AND p_payload->'overpaymentApproved' <> 'false'::jsonb$old$;
  new_sale text := $new$(p_payload ? 'overpaymentApproved' AND jsonb_typeof(p_payload->'overpaymentApproved') IS DISTINCT FROM 'boolean')$new$;
  old_refund text := 'v_order.balance_due_minor<>0 OR v_order.collected_minor<>v_order.total_minor';
  new_refund text := 'v_order.balance_due_minor<>0 OR v_order.collected_minor<v_order.total_minor';
  old_cap text := 'v_returned+v_refund>v_order.collected_minor';
  new_cap text := 'v_returned+v_refund>least(v_order.collected_minor,v_order.total_minor)';
  old_msg text := 'Only fully paid exact-amount manual POS orders can be refunded';
  new_msg text := 'Only fully paid manual POS orders can be refunded; excess is reconciled separately';
BEGIN
  PERFORM pg_advisory_xact_lock(193,62);
  IF sale IS NULL OR child IS NULL OR payment IS NULL OR refund IS NULL
    OR position('public.dbk57_record_manual_sale(p_request_key, p_payload)' IN sale)=0
    OR position('public.dbk62_cutover_config' IN sale)=0
    OR position('INSERT INTO public.dbk62_manual_sales' IN sale)=0
    OR position('Conflicting DBK-62 idempotency replay' IN sale)=0
    OR position($guard$v_paid > v_total AND p_payload->'overpaymentApproved' IS DISTINCT FROM 'true'::jsonb$guard$ IN child)=0
    OR position('public.dbk54_apply_stock_batch' IN child)=0
    OR position('public.dbk56_record_pos_payment' IN child)=0
    OR position('v_amount::bigint>v_order.balance_due_minor' IN payment)=0
    OR position('INSERT INTO public.dbk56_pos_payments' IN payment)=0
    OR position('public.dbk63_financial_gate' IN refund)=0
    OR position('public.dbk54_apply_stock_batch' IN refund)=0
    OR position('Conflicting refund idempotency replay' IN refund)=0
  THEN RAISE EXCEPTION 'DBK193_ABORT: deployed financial functions differ from expected contract'; END IF;
  IF position(new_sale IN sale)>0 AND position(new_refund IN refund)>0 AND position(new_cap IN refund)>0
     AND position(old_sale IN sale)=0 AND position(old_refund IN refund)=0 AND position(old_cap IN refund)=0
  THEN RAISE NOTICE 'DBK193_ALREADY_APPLIED'; RETURN; END IF;
  IF (length(sale)-length(replace(sale,old_sale,'')))/length(old_sale) <> 1
    OR (length(refund)-length(replace(refund,old_refund,'')))/length(old_refund) <> 1
    OR (length(refund)-length(replace(refund,old_cap,'')))/length(old_cap) <> 1
    OR (length(refund)-length(replace(refund,old_msg,'')))/length(old_msg) <> 1
    OR position(new_sale IN sale)>0 OR position(new_refund IN refund)>0 OR position(new_cap IN refund)>0
  THEN RAISE EXCEPTION 'DBK193_ABORT: unexpected or partially applied function definition'; END IF;
  -- Only these exact fragments change. Existing receipt fix and delivery guards are preserved.
  EXECUTE replace(sale,old_sale,new_sale);
  EXECUTE replace(replace(replace(refund,old_refund,new_refund),old_cap,new_cap),old_msg,new_msg);
  RAISE NOTICE 'DBK193_APPLIED: approval delegated to DBK57; merchandise refunds capped at sale total';
END
$dbk193$;
COMMIT;
