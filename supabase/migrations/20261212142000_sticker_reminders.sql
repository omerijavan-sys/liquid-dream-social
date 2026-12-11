-- Every question reply gets its own notification, and countdown reminders are delivered
-- (into Notifications) the next time the person opens it after the countdown ends.
create or replace function public._check_sticker_answer()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _s jsonb; _t text; _n int; _owner uuid; _choice int;
begin
  select story_sticker, user_id into _s, _owner from posts where id = new.post_id;
  _t := _s->>'type';
  if _t in ('poll','quiz') then
    _n := jsonb_array_length(_s->'options');
    _choice := (new.answer->>'choice')::int;
    if _choice is null or _choice < 0 or _choice >= _n then raise exception 'Pick one of the answers'; end if;
    new.answer := jsonb_build_object('choice', _choice);
  elsif _t = 'slider' then
    new.answer := jsonb_build_object('value', least(greatest(coalesce((new.answer->>'value')::numeric, 0), 0), 100));
  elsif _t = 'question' then
    if length(btrim(coalesce(new.answer->>'text', ''))) not between 1 and 300 then raise exception 'Write a reply (up to 300 characters)'; end if;
    new.answer := jsonb_build_object('text', btrim(new.answer->>'text'));
  elsif _t = 'countdown' then
    new.answer := jsonb_build_object('remind', true);
  else
    raise exception 'This sticker takes no answers';
  end if;
  if _t = 'question' then
    perform _notify(_owner, new.user_id, 'sticker', new.post_id, gen_random_uuid(), 'answered your question: ' || (new.answer->>'text'));
  end if;
  return new;
end $$;

create or replace function public.claim_countdown_reminders()
returns int language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _n int := 0; r record;
begin
  if _uid is null then return 0; end if;
  for r in
    select p.id, p.user_id, p.story_sticker->>'question' q
      from story_sticker_responses s join posts p on p.id = s.post_id
     where s.user_id = _uid and s.answer ? 'remind' and p.story_sticker->>'type' = 'countdown'
       and (p.story_sticker->>'ends_at')::timestamptz <= now()
       and not exists (select 1 from notifications n where n.user_id = _uid and n.type = 'sticker' and n.ref_id = p.id)
  loop
    perform _notify(_uid, r.user_id, 'sticker', r.id, r.id, 'countdown "' || coalesce(r.q, 'Countdown') || '" has ended');
    _n := _n + 1;
  end loop;
  return _n;
end $$;
