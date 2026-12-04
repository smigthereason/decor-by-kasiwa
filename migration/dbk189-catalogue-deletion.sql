-- DBK189 completion candidate. Apply to an ISOLATED Neon branch first.
-- Keep history and zeroed identities; never delete paid orders or ledger rows.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
-- Refuse to replace an unexpected deployed correction implementation.
DO $$ BEGIN
 IF md5(pg_get_functiondef('public.dbk125_correct_inventory(text,text,bigint,bigint,text,text,text,text)'::regprocedure)) <> 'd84730989bf32edc726033a574c30619' THEN
   RAISE EXCEPTION 'DBK189 DBK125 definition differs from inspected export';
 END IF;
END $$;
ALTER TABLE public.dbk125_movement_corrections DROP CONSTRAINT dbk125_movement_corrections_actor_role_check;
ALTER TABLE public.dbk125_movement_corrections ADD CONSTRAINT dbk125_movement_corrections_actor_role_check CHECK (actor_role IN ('ADMIN','STORE','MANAGER') AND (actor_role <> 'MANAGER' OR correction_kind='VOID'));
CREATE OR REPLACE FUNCTION public.dbk125_correct_inventory(p_correction_id text, p_operation_id text, p_expected_quantity bigint, p_new_quantity bigint, p_reason text, p_actor_id text, p_actor_name text, p_actor_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_original public.dbk69_inventory_movements%ROWTYPE;
  v_existing public.dbk125_movement_corrections%ROWTYPE;
  v_effective bigint;
  v_original_qty bigint;
  v_delta bigint;
  v_src text;
  v_dst text;
  v_stock jsonb;
  v_count integer;
  v_on_hand bigint;
  v_incoming bigint;
BEGIN
  IF p_correction_id IS NULL OR p_correction_id !~ '^dbk125-[0-9a-f-]{36}$'
     OR p_operation_id IS NULL OR p_operation_id !~ '^dbk69-[0-9a-f-]{36}$'
     OR p_expected_quantity IS NULL OR p_expected_quantity <= 0
     OR p_new_quantity IS NULL OR p_new_quantity < 0 OR p_new_quantity > 1000000000
     OR p_new_quantity = p_expected_quantity
     OR p_actor_role IS NULL OR p_actor_role NOT IN ('ADMIN','STORE','MANAGER')
     OR (p_actor_role='MANAGER' AND p_new_quantity<>0)
     OR nullif(p_actor_id,'') IS NULL OR length(p_actor_id) > 200
     OR nullif(p_actor_name,'') IS NULL OR length(p_actor_name) > 200
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500
  THEN RAISE EXCEPTION 'DBK125_INVALID_CORRECTION'; END IF;

  SELECT * INTO STRICT v_original FROM public.dbk69_inventory_movements
    WHERE operation_id = p_operation_id;
  -- Uses the same product advisory lock as DBK-51 SALE/RETURN/RECEIVE/TRANSFER.
  -- All related stock writes serialize for this product, including other variants.
  PERFORM pg_advisory_xact_lock(hashtextextended('dbk51:'||v_original.product_id,51));
  SELECT * INTO v_original FROM public.dbk69_inventory_movements
    WHERE operation_id=p_operation_id FOR UPDATE;

  -- A retried correction ID returns its original result only for identical arguments.
  SELECT * INTO v_existing FROM public.dbk125_movement_corrections
    WHERE correction_id=p_correction_id;
  IF FOUND THEN
    IF v_existing.original_operation_id <> p_operation_id OR
       v_existing.previous_quantity <> p_expected_quantity OR
       v_existing.new_quantity <> p_new_quantity OR
       v_existing.reason <> btrim(p_reason) OR
       v_existing.actor_id <> p_actor_id OR
       v_existing.actor_name <> p_actor_name OR
       v_existing.actor_role <> p_actor_role THEN
      RAISE EXCEPTION 'DBK125_CORRECTION_ID_REUSED';
    END IF;
    RETURN v_existing.resulting_stock || jsonb_build_object('replayed',true);
  END IF;

  IF NOT EXISTS(SELECT 1 FROM public.dbk69_inventory_config WHERE singleton AND enabled) OR
     NOT EXISTS(SELECT 1 FROM public.dbk51_stock_engine_config
       WHERE singleton AND writes_enabled AND seed_fingerprint IS NOT NULL)
  THEN RAISE EXCEPTION 'DBK125_WRITE_GATE_OFF'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.dbk51_stock_operations
    WHERE operation_id=p_operation_id AND product_id=v_original.product_id
      AND variant_id=v_original.variant_id
      AND request_payload=v_original.request_payload
      AND operation_type=v_original.movement_type)
  THEN RAISE EXCEPTION 'DBK125_LEDGER_MISMATCH'; END IF;

  v_original_qty := v_original.quantity;
  SELECT coalesce((SELECT new_quantity FROM public.dbk125_movement_corrections
    WHERE original_operation_id=p_operation_id
    ORDER BY sequence_number DESC LIMIT 1),v_original_qty) INTO v_effective;
  IF v_effective=0 THEN RAISE EXCEPTION 'DBK125_ALREADY_VOIDED'; END IF;
  IF v_effective<>p_expected_quantity THEN RAISE EXCEPTION 'DBK125_STALE_QUANTITY'; END IF;
  v_delta := p_new_quantity - v_effective;
  v_src := v_original.request_payload->>'sourceStoreId';
  v_dst := v_original.request_payload->>'destinationStoreId';
  IF nullif(v_dst,'') IS NULL OR v_original.movement_type NOT IN ('PURCHASE','RECEIVE','TRANSFER')
    OR (v_original.movement_type='TRANSFER' AND
      (nullif(v_src,'') IS NULL OR v_src=v_dst))
    OR v_original.variant_id='__UNALLOCATED_VARIANT__'
  THEN RAISE EXCEPTION 'DBK125_INVALID_ORIGINAL'; END IF;

  IF v_original.movement_type='PURCHASE' THEN
    UPDATE public.dbk51_stock_balances
      SET incoming=incoming+v_delta,updated_at=now()
      WHERE product_id=v_original.product_id AND variant_id=v_original.variant_id
        AND location_id=v_dst AND incoming+v_delta >= 0;
    GET DIAGNOSTICS v_count=ROW_COUNT;
    IF v_count<>1 THEN RAISE EXCEPTION 'DBK125_INSUFFICIENT_INCOMING'; END IF;
  ELSIF v_original.movement_type='RECEIVE' THEN
    UPDATE public.dbk51_stock_balances
      SET incoming=incoming-v_delta,on_hand=on_hand+v_delta,updated_at=now()
      WHERE product_id=v_original.product_id AND variant_id=v_original.variant_id
        AND location_id=v_dst AND incoming-v_delta >= 0 AND on_hand+v_delta >= 0;
    GET DIAGNOSTICS v_count=ROW_COUNT;
    IF v_count<>1 THEN RAISE EXCEPTION 'DBK125_INSUFFICIENT_STOCK_OR_INCOMING'; END IF;
  ELSE
    UPDATE public.dbk51_stock_balances
      SET on_hand=on_hand-v_delta,updated_at=now()
      WHERE product_id=v_original.product_id AND variant_id=v_original.variant_id
        AND location_id=v_src AND on_hand-v_delta >= 0;
    GET DIAGNOSTICS v_count=ROW_COUNT;
    IF v_count<>1 THEN RAISE EXCEPTION 'DBK125_INSUFFICIENT_SOURCE_STOCK'; END IF;
    UPDATE public.dbk51_stock_balances
      SET on_hand=on_hand+v_delta,updated_at=now()
      WHERE product_id=v_original.product_id AND variant_id=v_original.variant_id
        AND location_id=v_dst AND on_hand+v_delta >= 0;
    GET DIAGNOSTICS v_count=ROW_COUNT;
    IF v_count<>1 THEN RAISE EXCEPTION 'DBK125_INSUFFICIENT_DESTINATION_STOCK'; END IF;
  END IF;

  SELECT on_hand,incoming INTO STRICT v_on_hand,v_incoming
    FROM public.dbk51_stock_balances
    WHERE product_id=v_original.product_id AND variant_id=v_original.variant_id AND location_id=v_dst;
  v_stock := jsonb_build_object('ok',true,'originalOperationId',p_operation_id,
    'originalQuantity',v_original_qty,'previousQuantity',v_effective,
    'newQuantity',p_new_quantity,'voided',p_new_quantity=0,'replayed',false,
    'locationOnHand',v_on_hand,'locationIncoming',v_incoming);
  INSERT INTO public.dbk125_movement_corrections(
    correction_id,original_operation_id,correction_kind,original_quantity,
    previous_quantity,new_quantity,product_id,variant_id,source_location_id,
    destination_location_id,movement_type,reason,actor_id,actor_name,actor_role,
    resulting_stock)
  VALUES(p_correction_id,p_operation_id,CASE WHEN p_new_quantity=0 THEN 'VOID' ELSE 'EDIT' END,
    v_original_qty,v_effective,p_new_quantity,v_original.product_id,v_original.variant_id,
    v_src,v_dst,v_original.movement_type,btrim(p_reason),p_actor_id,p_actor_name,
    p_actor_role,v_stock);
  RETURN v_stock;
