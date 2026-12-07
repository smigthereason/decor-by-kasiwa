-- ISOLATED NEON BRANCH ONLY. Run after dbk192a-silent-learning.sql.
BEGIN;
DO $$
DECLARE k text:=md5(clock_timestamp()::text||random()::text)||md5(random()::text); t text:=repeat('b',64); n int;
BEGIN
 INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text)
 VALUES(k,t,now(),'customer','nataka vase');
 INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text)
 VALUES(k,t,now(),'customer','nataka vase') ON CONFLICT(event_key) DO NOTHING;
 SELECT count(*) INTO n FROM public.dbk192a_learning_examples WHERE event_key=k;
 IF n<>1 THEN RAISE EXCEPTION 'deduplication failed'; END IF;
 BEGIN
  INSERT INTO public.dbk192a_learning_examples VALUES(k||'x',t,now(),'customer','nataka vase');
  RAISE EXCEPTION 'invalid key accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.dbk192a_learning_examples VALUES(repeat('c',64),t,now(),'ai','nataka vase');
  RAISE EXCEPTION 'invalid direction accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.dbk192a_learning_examples SET occurred_at=now()-interval '31 days' WHERE event_key=k;
 DELETE FROM public.dbk192a_learning_examples WHERE event_key=k AND occurred_at<now()-interval '30 days';
 IF EXISTS(SELECT 1 FROM public.dbk192a_learning_examples WHERE event_key=k) THEN RAISE EXCEPTION 'retention failed'; END IF;
 RAISE NOTICE 'PASS: DBK192A example deduplication, schema constraints and retention';
END $$;
ROLLBACK;
