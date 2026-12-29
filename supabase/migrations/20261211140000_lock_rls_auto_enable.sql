-- SPDX-License-Identifier: GPL-3.0-or-later
-- The project's `ensure_rls` event trigger calls public.rls_auto_enable(). Event triggers run it
-- themselves, so nobody needs to call it through /rest/v1/rpc.
-- A project made without "automatic RLS" has neither, and then there is nothing to lock.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
