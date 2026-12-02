BEGIN;
CREATE TABLE IF NOT EXISTS public.dbk186_learning_signals (
 event_key text PRIMARY KEY CHECK(event_key ~ '^[a-f0-9]{64}$'),
 occurred_at timestamptz NOT NULL,
 direction text NOT NULL CHECK(direction IN ('customer','staff')),
 topic text NOT NULL CHECK(topic IN ('mirror','vase','flowers','wrapping','portrait','mat','glue','delivery','collection','wholesale','availability','size','price','other')),
 cue text NOT NULL CHECK(cue IN ('check','options','clarify','welcome','photo','other','none')),
 CHECK(direction='staff' OR cue='none')
);
CREATE INDEX IF NOT EXISTS dbk186_learning_occurred ON public.dbk186_learning_signals(occurred_at);
-- No raw text, wa_id, customer details, orders or payment records.
-- Optional scheduled retention: DELETE FROM public.dbk186_learning_signals WHERE occurred_at<now()-interval '30 days';
COMMIT;
