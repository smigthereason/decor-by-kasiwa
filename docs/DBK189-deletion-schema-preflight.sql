-- DBK189: read-only inspection of deployed deletion dependencies.
-- Run in Neon SQL Editor, production branch or a fresh branch cloned from it.
-- No migration, DDL, UPDATE, DELETE, payment/customer records or credentials.
WITH relevant_tables AS (
  SELECT c.oid, n.nspname, c.relname
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
    AND (
      c.relname ~ '^dbk(51|54|55|56|57|60|62|63|64|65|68|69|74|103|107|108|120|125|136|151)_'
      OR c.relname ~ '^dbk36_wa_(prod_payment_orders|paid_intake|stock_fulfillment|cart_items|carts)$'
      OR c.relname ~* '(reservation|fulfilment|fulfillment|refund|stock_balance|inventory_movement|order_line)'
    )
), relevant_functions AS (
  SELECT p.oid, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) AS args
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname='public' AND p.prokind='f'
    AND (
      p.proname ~ '^dbk(51|69|120|125|151)_'
      OR p.prosrc ~* '(dbk51_stock_balances|dbk51_apply_stock|dbk51_stock_operations)'
      OR p.proname IN ('dbk64_create_pending_checkout','dbk68_create_pending','dbk55_record_paid_pos','dbk62_record_manual_sale','dbk36_wa_record_paid_intake','dbk36_wa_stock_claim','dbk36_wa_stock_finish')
    )
)
SELECT section, object_name, details
FROM (
  SELECT '01 TABLE'::text AS section, t.relname::text AS object_name,
    jsonb_build_object(
      'columns', (SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull) ORDER BY a.attnum)
                  FROM pg_catalog.pg_attribute a WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped),
      'constraints', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.conname,'definition',pg_catalog.pg_get_constraintdef(c.oid)) ORDER BY c.conname),'[]'::jsonb)
                      FROM pg_catalog.pg_constraint c WHERE c.conrelid=t.oid),
      'triggers', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',g.tgname,'enabled',g.tgenabled,'definition',pg_catalog.pg_get_triggerdef(g.oid)) ORDER BY g.tgname),'[]'::jsonb)
                   FROM pg_catalog.pg_trigger g WHERE g.tgrelid=t.oid AND NOT g.tgisinternal)
    ) AS details
  FROM relevant_tables t
  UNION ALL
  SELECT '02 FUNCTION', f.proname || '(' || f.args || ')',
    jsonb_build_object('definition',pg_catalog.pg_get_functiondef(f.oid))
  FROM relevant_functions f
  UNION ALL
  SELECT '03 STOCK FK', c.conname::text,
    jsonb_build_object('from_table',c.conrelid::regclass::text,'to_table',c.confrelid::regclass::text,'definition',pg_catalog.pg_get_constraintdef(c.oid))
  FROM pg_catalog.pg_constraint c
  WHERE c.contype='f' AND (c.conrelid IN (SELECT oid FROM relevant_tables WHERE relname ~ '^dbk(51|69|125|151)_')
    OR c.confrelid IN (SELECT oid FROM relevant_tables WHERE relname ~ '^dbk(51|69|125|151)_'))
) report
ORDER BY section,object_name;
