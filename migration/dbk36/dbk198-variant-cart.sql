-- DBK198: only WhatsApp cart identity. Apply on isolated branch first.
-- Deploy compatible DBK198 app before production migration; pause pilot checkout during change.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.dbk36_wa_cart_items IN ACCESS EXCLUSIVE MODE;
DO $dbk198$
DECLARE n text; definition text;
BEGIN
 SELECT conname,pg_get_constraintdef(oid) INTO STRICT n,definition FROM pg_constraint
 WHERE conrelid='public.dbk36_wa_cart_items'::regclass AND contype='p';
 IF definition='PRIMARY KEY (wa_id, product_id, variant_id)' THEN
  RAISE NOTICE 'DBK198_ALREADY_APPLIED'; RETURN;
 END IF;
 IF definition<>'PRIMARY KEY (wa_id, product_id)' THEN RAISE EXCEPTION 'DBK198_ABORT: unexpected cart primary key'; END IF;
 IF EXISTS(SELECT 1 FROM pg_index WHERE indrelid='public.dbk36_wa_cart_items'::regclass AND indisunique AND NOT indisprimary) THEN
  RAISE EXCEPTION 'DBK198_ABORT: additional unique cart index requires review';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.dbk36_wa_cart_items'::regclass AND attname='variant_id' AND attnotnull AND NOT attisdropped) THEN RAISE EXCEPTION 'DBK198_ABORT: variant_id must be NOT NULL'; END IF;
 EXECUTE format('ALTER TABLE public.dbk36_wa_cart_items DROP CONSTRAINT %I',n);
 EXECUTE format('ALTER TABLE public.dbk36_wa_cart_items ADD CONSTRAINT %I PRIMARY KEY (wa_id, product_id, variant_id)',n);
 RAISE NOTICE 'DBK198_APPLIED: variant-aware cart identity';
END $dbk198$;
COMMIT;
