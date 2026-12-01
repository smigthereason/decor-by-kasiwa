-- Additive only. Install before deploying DBK183AB v2.
BEGIN;
ALTER TABLE public.dbk155_wa_shortlists ADD COLUMN IF NOT EXISTS browse_context jsonb;
COMMIT;
