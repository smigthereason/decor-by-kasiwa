# DBK192A-00 — Silent conversation learning and manual shadow review

Incremental candidate against the supplied 7 December source archive, expected DBK191 (`0336b8f`). The ZIP did not contain Git metadata; confirm local/remote main and patch compatibility. This is not DBK192 Promotions, and does not implement the later conversational fixes. No live production changes were made by preparing this candidate.

## Scope and privacy

- Existing DBK186 categorical observations and pilot allowlist remain unchanged. Non-pilot text events and staff phone echoes that reach the verified EasyCoexistence webhook may additionally produce filtered conversation examples. Direct Meta webhook and imported history are not expanded.
- Only known retail-language tokens leave the worker; unknown words and numbers are replaced. Sensitive text categories, links, contact details, images, audio, documents and historical events are excluded. This is lossy pseudonymisation, not guaranteed anonymous full transcripts. Some words may coincidentally be names. No raw customer numbers, provider IDs, original message bodies or media are retained in the new table. UTC-day HMAC grouping intentionally cannot link across days; repeated event IDs deduplicate. At most 24 examples per webhook; best-effort capture, not guaranteed complete history. Existing DBK186 observations are independent and unchanged.
- Before activation, confirm business authorisation, appropriate customer/staff privacy notices and permission to process the selected content, access and retention arrangements. New optional Worker var `DBK192A_LEARNING_EXCLUDED_NUMBERS` (comma-separated canonical phone numbers) excludes new extended capture, not existing categorical observations. Keep this private; do not commit it. For removal of already captured examples, disable capture and arrange authorised deletion of the appropriate daily group or entire learning-only ledger; no customer/order data is affected. Do not export unreviewed examples.
- Manual Admin shadow preview calls the existing informational `answerKnowledge` function using filtered prior context and published knowledge; no tools, no sending, no carts, payments or reservations. It is not the full shopping/checkout engine, not automated comparison, not automatic training/publishing. API usage only on explicit Admin click; no scheduled model calls. Review outputs manually before editing the existing knowledge draft. Model calls can incur cost. Shadow preview can remain disabled independently.
- Admin page `/admin/whatsapp/knowledge` shows bounded recent paired groups, counts and private previews. Admin API is role-checked, preview also same-origin checked. Existing staff use phone app normally. Public flag remains `NO` and existing test numbers stay unchanged.
- New table is isolated. Existing 30-minute Worker schedule purges expired examples even when capture is disabled; reads exclude expired rows regardless. Monitor purge failure logs. Existing catalogue/reconciliation schedules are unchanged. A DB outage drops learning examples rather than blocking normal pilot traffic. The app and worker feature flags must both be enabled for capture.

## Preflight and apply (from repository root)

```bash
git branch --show-current
git rev-parse --short HEAD
git status --short
git ls-remote origin refs/heads/main
unzip -o ~/Downloads/DBK192A-00-Silent-Learning.zip -d ~/Downloads/DBK192A-00
PATCH="$HOME/Downloads/DBK192A-00/DBK192A-00-silent-learning.patch"
git apply --check "$PATCH" && git apply "$PATCH"
git diff --check
```

If HEAD differs from DBK191 or any target file has unrelated local edits, inspect/reconcile before applying. Do not reset existing changes or rerun earlier migrations. The source archive itself is not a clean Git checkout.

## Local verification

```bash
node --test infra/dbk36/tests/*.test.mjs
node --test scripts/dbk192a-learning.test.cjs scripts/dbk186-learning.test.cjs scripts/dbk184-coexistence.test.cjs scripts/dbk166-sales-recovery.test.cjs scripts/dbk165-checkout.test.cjs scripts/dbk168-payment-initiation.test.cjs scripts/dbk160-payment-notices.test.cjs
npx tsc --noEmit
npm run build
```

Container results: 30/30 worker, 152/152 application tests (182 total); 15 new tests. TypeScript transpile syntax checks passed for the new/changed TS/TSX files. Tests use mock HTTP and SQL; no live database, full dependency-aware typecheck, Next build or production smoke performed here. Run those locally before deploying.

## Neon (one new migration only)

1. On a temporary isolated Neon branch, execute `migration/dbk36/dbk192a-silent-learning.sql` in SQL Editor. Execute `migration/dbk36/dbk192a-silent-learning-integration.sql` **only on the isolated branch**. Expected notice: `PASS: DBK192A example deduplication, schema constraints and retention`. Fixture rolls back. Verify the runtime role can select, insert and delete the new table. The fixture uses a migration/test role; do not grant it broad privileges just to test.
2. Once the isolated test and local build pass, run **only** `migration/dbk36/dbk192a-silent-learning.sql` on production Neon `neondb`. No previous migration is necessary. Confirm the Vercel app role has SELECT, INSERT and DELETE, e.g. with the existing production DATABASE_URL (read-only query):

```bash
node --env-file=.env.local --input-type=module -e 'import {neon} from "@neondatabase/serverless"; const sql=neon(process.env.DATABASE_URL); const table="public.dbk192a_learning_examples"; console.log(await sql`SELECT to_regclass(${table}) IS NOT NULL AS table_exists,has_table_privilege(current_user,${table},${"SELECT"}) AS can_select,has_table_privilege(current_user,${table},${"INSERT"}) AS can_insert,has_table_privilege(current_user,${table},${"DELETE"}) AS can_delete`);'
```

