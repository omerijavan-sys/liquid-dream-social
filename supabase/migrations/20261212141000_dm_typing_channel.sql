-- Private realtime topic per DM pair ("dm-<uuid>-<uuid>") for the typing indicator; only the two people can join.
drop policy if exists "Chat participants receive typing" on realtime.messages;
create policy "Chat participants receive typing" on realtime.messages for select to authenticated
  using (realtime.topic() like 'dm-%' and position((select auth.uid())::text in realtime.topic()) > 0);
drop policy if exists "Chat participants send typing" on realtime.messages;
create policy "Chat participants send typing" on realtime.messages for insert to authenticated
  with check (realtime.topic() like 'dm-%' and position((select auth.uid())::text in realtime.topic()) > 0);
