# DBK207 — Neon cost optimization audit and rollout

Source: the supplied DBK-Cost-Optimization-Audit.zip, Git archive commit
`881ea98877f6a757edefbd1c0eb93caec711dc59` (December 31, 2026).
This is a source-only patch; no deployed account, database, or worker was modified.

## 1. Findings

- The December invoice contains $21.17 of compute (199.712222 CU-hours at
  $0.106/CU-hour) and $0.19 of storage, totaling $21.36. The January $0.94
  dashboard represents a different billing period. December averaged about
  6.44 CU-hours/day. This is not a forecast or a per-project attribution.
- The supplied 24-hour chart has low CPU utilization, nearly continuous
  allocated RAM, and recurring row-insert spikes. With a 0.25 CU minimum,
  continuously running one compute for 31 days consumes 186 CU-hours
  (~$19.72 at the invoice rate), even at low CPU utilization. Actual billed
  compute depends on active time, size, and other computes/branches.
- The repeatedly observed stock query selects every row of
  `public.dbk51_stock_balances` up to a 200,001-row safety cap (not the
  number of rows in the database). The displayed 73 s cumulative and 1.9 ms
  average suggest roughly 38,000 calls, subject to rounding and the query
  statistics collection window. Those statistics are not necessarily
  restricted to December.
- The source confirms unnecessary full balance reads: shared storefront
  navigation calls the full shop-look loader; SEO metadata calls the complete
  product/related-product loader; sitemap reads stock for URLs; root-level
  CommerceProvider fetches the public catalogue even outside the shop.
  A WhatsApp catalogue refresh also reads the full stock table separately for
  global and fulfilment-store stock.
- Vercel CLI showed no legacy cron jobs and no schedules in the default
  namespace. The repository's **Cloudflare** production worker is a separate
  scheduler: `infra/dbk36/production-worker/wrangler.dbk36-production.jsonc`
  declares five- and thirty-minute triggers. In `dbk36-prod-worker.mjs`,
  the thirty-minute trigger invokes retention purges and, when enabled, the
  catalogue refresh. The five-minute trigger conditionally invokes message
  recovery, payment reconciliation and learning analysis. The observed
  repeated cache inserts and purge queries are consistent with these paths.
  The live worker configuration/flags and route logs were not accessible;
  source evidence is not proof each conditional job is currently active.
- Open staff pages can also generate regular requests. The source contains
  visible WhatsApp inbox refresh (15s), backoffice count refresh (45s),
  staff activity heartbeat (2m), POS refresh (5m), and conditional payment
  checks (10s). Not every request reaches Neon, and these timers are not
  all bugs. The promotions clock is local, not a database poll. A 30-minute
  trigger alone cannot explain nonstop compute activity.

## 2. The patch

| Path | Before | After |
| --- | --- | --- |
| Shared storefront header | Full balance read for shop-look link/image | No balance read for preview |
| Product/Shop-look SEO metadata | Full stock reads for non-stock metadata | No balance read; existing product promotion price preserved |
| Product detail | One or two full reads | One scoped read of focal/curated products |
| Related products and shop looks | Full balance read | Read only products displayed |
| Sitemap | Two full balance reads via catalogue and looks | Content-only URLs, no balance read |
| Root commerce provider | Public catalogue fetch on non-shop pages | Provider mounted only on shop routes |
| WhatsApp catalogue refresh | Two stock snapshots if fulfilment store is configured | One operation-local stock snapshot; retain equal JSONB on refresh, update freshness timestamp |

Full catalogue reads remain when genuinely needed. Scoped SQL uses the
existing product-ID-leading stock key, reads all locations and variant rows,
keeps the pinned production-database guard and fails closed on missing
seed/inconsistent stock. No shared TTL inventory cache or stale checkout
authorization is added. The WhatsApp timestamp still updates and the JSONB
comparison may itself cost work; actual storage/write savings are unmeasured.
The catalogue snapshot is shared within a single refresh only, not across
requests. The promotion boundaries, eligibility, and stock overlays remain
in place.

No migrations, new environment variables, changes to stock mutations,
payment/settlement, customer orders, learning privacy retention, WhatsApp
recovery policy, Cloudflare schedules/flags or AI budget settings.

## 3. Local validation and known limitation

The source-only test run uses transpiled TypeScript and mocks, not real
customer data, the production database, or network dependencies.

- DBK207 targeted regression checks: 9 passed.
- Selected existing optimization, inventory, storefront, learning, AI budget,
  promotions, and order-number tests: 77 passed, 1 failed. The identical
  failure was reproduced against the unmodified archive:
  "Neon authority cannot call old Sanity stock writers, or edit/deletes from
  product catalogue" (an older static assertion for "Historical movement
  corrections are blocked"). This patch does not change that route.
- Four selected existing WhatsApp catalogue, promotion and mixed-portrait
  cases: all passed.
- An exploratory broad run was not a clean full-suite baseline. Full
  dependency installation, Next production build, live browser testing,
  database execution and deployed usage attribution are not verified here.

## 4. Safe rollout — review before push

Run from the local Decor By Kasiwa repo:

```sh
git status --short
git log -1 --oneline
git apply --check ~/Downloads/DBK207-Neon-Cost-Optimization.patch &&
git apply ~/Downloads/DBK207-Neon-Cost-Optimization.patch
git diff --check
node --test scripts/dbk207-neon-cost.test.cjs
npx tsc --noEmit
npm run build
```

Stop if the patch check fails, if the local branch contains conflicting changes,
or if the typecheck/build surfaces regressions. Do not use a forced apply.
Do not stage unrelated work. Review the diff and run local smoke tests:
shop navigation and featured look, product details/related items, cart/wishlist
persistence including navigating away and back, checkout and promotion prices,
admin login, POS store-specific stock, WhatsApp catalogue/availability and
payment verification. Use non-production or approved test transactions;
do not initiate real payments purely to test the patch. Check sitemap URLs.

Only after validation and explicit approval, commit the DBK207 files to main
using the existing production deployment process. No worker deploy or
database migration is part of DBK207.

## 5. Measure, then optimize remaining background traffic

1. Record Neon month-to-date CU-hours and total before deployment, and note
   the project/compute/branch and time. In the supplied UI, use the project
   Observability > Postgres Metrics and System operations. Organization
   Billing provides billed usage and invoices. Compare other active computes.
2. After deployment compare 48–72 hours of CU-hours/day and active/suspended
   periods, with similar business traffic. Capture the stock query's call
   count deltas over the same time window rather than comparing lifetime
   cumulative counts. December's 6.44 CU-hours/day is a reference, not a
   guaranteed equivalent workload.
3. Correlate Vercel runtime logs for the signed production-catalogue,
   production-silent-learning, production-learning-analysis,
   production-reconcile, production-queue and public catalogue endpoints
   with Cloudflare scheduled-event logs and Neon active periods.
   Inspect effective live flags privately; do not share secrets, customer
   payloads or full connection strings.
4. If compute remains continuously active, audit those five-minute jobs and
   staff page polling with the business owner. Preserve payment recovery,
   stock accuracy, staff activity and privacy retention. Do not blindly
   disable any scheduled recovery or downgrade the paid plan. Consider
   a spending alert first; hard suspension can interrupt purchases.

No specific percentage or dollar saving is guaranteed. This release removes
unnecessary reads; later tuning of verified wake sources may be needed to
make the five-minute scale-to-zero setting effective.
