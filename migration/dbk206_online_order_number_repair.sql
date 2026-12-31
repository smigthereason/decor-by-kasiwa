-- DBK206: repair the DBK135 online COM order counter after crossing four digits.
-- Run on the verified production Neon database in one transaction.
-- No orders, stock balances, payments, references, or existing numbering are rewritten.
BEGIN;

-- Preserve every existing annual seed, never move any counter backwards.
-- The original DBK135 seed includes the legacy Sanity high-water mark.
WITH used AS (
  SELECT substring(order_number from '-([0-9]{4})$')::integer AS order_year,
         max(substring(order_number from '^DBK-COM-([0-9]+)-[0-9]{4}$')::numeric) AS highest
  FROM public.dbk64_online_orders
  WHERE order_number ~ '^DBK-COM-[0-9]+-[0-9]{4}$'
  GROUP BY 1
)
UPDATE public.dbk135_online_order_sequence AS seq
SET last_number = used.highest::bigint, updated_at = now()
FROM used
WHERE seq.order_year = used.order_year AND used.highest > seq.last_number;

CREATE OR REPLACE FUNCTION public.dbk135_next_online_order_number()
RETURNS text LANGUAGE plpgsql AS $func$
DECLARE
  v_year integer;
  v_next bigint;
  v_used numeric;
  v_order text;
BEGIN
  v_year := extract(year from timezone('Africa/Nairobi', transaction_timestamp()))::integer;
  -- The same row lock serializes every allocator, including old Vercel instances.
  -- Keep the verified annual seed requirement; never silently restart from zero.
  UPDATE public.dbk135_online_order_sequence
  SET last_number = last_number + 1, updated_at = now()
  WHERE order_year = v_year AND last_number < 999999999
  RETURNING last_number INTO v_next;
  IF v_next IS NULL THEN
    RAISE EXCEPTION 'Annual online order number sequence has not been seeded or is exhausted; refuse checkout';
  END IF;

  -- lpad('10000',4,'0') truncates to '1000'. Pad to AT LEAST four digits.
  v_order := 'DBK-COM-' || lpad(v_next::text, greatest(4, length(v_next::text)), '0') || '-' || v_year::text;

  -- If a previously inserted/manual order occupies the number, jump to the
  -- actual high-water mark while holding the counter row lock.
  IF EXISTS (SELECT 1 FROM public.dbk64_online_orders WHERE order_number = v_order) THEN
    SELECT coalesce(max(substring(order_number from '^DBK-COM-([0-9]+)-[0-9]{4}$')::numeric), 0)
      INTO v_used
    FROM public.dbk64_online_orders
    WHERE order_number ~ ('^DBK-COM-[0-9]+-' || v_year::text || '$');
    IF v_used >= 999999999 OR v_next >= 999999999 THEN
      RAISE EXCEPTION 'Annual online order number sequence is exhausted; refuse checkout';
    END IF;
    UPDATE public.dbk135_online_order_sequence
    SET last_number = greatest(last_number + 1, v_used::bigint + 1), updated_at = now()
    WHERE order_year = v_year
    RETURNING last_number INTO v_next;
    v_order := 'DBK-COM-' || lpad(v_next::text, greatest(4, length(v_next::text)), '0') || '-' || v_year::text;
  END IF;
  RETURN v_order;
END $func$;

-- Preserve DBK135's original access restrictions.
REVOKE ALL ON FUNCTION public.dbk135_next_online_order_number() FROM PUBLIC;
COMMIT;

-- Read-only verification. Does not allocate or consume an order number.
SELECT order_year, last_number,
       CASE WHEN last_number < 999999999 THEN
         'DBK-COM-' || lpad((last_number + 1)::text, greatest(4, length((last_number + 1)::text)), '0') || '-' || order_year::text
       ELSE 'EXHAUSTED' END AS next_candidate,
       updated_at
FROM public.dbk135_online_order_sequence
ORDER BY order_year DESC;
