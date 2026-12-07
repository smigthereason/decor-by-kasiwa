# DBK192A-00B — Unified WhatsApp inbox, pilot-only AI

Baseline: supplied DBK191 source archive plus exact previously delivered DBK192A-00 patch, corresponding to observed production `45b1c10`. The archive has no Git metadata; confirm patch compatibility with actual main and preserve unrelated working changes. This is not a replacement of DBK192A-00 and not DBK192 promotions.

## Scope

- Eligible new verified EasyCoexistence customer messages and staff phone echoes for non-pilot numbers now enter a dedicated signed storage-only route and the existing conversation tables. New inbound messages are recorded in human mode, `done`, with provider timestamp and deduplication. The route never runs the AI queue; the normal commerce route independently rejects non-pilot numbers. Queue has independent pilot filtering and guard. The Worker refuses public bot sends when the new inbox feature is on. No cart, stock, order, payment, model/vision calls or outbound messaging originate in the storage path. Image preservation uses the existing authenticated media retrieval path, not AI analysis.
- Existing inbox search, pagination, unread/needs-reply, staff ownership and authorization apply. Human-only filter and labels reflect actual backend pilot eligibility, even for old non-pilot conversations marked bot; resume and dashboard send are explicitly denied server-side. Staff reply to non-pilot customers via WhatsApp Business phone as before, and phone echoes sync to the same inbox. Pilot staff/AI flows unchanged. Dashboard sending to non-pilots is intentionally not enabled.
- Text and supported inbound JPEG/PNG images follow current size/format limits (text 500 characters, media 4 MiB); other recognised incoming media types show a placeholder, staff attachment echoes use existing labels/captions, not actual attachments. Only valid Kenyan phone identities and verified current provider events (existing cutover/24h delivery bounds); no history import or recovery of previously discarded messages. Existing list shows up to 100 conversations per page and latest 100 messages per detail. No direct Meta path expansion. Coexistence provider must actually deliver events.
- DBK186/DBK192A-00 learning remains separate; opt-outs, filtering and 30-day retention unchanged. Operational inbox has identifiable data and existing role visibility/retention rules, not the learning ledger's 30-day policy. Obtain business authorization, appropriate customer/staff notice, data access/retention arrangements before activation. Do not export private operational conversations indiscriminately. No automated learning publication.
- Both Worker and Vercel require `DBK192A_HUMAN_INBOX_ENABLED=YES`; absent/off disables new storage route. Confirm existing backend and worker pilot lists are exactly the same, existing cutover values agree, and provider settings match. Do not enable public mode. Mismatched allowlists may discard an event rather than admit an unauthorized conversation.

## 1. Apply only this patch

From repository root:

```bash
git branch --show-current
git rev-parse --short HEAD
git status --short
git ls-remote origin refs/heads/main
unzip -o ~/Downloads/DBK192A-00B-Unified-Inbox.zip -d ~/Downloads/DBK192A-00B
PATCH="$HOME/Downloads/DBK192A-00B/DBK192A-00B-unified-inbox.patch"
git apply --check "$PATCH" && git apply "$PATCH"
git diff --check
```

Expected baseline main `45b1c10`. Stop if any patch target has conflicting edits. Do not reapply DBK192A-00, reset changes, or use `git add .`.

## 2. Local tests

```bash
node --test infra/dbk36/tests/*.test.mjs
node --test scripts/dbk192b-human-inbox.test.cjs \
  scripts/dbk192a-learning.test.cjs scripts/dbk186-learning.test.cjs \
  scripts/dbk184-coexistence.test.cjs scripts/dbk166-sales-recovery.test.cjs \
  scripts/dbk165-checkout.test.cjs scripts/dbk168-payment-initiation.test.cjs \
  scripts/dbk160-payment-notices.test.cjs scripts/dbk166b-media.test.cjs
npx tsc --noEmit && npm run build
```

Container results: final Worker 37/37, final focused app 30/30; broad app 169/169 before adding final list test (included in focused 30). Expect 170 broad app tests after adding final test. TypeScript transpile syntax checks performed, not dependency-aware typechecking or full Next build. SQL and network mocked; no live Neon, provider or production acceptance here. Test locally before deployment.

## 3. Neon

No new migration; uses existing `dbk36_wa_conversations`, `dbk36_wa_messages`, `dbk159_wa_outbound`. No changes to payment, inventory, orders, checkout, existing learning ledger, or table schemas. No repeat migrations. Verify runtime role can read/write existing tables, and that schema includes `context_provider_id`, `media_id`, `created_at`, `mode` and existing uniqueness on provider message IDs. Existing successful pilot functionality suggests these are present, but validate production.

## 4. Vercel production first

After authorization and local checks, add new **Production** environment variable `DBK192A_HUMAN_INBOX_ENABLED=YES`. Verify existing `DBK184_EC_ENABLED=YES`, `DBK184_EC_QUEUE_MODE=pilot`, `DBK184_EC_TEST_NUMBERS` exactly matches existing Worker `DBK36_META_TEST_NUMBERS`, and cutover matches. Preserve all other variables. For a dormant code release leave new flag NO on both services; a later flag change requires a new deployment. Do not send secrets/phone lists to chat.

Stage exactly these eight files:

