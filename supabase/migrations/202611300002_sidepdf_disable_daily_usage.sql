begin;

drop function if exists public.sidepdf_record_daily_use(date, uuid);

notify pgrst, 'reload schema';
commit;