END;
$function$;

CREATE TABLE public.dbk189_catalogue_deletions (
 product_id text NOT NULL,
 variant_scope text NOT NULL, -- '*' = whole product, otherwise exact variant key
 actor_id text NOT NULL,
 actor_name text NOT NULL,
 actor_role text NOT NULL CHECK (actor_role IN ('ADMIN','STORE','MANAGER')),
 before_balances jsonb NOT NULL CHECK (jsonb_typeof(before_balances)='array'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(product_id,variant_scope)
);
CREATE TRIGGER dbk189_deletion_audit_immutable BEFORE UPDATE OR DELETE ON public.dbk189_catalogue_deletions FOR EACH ROW EXECUTE FUNCTION public.dbk125_reject_audit_mutation();

CREATE FUNCTION public.dbk189_is_deleted(p_product text,p_variant text) RETURNS boolean LANGUAGE sql VOLATILE AS $$
 SELECT EXISTS(SELECT 1 FROM public.dbk189_catalogue_deletions WHERE product_id=p_product AND (variant_scope='*' OR variant_scope=p_variant))
$$;
-- Protect every balance writer, including allocation, registration and correction.
CREATE FUNCTION public.dbk189_guard_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.product_id,NEW.variant_id,NEW.location_id) IS DISTINCT FROM (OLD.product_id,OLD.variant_id,OLD.location_id) THEN
   RAISE EXCEPTION 'DBK189_STOCK_IDENTITY_IMMUTABLE';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('dbk51:'||NEW.product_id,51));
 IF public.dbk189_is_deleted(NEW.product_id,NEW.variant_id) THEN
   RAISE EXCEPTION 'DBK189_DELETED_STOCK_IDENTITY';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dbk189_guard_balance BEFORE INSERT OR UPDATE ON public.dbk51_stock_balances FOR EACH ROW EXECUTE FUNCTION public.dbk189_guard_balance();

