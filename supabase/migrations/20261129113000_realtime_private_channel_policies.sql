-- Private realtime channels need explicit rules. These were lost when the database moved to this project,
-- so call signaling (rtc-<userA>--<userB>--<callId>) and the online-presence channel were refused:
-- calls rang (via call_invitations) but could never connect.
create policy "Call participants receive signaling"
on realtime.messages for select to authenticated
using (realtime.topic() like 'rtc-%' and position(((select auth.uid()))::text in realtime.topic()) > 0);
create policy "Call participants send signaling"
on realtime.messages for insert to authenticated
with check (realtime.topic() like 'rtc-%' and position(((select auth.uid()))::text in realtime.topic()) > 0);
create policy "Signed-in users see who is online"
on realtime.messages for select to authenticated
using (realtime.topic() = 'primegram-online' and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
create policy "Signed-in users share online presence"
on realtime.messages for insert to authenticated
with check (realtime.topic() = 'primegram-online' and realtime.messages.extension = 'presence'
  and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false);