```bash
git add -- app/api/backoffice/whatsapp/inbox/route.ts \
  app/api/whatsapp/production-human-inbox/route.ts \
  components/backoffice/WhatsAppInbox.tsx \
  lib/whatsapp/dbk36-production-messages.ts \
  infra/dbk36/production-worker/dbk36-prod-worker.mjs \
  infra/dbk36/tests/dbk192b-human-inbox.test.mjs \
  scripts/dbk192b-human-inbox.test.cjs \
  docs/DBK192A-00B-UNIFIED-INBOX-ROLLOUT.md
git diff --cached --check
git diff --cached --name-only
git diff --cached --stat
git commit -m "DBK192A-00B: unify WhatsApp inbox without expanding AI replies"
git push origin main
```

Verify Vercel Ready for new production main commit before Worker upload/activation. Open `/admin/whatsapp/inbox`; verify existing pilot and Human only filter. No preview deployment.

## 5. Worker

Preserve existing local Wrangler config (do not commit). Add only `"DBK192A_HUMAN_INBOX_ENABLED": "YES"` to vars with appropriate comma. Preserve `DBK192A_SILENT_LEARNING_ENABLED=YES`, `DBK186_PASSIVE_LEARNING_ENABLED=YES`, `DBK36_META_PUBLIC_BOT=NO`, same three pilot numbers and existing provider, WABA, phone, cron, secrets, payment callback/reconciliation, and all other settings. Verify deployed config privately. New flag is separate from learning; do not turn public bot on.

```bash
npx wrangler deployments list --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc
npx wrangler versions upload --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc --tag DBK192A-00B
# Set VERSION_ID to the actual returned version, not a placeholder.
VERSION_ID="<new-worker-version-id>"
npx wrangler versions deploy "$VERSION_ID@100%" --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc --yes
npx wrangler deployments list --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc
```

Record previous live version before activation; latest observed DBK192A-00 is `992f9173-5498-4d6c-b8bc-62f0d0d3c454`. Verify it is still current before rollout. No changes to provider onboarding or callbacks.

## 6. Live acceptance (authorised test numbers only)

1. From a consenting non-pilot number send `Hi, do you have a vase?`. Confirm no AI reply. Refresh existing WhatsApp Sales Centre, All conversations or Human only; new conversation/message visible and labelled Human only. Staff reply on phone `Yes dear, which size would you like?` and confirm same thread shows staff reply. Test supported product image; never send sensitive photos just for testing. Check unsupported media placeholder if relevant.
2. Test repeated webhook (isolated fixture/test only) and ensure one visible message. Check a non-pilot `Continue with Kasiwa` / `PAY` does not activate bot or STK. Admin Resume Kasiwa unavailable and direct action denied. Existing staff scope enforced; non-admin shared queue requires claim before full history.
3. Verify both eligible learning examples continue in Knowledge & Training (same UTC day). No personal identifiers in learning; no auto-publication. Existing pilot tester can independently shop and receive AI responses; no actual charges without authorization. Verify payment/fulfilment and coexistence unchanged.
4. Monitor Worker with `npx wrangler tail --config infra/dbk36/production-worker/wrangler.dbk36-production.jsonc`. Expect `DBK192B_INBOX_STORED` (accepted for incoming, phoneEchoes for staff), and for eligible learning `DBK192A_CAPTURE_ACCEPTED`. If not seen, check flags, allowlist alignment, provider forwarding and Vercel route. A storage failure returns 503 for provider retry; don't change public access.

For a controlled test number, optionally run this read-only Neon query privately, replacing the placeholder with the consenting non-pilot's canonical phone and choosing a test-specific start time to avoid older history:

```sql
SELECT c.mode,
  (SELECT count(*) FROM public.dbk36_wa_messages m WHERE m.wa_id=c.wa_id AND m.direction='in' AND m.created_at>now()-interval '15 minutes' AND m.status='done') AS recent_inbox_messages,
  (SELECT count(*) FROM public.dbk159_wa_outbound o WHERE o.wa_id=c.wa_id AND o.actor_id='PHONE_APP' AND o.created_at>now()-interval '15 minutes') AS recent_phone_replies,
  (SELECT count(*) FROM public.dbk36_wa_messages m WHERE m.wa_id=c.wa_id AND m.direction='in' AND m.created_at>now()-interval '15 minutes' AND m.status IN ('pending','processing')) AS new_queued_messages,
  (SELECT count(*) FROM public.dbk159_wa_outbound o WHERE o.wa_id=c.wa_id AND o.actor_id='AI' AND o.created_at>now()-interval '15 minutes') AS new_ai_replies
FROM public.dbk36_wa_conversations c WHERE c.wa_id='YOUR_AUTHORISED_NON_PILOT_NUMBER';
```

Expected human mode, positive inbox/phone counts after both messages, zero new queued and AI replies. Do not share phone identifiers or private content. Existing records remain intact.

## 7. Rollback

If needed revert Worker to the previously recorded verified DBK192A-00 version (latest observed `992f9173-5498-4d6c-b8bc-62f0d0d3c454`), or turn only new inbox var NO and redeploy. Preserve existing passive and silent learning. Disable Vercel new flag and redeploy if necessary. If code rollback necessary, revert only new DBK192A-00B commit on main; preserve DBK192A-00. No data deletion, no migration rollback. Newly received operational history stays in inbox tables and remains subject to approved retention policy. Public bot stays NO.
