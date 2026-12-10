-- ISOLATED NEON BRANCH ONLY. Synthetic fixture; always rollback.
BEGIN;
DO $test$
DECLARE w text:='254100000019'; n integer;
BEGIN
 IF EXISTS(SELECT 1 FROM public.dbk36_wa_conversations WHERE wa_id=w) THEN RAISE EXCEPTION 'Fixture identity already exists'; END IF;
 INSERT INTO public.dbk36_wa_conversations(wa_id,mode) VALUES(w,'human');
 INSERT INTO public.dbk36_wa_carts(wa_id) VALUES(w);
 INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,variant_id,quantity) VALUES(w,'dbk198-fixture','pink',1),(w,'dbk198-fixture','black',1);
 SELECT count(*) INTO n FROM public.dbk36_wa_cart_items WHERE wa_id=w;
 IF n<>2 THEN RAISE EXCEPTION 'Expected two distinct variants'; END IF;
 BEGIN
  INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,variant_id,quantity) VALUES(w,'dbk198-fixture','pink',1);
  RAISE EXCEPTION 'Duplicate variant was accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 DELETE FROM public.dbk36_wa_cart_items WHERE wa_id=w AND product_id='dbk198-fixture' AND variant_id='pink';
 SELECT count(*) INTO n FROM public.dbk36_wa_cart_items WHERE wa_id=w AND variant_id='black' AND quantity=1;
 IF n<>1 THEN RAISE EXCEPTION 'Sibling variant was lost'; END IF;
 RAISE NOTICE 'PASS DBK198: separate variants, duplicate rejection, sibling preservation';
END $test$;
ROLLBACK;
