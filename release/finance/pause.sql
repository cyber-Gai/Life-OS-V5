-- Emergency pause only. Retain every entry. Restore the same two EXECUTE grants after review.
begin;
revoke execute on function public.finance_post(uuid,uuid,text,text,text,date,uuid,uuid,uuid,uuid),
  public.finance_snapshot(uuid) from authenticated;
commit;