-- Lock checkout initiation against deletion. Do not intercept payment callbacks.
CREATE FUNCTION public.dbk189_guard_checkout_lines(p_lines jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v record;
BEGIN
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'DBK189_INVALID_CHECKOUT_LINES'; END IF;
 FOR v IN SELECT DISTINCT x->>'productId' AS product_id,coalesce(x->>'variantId','') AS variant_id FROM jsonb_array_elements(p_lines) x ORDER BY 1,2 LOOP
   IF nullif(v.product_id,'') IS NULL THEN RAISE EXCEPTION 'DBK189_INVALID_CHECKOUT_IDENTITY'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('dbk51:'||v.product_id,51));
   IF public.dbk189_is_deleted(v.product_id,v.variant_id) OR (v.variant_id='' AND EXISTS(SELECT 1 FROM public.dbk189_catalogue_deletions WHERE product_id=v.product_id)) THEN RAISE EXCEPTION 'DBK189_DELETED_CHECKOUT_ITEM'; END IF;
 END LOOP;
END $$;
CREATE FUNCTION public.dbk189_guard_online_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM public.dbk189_guard_checkout_lines(NEW.snapshot->'lines'); RETURN NEW; END $$;
CREATE TRIGGER dbk189_guard_online_checkout BEFORE INSERT ON public.dbk64_online_orders FOR EACH ROW EXECUTE FUNCTION public.dbk189_guard_online_checkout();
CREATE TRIGGER dbk189_guard_daraja_checkout BEFORE INSERT ON public.dbk68_daraja_orders FOR EACH ROW EXECUTE FUNCTION public.dbk189_guard_online_checkout();
CREATE FUNCTION public.dbk189_guard_wa_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN PERFORM public.dbk189_guard_checkout_lines(NEW.cart_snapshot);
 ELSIF NEW.status='starting' AND OLD.status IS DISTINCT FROM NEW.status THEN PERFORM public.dbk189_guard_checkout_lines(NEW.cart_snapshot);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dbk189_guard_wa_checkout BEFORE INSERT OR UPDATE OF status ON public.dbk36_wa_prod_payment_orders FOR EACH ROW EXECUTE FUNCTION public.dbk189_guard_wa_checkout();

