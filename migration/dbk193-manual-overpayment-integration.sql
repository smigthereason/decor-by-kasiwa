-- ISOLATED PRODUCTION CLONE ONLY. No payment provider calls. All test rows roll back.
-- Requires already enabled cloned DBK62/63/51/56/57 gates; never changes gates.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $fixture$
DECLARE
  tag text := md5(clock_timestamp()::text || random()::text);
  product text := 'dbk193-fixture-'||tag;
  store text := 'dbk193-store-'||tag;
  fingerprint text;
  k text;
  oid text;
  number text;
  ref text := 'DBK193-'||upper(tag);
  body jsonb;
  display jsonb;
  result jsonb;
  refund jsonb;
  idx int;
BEGIN
  SELECT seed_fingerprint INTO STRICT fingerprint FROM public.dbk51_stock_engine_config WHERE singleton AND writes_enabled;
  IF fingerprint IS NULL THEN RAISE EXCEPTION 'Clone must have seeded stock'; END IF;
  PERFORM public.dbk63_financial_gate();
  INSERT INTO public.dbk51_stock_balances(product_id,variant_id,location_id,on_hand,incoming,product_revision,inventory_revision,seed_fingerprint)
    VALUES(product,'',store,10,0,'fixture','fixture',fingerprint);
  FOR idx IN 1..4 LOOP
    k := substring(md5(tag||idx::text),1,24);
    oid := 'dbk62.order.'||k;
    number := 'DBK62-POS-'||k;
    body := jsonb_build_object('cashierConfirmed',true,'overpaymentApproved',idx IN (1,4),
      'order',jsonb_build_object('orderId',oid,'orderNumber',number,'channel','POS','storeId',store,'sellerId','fixture-cashier','currency','KES','deliveryMinor',0,'discountMinor',0,
        'items',jsonb_build_array(jsonb_build_object('productId',product,'storeId',store,'quantity',1,'unitPriceMinor',251975))),
      'payment',jsonb_build_object('orderId',oid,'provider','manual','providerReference',CASE WHEN idx=4 THEN ref||'-1' ELSE ref||'-'||idx END,'purpose','INITIAL','amountMinor',CASE WHEN idx IN (1,4) THEN 252000 WHEN idx=2 THEN 251975 ELSE 250000 END,'evidenceReference','cashier-confirmed-'||k));
    display := jsonb_build_object('customerName','Fixture customer','sellerName','Fixture cashier','sellerRole','ADMIN','storeName','Fixture store','paymentName','Fixture payer','paymentReference',body->'payment'->>'providerReference','internalReference','DBK-POS-'||k,'receiptNumber','RCT-'||number,'productNames',jsonb_build_array('Fixture product'),'lineDetails',jsonb_build_array(jsonb_build_object('category','Fixture','unitCost',100)),'deliveryLocation','In-store purchase','fulfilmentType','IN_STORE');
    IF idx=1 THEN
      BEGIN
        PERFORM public.dbk62_record_real_manual_sale('dbk62-manual-'||k,jsonb_set(body,'{overpaymentApproved}','false'),display);
        RAISE EXCEPTION 'fixture: unapproved excess accepted';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%overpayment requires cashier approval%' THEN RAISE; END IF;
      END;
      IF EXISTS(SELECT 1 FROM public.dbk56_pos_orders WHERE order_id=oid) OR (SELECT on_hand FROM public.dbk51_stock_balances WHERE product_id=product AND location_id=store)<>10 THEN RAISE EXCEPTION 'fixture: unapproved excess changed order or stock'; END IF;
    END IF;
    IF idx=4 THEN
      BEGIN
        PERFORM public.dbk62_record_real_manual_sale('dbk62-manual-'||k,body,display);
        RAISE EXCEPTION 'fixture: duplicate payment accepted';
      EXCEPTION WHEN unique_violation THEN NULL;
      END;
      IF EXISTS(SELECT 1 FROM public.dbk56_pos_orders WHERE order_id=oid) OR (SELECT on_hand FROM public.dbk51_stock_balances WHERE product_id=product AND location_id=store)<>7 THEN RAISE EXCEPTION 'fixture: duplicate changed order or stock'; END IF;
      CONTINUE;
    END IF;
    result := public.dbk62_record_real_manual_sale('dbk62-manual-'||k,body,display);
    IF result->>'stockCommitted' IS DISTINCT FROM 'true' OR (result->>'totalMinor')::bigint IS DISTINCT FROM 251975::bigint
      OR (result->>'overpaidMinor')::bigint IS DISTINCT FROM (CASE WHEN idx=1 THEN 25 ELSE 0 END)::bigint
      OR (result->>'balanceDueMinor')::bigint IS DISTINCT FROM (CASE WHEN idx=3 THEN 1975 ELSE 0 END)::bigint THEN RAISE EXCEPTION 'fixture: wrong result %',result; END IF;
    IF (public.dbk62_record_real_manual_sale('dbk62-manual-'||k,body,display)->>'replayed') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'fixture: replay not recognized'; END IF;
    IF (SELECT on_hand FROM public.dbk51_stock_balances WHERE product_id=product AND location_id=store)<>10-idx THEN RAISE EXCEPTION 'fixture: stock deducted twice'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.dbk56_pos_payments WHERE order_id=oid AND amount_minor=(body->'payment'->>'amountMinor')::bigint) THEN RAISE EXCEPTION 'fixture: received amount not preserved'; END IF;
    IF idx=1 THEN
      refund:=jsonb_build_object('orderId',oid,'receiptNumber','RCT-'||number,'refundMinor',252000,'reason','Fixture refund','restock',false,'manualRefundConfirmed',true,'manualRefundReference','DBK193-R-'||tag,'items','[]'::jsonb,'sellerId','fixture-cashier');
      BEGIN
        PERFORM public.dbk63_record_manual_refund('dbk63-refund-'||tag,refund);
        RAISE EXCEPTION 'fixture: refund included excess';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%Refund exceeds amount collected on receipt%' THEN RAISE; END IF;
      END;
      result := public.dbk63_record_manual_refund('dbk63-refund-'||tag,jsonb_set(refund,'{refundMinor}','251975'));
      IF (result->>'refundMinor')::bigint IS DISTINCT FROM 251975::bigint THEN RAISE EXCEPTION 'fixture: valid merchandise refund failed'; END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS DBK193: approved excess, unapproved rollback, exact/partial, replay, duplicate rollback, refund cap';
END
$fixture$;
ROLLBACK;
