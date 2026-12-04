-- Isolated Neon branch only, after migration. All test data rolls back.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$
DECLARE
 p text := 'dbk189-test-'||md5(random()::text||clock_timestamp()::text);
 v_source public.dbk51_stock_balances%ROWTYPE;
 v_before jsonb; v_result jsonb; v_count integer;
 v_move text := 'dbk69-'||gen_random_uuid()::text;
 v_correction text := 'dbk125-'||gen_random_uuid()::text;
BEGIN
 SELECT * INTO STRICT v_source FROM public.dbk51_stock_balances LIMIT 1;
 INSERT INTO public.dbk51_stock_balances(product_id,variant_id,location_id,on_hand,incoming,product_revision,inventory_revision,seed_fingerprint)
 VALUES(p,'a','test-location-1',4,3,v_source.product_revision,v_source.inventory_revision,v_source.seed_fingerprint),
       (p,'a','test-location-2',2,1,v_source.product_revision,v_source.inventory_revision,v_source.seed_fingerprint),
       (p,'b','test-location-1',8,5,v_source.product_revision,v_source.inventory_revision,v_source.seed_fingerprint);
 PERFORM public.dbk69_apply_inventory(v_move,jsonb_build_object('type','PURCHASE','productId',p,'variantId','b','quantity',2,'destinationStoreId','test-location-1'),jsonb_build_object('actorId','test-user','actorName','Test User','productName','DBK189 fixture','unitCost','0','note','integration test'));
 BEGIN
   PERFORM public.dbk125_correct_inventory(v_correction,v_move,2,1,'test edit denied','test-user','Test User','MANAGER');
   RAISE EXCEPTION 'ASSERT manager edit permitted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%DBK125_INVALID_CORRECTION%' THEN RAISE; END IF; END;
 PERFORM public.dbk125_correct_inventory(v_correction,v_move,2,0,'test void allowed','test-user','Test User','MANAGER');
 IF NOT EXISTS(SELECT 1 FROM public.dbk125_movement_corrections WHERE correction_id=v_correction AND actor_role='MANAGER' AND new_quantity=0) THEN RAISE EXCEPTION 'ASSERT manager audit missing'; END IF;
 SELECT jsonb_agg(jsonb_build_object('variantId',variant_id,'locationId',location_id,'onHand',on_hand,'incoming',incoming) ORDER BY variant_id,location_id) INTO v_before FROM public.dbk51_stock_balances WHERE product_id=p AND variant_id='a';
 BEGIN
   PERFORM public.dbk189_delete_catalogue_stock(p,'a','test-user','Test User','MANAGER','[]'::jsonb);
   RAISE EXCEPTION 'ASSERT stale preview accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%DBK189_STOCK_CHANGED%' THEN RAISE; END IF; END;
 v_result:=public.dbk189_delete_catalogue_stock(p,'a','test-user','Test User','MANAGER',v_before);
 IF v_result->>'ok'<>'true' OR EXISTS(SELECT 1 FROM public.dbk51_stock_balances WHERE product_id=p AND variant_id='a' AND (on_hand<>0 OR incoming<>0)) THEN RAISE EXCEPTION 'ASSERT variant stock not zero'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dbk51_stock_balances WHERE product_id=p AND variant_id='b' AND on_hand=8 AND incoming=5) THEN RAISE EXCEPTION 'ASSERT sibling affected'; END IF;
 v_result:=public.dbk189_delete_catalogue_stock(p,'a','test-user','Test User','MANAGER',v_before);
 IF v_result->>'replayed'<>'true' THEN RAISE EXCEPTION 'ASSERT retry not idempotent'; END IF;
 BEGIN
   UPDATE public.dbk51_stock_balances SET on_hand=1 WHERE product_id=p AND variant_id='a';
   RAISE EXCEPTION 'ASSERT stock resurrection permitted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%DBK189_DELETED_STOCK_IDENTITY%' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.dbk189_guard_checkout_lines(jsonb_build_array(jsonb_build_object('productId',p,'variantId','a')));
   RAISE EXCEPTION 'ASSERT deleted checkout permitted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%DBK189_DELETED_CHECKOUT_ITEM%' THEN RAISE; END IF; END;
 PERFORM public.dbk189_guard_checkout_lines(jsonb_build_array(jsonb_build_object('productId',p,'variantId','b')));
 SELECT jsonb_agg(jsonb_build_object('variantId',variant_id,'locationId',location_id,'onHand',on_hand,'incoming',incoming) ORDER BY variant_id,location_id) INTO v_before FROM public.dbk51_stock_balances WHERE product_id=p;
 PERFORM public.dbk189_delete_catalogue_stock(p,'*','test-user','Test User','STORE',v_before);
 IF EXISTS(SELECT 1 FROM public.dbk51_stock_balances WHERE product_id=p AND (on_hand<>0 OR incoming<>0)) THEN RAISE EXCEPTION 'ASSERT whole product stock not zero'; END IF;
 SELECT count(*) INTO v_count FROM public.dbk189_catalogue_deletions WHERE product_id=p;
 IF v_count<>2 OR NOT EXISTS(SELECT 1 FROM public.dbk69_inventory_movements WHERE operation_id=v_move) THEN RAISE EXCEPTION 'ASSERT ledger or audit missing'; END IF;
 RAISE NOTICE 'PASS: DBK189 stock deletion, idempotency, sibling preservation, checkout guard, and Manager void';
END $$;
ROLLBACK;
