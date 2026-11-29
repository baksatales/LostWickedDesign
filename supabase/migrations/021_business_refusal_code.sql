-- 021: our functions refused business requests ("not approved for sales",
-- "finish your previous checkout", "draft changed"...) with SQLSTATE 40001.
-- 40001 means "serialization failure, retry", so the hosted gateway retried
-- those calls once a second indefinitely, filling the connection pool.
-- They now use our own code BK409 (the server reads both). Each affected
-- function is re-created from its current definition, so nothing else changes
-- and existing grants are kept.
do $$
declare f record; def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.prosrc ~* $re$errcode\s*=\s*'40001'$re$
  loop
    def := regexp_replace(pg_get_functiondef(f.oid), $re$errcode\s*=\s*'40001'$re$, $r$errcode='BK409'$r$, 'gi');
    execute def;
  end loop;
end $$;
