-- The first tick after 00:00 America/Lima creates the daily closure. Other
-- ticks only process the queue. The calendar prevents duplicate closures.
create extension if not exists pg_cron;
select cron.schedule('gema-operability-daily', '* * * * *', 'select public.run_operation_close()');