CREATE FUNCTION public.dbk189_contains_product(p_lines jsonb,p_product text,p_scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_lines)='array' THEN p_lines ELSE '[]'::jsonb END) x
  WHERE x->>'productId'=p_product AND (p_scope='*' OR coalesce(x->>'variantId','') IN ('',p_scope)))
$$;
CREATE FUNCTION public.dbk189_delete_catalogue_stock(p_product text,p_scope text,p_actor text,p_name text,p_role text,p_expected jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_prior jsonb; v_before jsonb;
BEGIN
 IF nullif(p_product,'') IS NULL OR length(p_product)>200 OR p_scope IS NULL OR (p_scope <> '*' AND p_scope !~ '^[A-Za-z0-9._-]{1,100}$') OR p_scope='__UNALLOCATED_VARIANT__'
 OR nullif(p_actor,'') IS NULL OR length(p_actor)>200 OR nullif(p_name,'') IS NULL OR length(p_name)>200 OR p_role IS NULL OR p_role NOT IN ('ADMIN','STORE','MANAGER') THEN
   RAISE EXCEPTION 'DBK189_INVALID_DELETION'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('dbk51:'||p_product,51));
 IF NOT EXISTS(SELECT 1 FROM public.dbk69_inventory_config WHERE singleton AND enabled) OR NOT EXISTS(SELECT 1 FROM public.dbk51_stock_engine_config WHERE singleton AND writes_enabled AND seed_fingerprint IS NOT NULL) OR EXISTS(SELECT 1 FROM public.dbk74_freeze_control WHERE singleton AND active) THEN RAISE EXCEPTION 'DBK189_WRITE_GATE_OFF'; END IF;
 SELECT before_balances INTO v_prior FROM public.dbk189_catalogue_deletions WHERE product_id=p_product AND variant_scope=p_scope;
 IF FOUND THEN RETURN jsonb_build_object('ok',true,'replayed',true,'before',v_prior); END IF;
 IF p_scope<>'*' AND public.dbk189_is_deleted(p_product,p_scope) THEN RAISE EXCEPTION 'DBK189_PRODUCT_ALREADY_DELETED'; END IF;
 -- Conservatively block unresolved payment/stock/fulfilment. Do not discard payment history.
 IF EXISTS(SELECT 1 FROM public.dbk64_online_orders o LEFT JOIN public.dbk65_online_fulfilment f ON f.order_id=o.order_id WHERE public.dbk189_contains_product(o.snapshot->'lines',p_product,p_scope) AND (o.payment_status='PENDING' OR (o.payment_status='PAID' AND (o.stock_status<>'COMMITTED' OR coalesce(f.status,'')<>'delivered'))))
 OR EXISTS(SELECT 1 FROM public.dbk68_daraja_orders o WHERE public.dbk189_contains_product(o.snapshot->'lines',p_product,p_scope) AND (o.payment_status IN ('CREATED','STARTING','PENDING') OR (o.payment_status='PAID' AND o.stock_status<>'COMMITTED')))
 OR EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders o WHERE public.dbk189_contains_product(o.cart_snapshot,p_product,p_scope) AND (o.status IN ('starting','prompt_sent','review_required') OR (o.status='paid' AND (o.stock_state<>'COMMITTED' OR NOT EXISTS(SELECT 1 FROM public.dbk136_wa_workflow w WHERE w.reference=o.reference AND w.stage='DONE') AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_stock_fulfillment f WHERE f.reference=o.reference AND f.fulfillment_state='HANDED_OVER')))))
 OR EXISTS(SELECT 1 FROM public.dbk36_wa_paid_intake o WHERE public.dbk189_contains_product(o.cart_snapshot,p_product,p_scope) AND o.intake_status<>'HANDLED_MANUALLY' AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_stock_fulfillment f WHERE f.reference=o.reference AND f.stock_state='COMMITTED' AND (f.fulfillment_state='HANDED_OVER' OR EXISTS(SELECT 1 FROM public.dbk136_wa_workflow w WHERE w.reference=o.reference AND w.stage='DONE'))))
 OR EXISTS(SELECT 1 FROM public.dbk36_wa_stock_fulfillment o WHERE public.dbk189_contains_product(o.cart_snapshot,p_product,p_scope) AND (o.stock_state<>'COMMITTED' OR (o.fulfillment_state<>'HANDED_OVER' AND NOT EXISTS(SELECT 1 FROM public.dbk136_wa_workflow w WHERE w.reference=o.reference AND w.stage='DONE'))))
 THEN RAISE EXCEPTION 'DBK189_OUTSTANDING_ORDER'; END IF;
 -- Lock and snapshot the exact live rows before clearing both quantities.
 PERFORM 1 FROM public.dbk51_stock_balances WHERE product_id=p_product AND (p_scope='*' OR variant_id=p_scope) ORDER BY variant_id,location_id FOR UPDATE;
 SELECT jsonb_agg(jsonb_build_object('variantId',variant_id,'locationId',location_id,'onHand',on_hand,'incoming',incoming) ORDER BY variant_id,location_id) INTO v_before
 FROM public.dbk51_stock_balances WHERE product_id=p_product AND (p_scope='*' OR variant_id=p_scope);
 IF v_before IS NULL THEN RAISE EXCEPTION 'DBK189_STOCK_IDENTITY_MISSING'; END IF;
 IF v_before IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'DBK189_STOCK_CHANGED'; END IF;
 -- Skip already zeroed identities (including previously deleted variants).
 UPDATE public.dbk51_stock_balances SET on_hand=0,incoming=0,updated_at=now() WHERE product_id=p_product AND (p_scope='*' OR variant_id=p_scope) AND (on_hand<>0 OR incoming<>0);
 INSERT INTO public.dbk189_catalogue_deletions(product_id,variant_scope,actor_id,actor_name,actor_role,before_balances) VALUES(p_product,p_scope,p_actor,p_name,p_role,v_before);
 RETURN jsonb_build_object('ok',true,'replayed',false,'before',v_before);
END $$;
COMMIT;
