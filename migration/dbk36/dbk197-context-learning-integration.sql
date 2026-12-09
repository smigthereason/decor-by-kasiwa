-- Run on an isolated Neon branch ONLY. Synthetic learning rows; always rollback.
BEGIN;
DO $$
DECLARE
 k text := md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
 e1 text := md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
 e2 text := md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
 e3 text := md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
 t timestamptz := now()-interval '25 minutes';
 h text;
 n integer;
BEGIN
 INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text)
 VALUES(e1,k,t,'customer','nataka pink vase'),(e2,k,t+interval '1 minute','staff','which design would you like ?');
 SELECT md5(string_agg(event_key,',' ORDER BY occurred_at,event_key)) INTO h FROM public.dbk192a_learning_examples WHERE thread_key=k;
 INSERT INTO public.dbk197_learning_groups(thread_key,source_hash,source_count,source_first_at,source_last_at,expires_at,status,lease_token,lease_until)
 VALUES(k,h,2,t,t+interval '1 minute',t+interval '720 hours','processing',gen_random_uuid(),now()+interval '2 minutes');
 BEGIN
  INSERT INTO public.dbk197_learning_groups SELECT * FROM public.dbk197_learning_groups WHERE thread_key=k;
  RAISE EXCEPTION 'duplicate group accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 UPDATE public.dbk197_learning_groups SET status='ready',lease_token=NULL,lease_until=NULL,cases='[{"situation":"customer asks for a design","approach":"ask which design they prefer","example":"which design would you prefer ?","keywords":"design choice"}]'::jsonb WHERE thread_key=k;
 SELECT count(*) INTO n FROM public.dbk197_learning_groups WHERE thread_key=k AND status='ready' AND jsonb_array_length(cases)=1 AND expires_at>now();
 IF n<>1 THEN RAISE EXCEPTION 'ready case missing'; END IF;
 BEGIN
  UPDATE public.dbk197_learning_groups SET status='invalid' WHERE thread_key=k;
  RAISE EXCEPTION 'invalid status accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text) VALUES(e3,k,t+interval '2 minutes','customer','actually white');
 IF h=(SELECT md5(string_agg(event_key,',' ORDER BY occurred_at,event_key)) FROM public.dbk192a_learning_examples WHERE thread_key=k) THEN RAISE EXCEPTION 'source fingerprint failed'; END IF;
 RAISE NOTICE 'PASS DBK197: unique group, ready case, state constraints, source fingerprint';
END $$;
ROLLBACK;
