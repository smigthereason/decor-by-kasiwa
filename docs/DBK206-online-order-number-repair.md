# DBK206 — online order number repair (31 December 2026)

## Incident
Screenshot: `duplicate key value violates unique constraint "dbk64_online_orders_order_number_key"`.

The prior DBK135 migration uses `lpad(v_next::text,4,'0')`. PostgreSQL truncates text longer than the requested length, so 10000 and 10001 both become 1000. The verified historical seed plan was 9983 for 2026. The new promotion engine did not change number allocation.

## Production recovery
1. In Neon, select the verified production database/branch. Run the entire `migration/dbk206_online_order_number_repair.sql` script as a single SQL Editor submission. It retains the original allocator signature and permissions, advances seeded counters only when a larger used Neon number exists, and never changes historical orders or financial records. No new schema/table/env changes. The last query returns annual counters and projected next candidates without allocating a number.
2. Test one ordinary customer checkout through the Paystack authorization screen, verifying the new number and displayed total. No real payment is needed for this initial check. A rejected duplicate-number insert occurs before Paystack initialization; check real provider history if any earlier attempt is uncertain.
3. Apply the application patch, run the focused tests and production build, and deploy using the established main-branch workflow. The DB repair works against the previous application immediately. If the SQL was already run, do not rerun it just because the application patch is installed.
4. The application retries only SQLSTATE 23505 arising specifically from the online order number uniqueness constraint; all other errors or uncertain outcomes do not retry. The same reference, order ID, priced snapshot and verified stock checks are retained. Paystack receives only the final persisted order number, and is never retried by this code.

## Critical annual rollover
The existing DBK135 allocator intentionally refuses a new year without a verified annual seed. Before midnight in Nairobi on December 31, verify and seed 2027 so online checkout does not fail at January 1. Use existing local Sanity environment variables; do not reveal their values. From the repository:

```bash
node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/dbk206-annual-order-seed-plan.mjs --year=2027
```

The script reads only legacy published COM numbers and the legacy annual counter, verifies the configured production project, and prints a recommended seed SQL statement. Run only that verified statement in the production Neon SQL editor. The existing DBK135 seed function also checks Neon numbers and will never lower an existing seed. If the printed floor is zero, the statement is `SELECT public.dbk135_seed_online_order_number(2027, 0);`; do not assume zero if the script reports a different floor. A properly seeded new year starts at 0001, unlike the existing 2026 sequence.

Verify annual rows without consuming a number:

```sql
SELECT order_year,last_number,updated_at
FROM public.dbk135_online_order_sequence
ORDER BY order_year DESC;
```

## Tests
```bash
node --test scripts/dbk206-online-order-number.test.cjs \
  scripts/dbk174-online-stock.test.cjs scripts/dbk205-promotions.test.cjs \
  scripts/dbk164-promotion.test.mjs scripts/dbk175-pos-delivery.test.cjs
npm run build
git diff --check
```

The SQL migration has been reviewed against the recovered original DBK135 migration; execute on Neon and verify readback. Local test coverage uses a mocked SQL driver/provider and does not constitute production settlement verification. No homepage/SEO changes are included in this incident patch.