All four booleans must be true. If not, have the migration owner grant only SELECT, INSERT, DELETE to the exact runtime role after verifying it, not PUBLIC. Do not change existing tables or use the integration fixture against production. If `.env.local` is not production, use the correct private env file. Verify the endpoint in Neon/Vercel privately first.

## Vercel main rollout

After privacy authorisation and migration, set the **Production** Vercel variables (not Preview): `DBK192A_SILENT_LEARNING_ENABLED=YES` and optionally `DBK192A_SHADOW_PREVIEW_ENABLED=YES` (otherwise leave unset/NO). Existing `DBK186_PASSIVE_LEARNING_ENABLED=YES` stays unchanged. Existing bridge secrets/phone/WABA/payment variables stay untouched. New variables default off when absent. Push only intended files to main:

```bash
git add -- app/admin/whatsapp/knowledge/page.tsx \
  app/api/backoffice/whatsapp/silent-learning/route.ts \
  app/api/whatsapp/production-silent-learning/route.ts \
  components/backoffice/DBK192ASilentLearningPanel.tsx \
  lib/whatsapp/dbk192a-learning.ts \
  infra/dbk36/production-worker/dbk192a-learning.mjs \
  infra/dbk36/production-worker/dbk192a-learning.d.mts \
  infra/dbk36/production-worker/dbk36-prod-worker.mjs \
  infra/dbk36/tests/dbk192a-learning.test.mjs \
  scripts/dbk192a-learning.test.cjs \
  migration/dbk36/dbk192a-silent-learning.sql \
  migration/dbk36/dbk192a-silent-learning-integration.sql \
  docs/DBK192A-00-SILENT-LEARNING-ROLLOUT.md
git diff --cached --check
git diff --cached --stat
git commit -m "DBK192A-00: isolate silent WhatsApp conversation learning"
git push origin main
```

Verify the production deployment is Ready. Sign in as Admin and confirm the knowledge page renders and reports backend capture enabled (this does not prove worker flag enabled). No preview deployment. If not authorised yet, leave both flags off; deploy code only.

## Cloudflare Worker (required for capture, not reconfiguration)

The existing Worker filters non-pilot messages before the Vercel commerce endpoint. Deploying Vercel alone cannot collect new extended examples. Keep the current live provider, connection, pilot list, callbacks, reconciliation, secrets and cron schedules intact. Do not replace the local Wrangler config with an archive copy, or stage unrelated config changes. In the existing verified `infra/dbk36/production-worker/wrangler.dbk36-production.jsonc` vars object, add only:

```json
"DBK192A_SILENT_LEARNING_ENABLED": "YES"
```

Add the preceding comma as needed. Ensure existing `DBK186_PASSIVE_LEARNING_ENABLED=YES` and **`DBK36_META_PUBLIC_BOT=NO`** remain exactly as before; compare all existing deployment settings with the Cloudflare dashboard privately. Do not paste tokens or test numbers into chat. For a staged rollout leave new var NO until authorised. Record the currently deployed Worker version for rollback. Existing deployment pattern:

```bash
npx wrangler versions upload --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc --tag DBK192A-00
# Set this to the exact returned version ID (not a placeholder).
VERSION_ID="<new-worker-version-id>"
npx wrangler versions deploy "$VERSION_ID@100%" --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc --yes
```

No Meta/YCloud/EasyCoexistence onboarding or webhook changes. Verify deployed config and worker health; preserve payment callback/reconcile flags. Do not deploy if local config differs unexpectedly from current production. Wrangler config intentionally not included in patch.

## Production acceptance (controlled, authorised numbers only)

1. Use an authorised **non-pilot** number, not a member of the existing pilot allowlist. Send an innocuous text e.g. `Hi, do you have a vase?`. Staff reply from existing WhatsApp Business phone `Yes dear, which size would you like?`. No AI response, no commerce conversation/order/cart, no STK request. Existing phone reply remains normal.
2. Admin > WhatsApp > Knowledge & training: refresh Silent conversation learning. One filtered customer and staff example appear in same daily group; no phone/name/provider IDs. Check Worker `DBK192A_CAPTURE_ACCEPTED` counts; use backend logs only without personal data. If only one side arrives, inspect coexistence echo delivery (do not change provider blindly).
3. If preview enabled, click Generate private shadow preview. It appears only in Admin, never on customer phone, and creates no transaction. Verify no auto-publication of knowledge.
4. Existing pilot number still receives normal AI replies and can complete existing safe pilot checkout. Do not run a real payment unless explicitly authorised. Check worker health and payment callbacks/reconciliation as before.
5. Replayed signed webhook duplicates must not add another learning example. Verify non-admin API denied and privacy exclusion works. Monitor scheduled pruning. Existing DBK186 remains independent.

## Rollback

Stop extended capture by reverting to previous verified Worker version or redeploying existing config with only new capture var NO; optionally set new Vercel vars NO and redeploy. Keep public NO, existing pilot numbers and DBK186 enabled. Do not drop the learning table as routine rollback; capture-disabled purge remains active on the new worker, but if reverting to older Worker, arrange scheduled or manual authorised purge of this table to respect 30-day retention. If immediate deletion is authorised, `DELETE FROM public.dbk192a_learning_examples;` removes only the new examples, not operational data. Revert the DBK192A-00 commit on main only if necessary (not prior fixes). Never revert or repeat historical migrations. No automatic public activation.
