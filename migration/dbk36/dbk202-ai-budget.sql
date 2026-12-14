-- DBK202 additive accounting only. No commerce, inbox or learning rows changed.
BEGIN;
CREATE TABLE IF NOT EXISTS public.dbk202_ai_usage (
 request_key text PRIMARY KEY, budget_id text NOT NULL, operation text NOT NULL, model text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), reserved_micros bigint NOT NULL CHECK(reserved_micros>0),
 charged_micros bigint CHECK(charged_micros>=0), input_tokens bigint,output_tokens bigint,cached_tokens bigint,reasoning_tokens bigint,http_status integer,
 finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS dbk202_ai_usage_budget_at ON public.dbk202_ai_usage(budget_id,created_at);
CREATE TABLE IF NOT EXISTS public.dbk202_ai_breaker (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), blocked_until timestamptz NOT NULL);
CREATE OR REPLACE FUNCTION public.dbk202_reserve_ai(p_id text,p_budget text,p_op text,p_model text,p_reserved bigint,p_daily bigint,p_total bigint)
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $$
DECLARE day_start timestamptz; day_spend bigint; total_spend bigint;
BEGIN
 IF p_reserved IS NULL OR p_reserved<=0 OR p_daily IS NULL OR p_daily<=0 OR p_total IS NULL OR p_total<p_daily OR p_budget IS NULL OR p_id IS NULL THEN RETURN 'invalid_budget'; END IF;
 -- All Vercel instances serialize before reading or reserving the budget.
 PERFORM pg_advisory_xact_lock(202,36);
 IF EXISTS(SELECT 1 FROM public.dbk202_ai_breaker WHERE singleton AND blocked_until>clock_timestamp()) THEN RETURN 'circuit_open'; END IF;
 IF EXISTS(SELECT 1 FROM public.dbk202_ai_usage WHERE request_key=p_id) THEN RETURN 'duplicate_request'; END IF;
 day_start:=date_trunc('day',clock_timestamp() AT TIME ZONE 'Africa/Nairobi') AT TIME ZONE 'Africa/Nairobi';
 SELECT coalesce(sum(coalesce(charged_micros,reserved_micros)) FILTER(WHERE created_at>=day_start),0),coalesce(sum(coalesce(charged_micros,reserved_micros)),0)
 INTO day_spend,total_spend FROM public.dbk202_ai_usage WHERE budget_id=p_budget;
 IF total_spend+p_reserved>p_total THEN RETURN 'total_cap'; END IF;
 IF day_spend+p_reserved>p_daily THEN RETURN 'daily_cap'; END IF;
 INSERT INTO public.dbk202_ai_usage(request_key,budget_id,operation,model,reserved_micros) VALUES(p_id,p_budget,p_op,p_model,p_reserved);
 RETURN 'ok';
END $$;
CREATE OR REPLACE FUNCTION public.dbk202_finish_ai(p_id text,p_cost bigint,p_input bigint,p_output bigint,p_cached bigint,p_reasoning bigint,p_status integer,p_block_seconds integer)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(202,36);
 UPDATE public.dbk202_ai_usage SET charged_micros=p_cost,input_tokens=p_input,output_tokens=p_output,cached_tokens=p_cached,reasoning_tokens=p_reasoning,http_status=p_status,finished_at=now()
 WHERE request_key=p_id AND finished_at IS NULL;
 IF FOUND AND p_block_seconds>0 THEN
  INSERT INTO public.dbk202_ai_breaker(singleton,blocked_until) VALUES(true,clock_timestamp()+make_interval(secs=>least(p_block_seconds,3600)))
  ON CONFLICT(singleton) DO UPDATE SET blocked_until=greatest(dbk202_ai_breaker.blocked_until,EXCLUDED.blocked_until);
 END IF;
END $$;
REVOKE ALL ON public.dbk202_ai_usage,public.dbk202_ai_breaker FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dbk202_reserve_ai(text,text,text,text,bigint,bigint,bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dbk202_finish_ai(text,bigint,bigint,bigint,bigint,bigint,integer,integer) FROM PUBLIC;
COMMIT;
