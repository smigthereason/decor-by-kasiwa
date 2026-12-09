-- Additive learning-only table. No foreign keys or mutations to commerce records.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dbk197_learning_groups (
 thread_key text PRIMARY KEY CHECK(thread_key ~ '^[a-f0-9]{64}$'),
 source_hash text NOT NULL CHECK(source_hash ~ '^[a-f0-9]{32}$'),
 source_count integer NOT NULL CHECK(source_count>0),
 source_first_at timestamptz NOT NULL,
 source_last_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 status text NOT NULL CHECK(status IN ('processing','ready','insufficient','rejected','retry','failed')),
 cases jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(cases)='array' AND jsonb_array_length(cases)<=3),
 vectors jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(vectors)='array'),
 attempts integer NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 3),
 lease_token uuid,
 lease_until timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(source_last_at>=source_first_at AND expires_at=source_first_at+interval '720 hours'),
 CHECK(vectors='[]'::jsonb OR (status='ready' AND jsonb_array_length(vectors)=jsonb_array_length(cases))),
 CHECK((status='ready' AND jsonb_array_length(cases)>0) OR (status<>'ready' AND cases='[]'::jsonb)),
 CHECK((status='processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (status<>'processing' AND lease_token IS NULL)),
 CHECK(status<>'retry' OR lease_until IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS dbk197_learning_expiry ON public.dbk197_learning_groups(expires_at);
CREATE INDEX IF NOT EXISTS dbk197_learning_status ON public.dbk197_learning_groups(status,updated_at DESC);
REVOKE ALL ON public.dbk197_learning_groups FROM PUBLIC;
COMMIT;
