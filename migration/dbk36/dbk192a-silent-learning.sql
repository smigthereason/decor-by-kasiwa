BEGIN;
-- Separate learning-only ledger; no foreign keys to customers, orders or inventory.
CREATE TABLE IF NOT EXISTS public.dbk192a_learning_examples (
 event_key text PRIMARY KEY CHECK(event_key ~ '^[a-f0-9]{64}$'),
 thread_key text NOT NULL CHECK(thread_key ~ '^[a-f0-9]{64}$'),
 occurred_at timestamptz NOT NULL,
 direction text NOT NULL CHECK(direction IN ('customer','staff')),
 sample_text text NOT NULL CHECK(char_length(sample_text) BETWEEN 1 AND 800)
);
CREATE INDEX IF NOT EXISTS dbk192a_learning_occurred ON public.dbk192a_learning_examples(occurred_at);
CREATE INDEX IF NOT EXISTS dbk192a_learning_thread ON public.dbk192a_learning_examples(thread_key,occurred_at,event_key);
REVOKE ALL ON public.dbk192a_learning_examples FROM PUBLIC;
COMMIT;
