-- Accounts Center across Primegram X, XORA, PIXEL and Nuron (all four sign in to this one Supabase project).
-- People link accounts that use different emails, see them in each app, and tick which linked app a new post also goes to.
--
-- Linking needs both sign-ins: account A shows a short one-time code (10 minutes); the person signs in to account B
-- (in any of the apps, on any device), types the code, sees which account it belongs to and confirms. Links live in
-- the existing public.linked_accounts (also used by Primegram X's same-device account switcher). Either side unlinks
-- with account_unlink().
--
-- Cross-posting: the app saves the post the usual way, then calls acct_crosspost() with the post's id. The server reads
-- that post itself (only the caller's own public post), checks each ticked target (the caller or a linked account, in
-- another app, with a profile there, allowed to post there) and inserts the copy as that account, with the request's
-- account switched to it so the app's own triggers (moderation queue, limits, notices) treat it as that account's post.

create table if not exists public.acct_link_codes (
  code_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index if not exists acct_link_codes_user_idx on public.acct_link_codes (user_id);
alter table public.acct_link_codes enable row level security; -- no policies: only the functions below touch it

create table if not exists public.acct_link_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists acct_link_attempts_idx on public.acct_link_attempts (user_id, at);
alter table public.acct_link_attempts enable row level security;

create table if not exists public.acct_crossposts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_app text not null,
  source_id uuid not null,
  target_app text not null,
  target_user uuid not null references auth.users(id) on delete cascade,
  target_id uuid,
  status text not null check (status in ('posted', 'failed')),
  error text,
  created_at timestamptz not null default now()
);
create unique index if not exists acct_crossposts_once on public.acct_crossposts (source_app, source_id, target_app, target_user) where status = 'posted';
create index if not exists acct_crossposts_target_idx on public.acct_crossposts (target_user, created_at desc);
create index if not exists acct_crossposts_owner_idx on public.acct_crossposts (owner_id, created_at desc);
alter table public.acct_crossposts enable row level security;
drop policy if exists "See cross-posts you made or got" on public.acct_crossposts;
create policy "See cross-posts you made or got" on public.acct_crossposts for select to authenticated
  using (owner_id = (select auth.uid()) or target_user = (select auth.uid()));

-- ---------- helpers (not callable by members) ----------

create or replace function public._acct_apps() returns text[]
language sql immutable as $$ select array['primegram', 'xora', 'pixel', 'nuron'] $$;

create or replace function public._acct_app_label(_app text) returns text
language sql immutable as $$
  select case _app when 'primegram' then 'Primegram X' when 'xora' then 'XORA' when 'pixel' then 'PIXEL' when 'nuron' then 'Nuron' end
$$;

/** The account's profile in one app, or null when it has none there. */
create or replace function public._acct_app_profile(_uid uuid, _app text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if _app in ('primegram', 'xora') then
    select jsonb_build_object('handle', p.username, 'name', coalesce(p.display_name, p.username), 'avatar', p.avatar_url)
      into r from public.profiles p where p.user_id = _uid and p.username is not null;
  elsif _app = 'pixel' then
    select jsonb_build_object('handle', p.username, 'name', coalesce(p.full_name, p.username), 'avatar', p.avatar_url)
      into r from pixel.profiles p where p.id = _uid and not p.is_deactivated;
  elsif _app = 'nuron' then
    select jsonb_build_object('handle', p.username, 'name', p.display_name,
             'avatar', case when p.avatar_url ~ '^https://' then p.avatar_url end)
      into r from public.ac_profiles p where p.id = _uid;
  end if;
  return r;
end $$;

create or replace function public._acct_email_hint(_uid uuid) returns text
language sql stable security definer set search_path to 'public' as $$
  select case when u.email is null or position('@' in u.email) < 2 then null
    else left(u.email, 1) || '•••' || substr(u.email, position('@' in u.email)) end
  from auth.users u where u.id = _uid
$$;

create or replace function public._acct_has_mfa(_uid uuid, _totp_only boolean) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = _uid and f.status = 'verified'
                   and (not _totp_only or f.factor_type = 'totp'))
$$;

/** Why _uid can't get a post in _app from the caller right now, or null when it can. */
create or replace function public._acct_block_reason(_caller uuid, _uid uuid, _app text) returns text
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if public._acct_app_profile(_uid, _app) is null then
    return 'No ' || public._acct_app_label(_app) || ' profile';
  end if;
  if _app in ('primegram', 'xora') then
    if public.connect_banned(_uid) then return 'Banned there'; end if;
  elsif _app = 'pixel' then
    if pixel.is_suspended(_uid) or pixel.is_underage(_uid)
       or exists (select 1 from pixel.deleted_accounts d where d.user_id = _uid) then
      return 'Can''t post on PIXEL right now';
    end if;
    -- PIXEL wants a second sign-in step for accounts that turned it on, so only that account's own session may post.
    if _uid <> _caller and public._acct_has_mfa(_uid, true) then return 'Uses two-step sign-in: post from it directly'; end if;
    if _uid = _caller and not pixel.second_factor_ok() then return 'Finish two-step sign-in first'; end if;
  elsif _app = 'nuron' then
    if _uid <> _caller and public._acct_has_mfa(_uid, false) then return 'Uses two-step sign-in: post from it directly'; end if;
    if _uid = _caller and not public.nuron_mfa_ok() then return 'Finish two-step sign-in first'; end if;
  end if;
  return null;
end $$;

create or replace function public._acct_is_anon() returns boolean
language sql stable as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) $$;

create or replace function public._acct_account_card(_uid uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'user_id', _uid,
    'email_hint', public._acct_email_hint(_uid),
    'apps', jsonb_build_object(
      'primegram', public._acct_app_profile(_uid, 'primegram'),
      'xora', public._acct_app_profile(_uid, 'xora'),
      'pixel', public._acct_app_profile(_uid, 'pixel'),
      'nuron', public._acct_app_profile(_uid, 'nuron')))
$$;

-- ---------- Accounts Center ----------

/** The signed-in account and every account linked to it, with each one's profile in each app. */
create or replace function public.acct_center() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or public._acct_is_anon() then raise exception 'Sign in first'; end if;
  return jsonb_build_object(
    'me', _uid,
    'accounts', (
      select jsonb_agg(public._acct_account_card(a.uid) || jsonb_build_object('is_me', a.uid = _uid, 'linked_at', a.linked_at)
                       order by a.uid <> _uid, a.linked_at)
      from (
        select _uid as uid, null::timestamptz as linked_at
        union all
        select case when l.user_a = _uid then l.user_b else l.user_a end, l.created_at
        from public.linked_accounts l where _uid in (l.user_a, l.user_b)
      ) a),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('source_app', c.source_app, 'target_app', c.target_app,
               'from_me', c.owner_id = _uid, 'to_me', c.target_user = _uid, 'owner_id', c.owner_id, 'target_user', c.target_user,
               'status', c.status, 'created_at', c.created_at) order by c.created_at desc)
      from (select * from public.acct_crossposts c
            where (c.owner_id = _uid or c.target_user = _uid) and c.owner_id <> c.target_user
            order by c.created_at desc limit 10) c), '[]'::jsonb));
end $$;

/** A short code that another of the person's accounts types to link with this one. Lasts 10 minutes. */
create or replace function public.acct_link_code_new(_app text default null) returns jsonb
language plpgsql volatile security definer set search_path to 'public' as $$
declare
  _uid uuid := auth.uid();
  _alpha constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  _bytes bytea := extensions.gen_random_bytes(8);
  _raw text := '';
  i int;
begin
  if _uid is null or public._acct_is_anon() then raise exception 'Sign in first'; end if;
  for i in 0..7 loop
    _raw := _raw || substr(_alpha, (get_byte(_bytes, i) % 32) + 1, 1);
  end loop;
  delete from public.acct_link_codes where user_id = _uid or expires_at < now();
  insert into public.acct_link_codes (code_hash, user_id, app)
    values (encode(extensions.digest(_raw, 'sha256'), 'hex'), _uid, coalesce(nullif(_app, ''), 'unknown'));
  return jsonb_build_object('code', left(_raw, 4) || '-' || right(_raw, 4), 'expires_at', now() + interval '10 minutes');
end $$;

/** Shared by peek and redeem: finds the code's account, counting wrong tries (10 an hour). */
create or replace function public._acct_code_owner(_code text, _consume boolean) returns jsonb
language plpgsql volatile security definer set search_path to 'public' as $$
declare
  _uid uuid := auth.uid();
  _norm text := upper(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9]', '', 'g'));
  _hash text;
  _other uuid;
begin
  if _uid is null or public._acct_is_anon() then return jsonb_build_object('ok', false, 'error', 'Sign in first'); end if;
  if (select count(*) from public.acct_link_attempts a where a.user_id = _uid and a.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many wrong codes. Try again in an hour.');
  end if;
  _hash := encode(extensions.digest(_norm, 'sha256'), 'hex');
  if _consume then
    delete from public.acct_link_codes where code_hash = _hash and expires_at > now() returning user_id into _other;
  else
    select user_id into _other from public.acct_link_codes where code_hash = _hash and expires_at > now();
  end if;
  if _other is null then
    insert into public.acct_link_attempts (user_id) values (_uid);
    return jsonb_build_object('ok', false, 'error', 'That code is wrong or has expired. Make a new one on the other account.');
  end if;
  if _other = _uid then return jsonb_build_object('ok', false, 'error', 'That code is from this same account. Sign in to your other account to type it.'); end if;
  return jsonb_build_object('ok', true, 'other', _other);
end $$;

/** Shows whose code this is, without linking yet. */
create or replace function public.acct_link_code_peek(_code text) returns jsonb
language plpgsql volatile security definer set search_path to 'public' as $$
declare r jsonb := public._acct_code_owner(_code, false);
begin
  if not (r ->> 'ok')::boolean then return r; end if;
  return jsonb_build_object('ok', true, 'account', public._acct_account_card((r ->> 'other')::uuid),
    'already_linked', exists (select 1 from public.linked_accounts l
      where l.user_a = least(auth.uid(), (r ->> 'other')::uuid) and l.user_b = greatest(auth.uid(), (r ->> 'other')::uuid)));
end $$;

/** Links the signed-in account with the code's account. The code works once. */
create or replace function public.acct_link_code_redeem(_code text) returns jsonb
language plpgsql volatile security definer set search_path to 'public' as $$
declare
  _uid uuid := auth.uid();
  r jsonb := public._acct_code_owner(_code, true);
  _other uuid;
begin
  if not (r ->> 'ok')::boolean then return r; end if;
  _other := (r ->> 'other')::uuid;
  if (select count(*) from public.linked_accounts where _uid in (user_a, user_b)) >= 5
     or (select count(*) from public.linked_accounts where _other in (user_a, user_b)) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'An account can be linked to at most 5 others.');
  end if;
  insert into public.linked_accounts (user_a, user_b) values (least(_uid, _other), greatest(_uid, _other)) on conflict do nothing;
  return jsonb_build_object('ok', true, 'account', public._acct_account_card(_other));
end $$;

-- ---------- Cross-posting ----------

/** Where a new post made in _from_app can also go: this account and linked accounts, in the other apps. */
create or replace function public.acct_share_targets(_from_app text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid();
begin
  if _uid is null or public._acct_is_anon() then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', a.uid, 'app', x.app, 'app_label', public._acct_app_label(x.app), 'is_me', a.uid = _uid,
             'handle', p ->> 'handle', 'name', p ->> 'name', 'avatar', p ->> 'avatar',
             'blocked', public._acct_block_reason(_uid, a.uid, x.app))
           order by array_position(public._acct_apps(), x.app), a.uid <> _uid, a.linked_at)
    from (
      select _uid as uid, null::timestamptz as linked_at
      union all
      select case when l.user_a = _uid then l.user_b else l.user_a end, l.created_at
      from public.linked_accounts l where _uid in (l.user_a, l.user_b)
    ) a
    cross join unnest(public._acct_apps()) as x(app)
    cross join lateral (select public._acct_app_profile(a.uid, x.app) as p) pp
    where x.app <> _from_app and p is not null), '[]'::jsonb);
end $$;

/**
 * Copies the caller's own new post from _source_app into each ticked target ({user_id, app}). Returns one result
 * per target. The copy is that account's own post in that app; the app's own triggers run on it as that account.
 */
create or replace function public.acct_crosspost(_source_app text, _source_id uuid, _targets jsonb) returns jsonb
language plpgsql volatile security definer set search_path to 'public' as $$
declare
  _uid uuid := auth.uid();
  _text text := '';
  _images text[] := '{}';
  _video text;
  _thumb text;
  _src_ok boolean := false;
  _src_err text;
  t jsonb;
  _tu uuid;
  _ta text;
  _why text;
  _new uuid;
  _out jsonb := '[]'::jsonb;
  _old_claims text := current_setting('request.jwt.claims', true);
  _old_sub text := current_setting('request.jwt.claim.sub', true);
  _plan public.xora_plans;
  _xtext text;
  _ximgs text[];
  _from text := public._acct_app_label(_source_app);
  r record;
begin
  if _uid is null or public._acct_is_anon() then raise exception 'Sign in first'; end if;
  if _source_app is null or not (_source_app = any (public._acct_apps())) then raise exception 'Unknown app'; end if;
  if jsonb_typeof(_targets) <> 'array' or jsonb_array_length(_targets) = 0 then return '[]'::jsonb; end if;
  if jsonb_array_length(_targets) > 12 then raise exception 'Too many places at once'; end if;

  -- Read the post itself, so the copy is exactly what was posted. Only public posts by the caller.
  if _source_app = 'primegram' then
    select * into r from public.posts p where p.id = _source_id and p.user_id = _uid;
    if found then
      if r.media_type = 'story' then _src_err := 'Stories aren''t shared to other apps';
      elsif r.is_adult or r.sensitivity > 0 then _src_err := 'Sensitive posts stay on Primegram X';
      elsif r.visibility <> 'public' or r.group_id is not null or r.ppv_item_id is not null or r.archived_at is not null then
        _src_err := 'Only public posts can be shared to other apps';
      elsif r.created_at > now() + interval '1 minute' then _src_err := 'Scheduled posts are shared when they go out';
      else
        _src_ok := true;
        _text := coalesce(r.caption, '');
        if jsonb_typeof(r.media_items) = 'array' and jsonb_array_length(r.media_items) > 0 then
          select coalesce(array_agg(e ->> 'url' order by o) filter (where coalesce(e ->> 'type', 'image') = 'image' and e ->> 'url' ~ '^https://'), '{}')
            into _images from jsonb_array_elements(r.media_items) with ordinality as m(e, o);
          if cardinality(_images) = 0 then
            select e ->> 'url', e ->> 'thumb' into _video, _thumb from jsonb_array_elements(r.media_items) with ordinality as m(e, o)
              where e ->> 'type' = 'video' and e ->> 'url' ~ '^https://' order by o limit 1;
          end if;
        elsif r.media_url ~ '^https://' then
          if r.media_type = 'video' then _video := r.media_url; _thumb := r.thumbnail_url;
          elsif r.media_type = 'image' then _images := array[r.media_url];
          end if;
        end if;
      end if;
    end if;
  elsif _source_app = 'pixel' then
    select * into r from pixel.posts p where p.id = _source_id and p.user_id = _uid;
    if found then
      if r.audience <> 'public' or r.repost_of is not null or r.poll_options is not null or r.created_at > now() + interval '2 minutes' then
        _src_err := 'Only public posts can be shared to other apps';
      else
        _src_ok := true;
        _text := coalesce(r.caption, '');
        if r.media_type = 'video' and r.video_url ~ '^https://' then _video := r.video_url;
        elsif r.photos is not null then _images := r.photos;
        elsif r.image_url ~ '^https://' then _images := array[r.image_url];
        end if;
      end if;
    end if;
  elsif _source_app = 'xora' then
    select * into r from public.xora_posts p where p.id = _source_id and p.user_id = _uid;
    if found then
      if r.reply_to_id is not null or r.repost_of_id is not null or r.quote_of_id is not null then
        _src_err := 'Replies, reposts and quotes stay on XORA';
      else
        _src_ok := true;
        _text := coalesce(r.content, '');
        if r.media_type = 'video' then _video := r.media_urls[1]; _thumb := r.video_thumb_url;
        elsif cardinality(r.media_urls) > 0 then _images := r.media_urls;
        end if;
      end if;
    end if;
  elsif _source_app = 'nuron' then
    select * into r from public.ac_statuses s where s.id = _source_id and s.user_id = _uid and s.expires_at > now();
    if found then
      if r.kind <> 'text' then _src_err := 'Only text statuses can be shared to other apps';
      else _src_ok := true; _text := coalesce(r.body, '');
      end if;
    end if;
  end if;
  if not _src_ok then raise exception '%', coalesce(_src_err, 'Post not found'); end if;
  _text := btrim(_text);
  _images := (select coalesce(array_agg(u order by o), '{}') from unnest(_images) with ordinality as z(u, o) where u ~ '^https://' and o <= 10);
  if _text = '' and cardinality(_images) = 0 and _video is null then raise exception 'Nothing to share'; end if;

  for t in select * from jsonb_array_elements(_targets) loop
    _tu := null; _ta := t ->> 'app'; _new := null; _why := null;
    begin _tu := (t ->> 'user_id')::uuid; exception when others then _tu := null; end;

    if _tu is null or _ta is null or not (_ta = any (public._acct_apps())) then _why := 'Unknown place';
    elsif _ta = _source_app then _why := 'Same app';
    elsif _tu <> _uid and not exists (select 1 from public.linked_accounts l where l.user_a = least(_uid, _tu) and l.user_b = greatest(_uid, _tu)) then
      _why := 'Not a linked account';
    elsif exists (select 1 from public.acct_crossposts c where c.source_app = _source_app and c.source_id = _source_id
                    and c.target_app = _ta and c.target_user = _tu and c.status = 'posted') then
      _why := 'Already shared there';
    else
      _why := public._acct_block_reason(_uid, _tu, _ta);
    end if;
    if _why is null and _ta = 'nuron' and _text = '' then
      _why := 'Nuron statuses take text only';
    end if;

    if _why is null then
      begin
        if _tu <> _uid then
          -- Run the insert as that account, so the app's triggers and checks see its own id.
          perform set_config('request.jwt.claims', jsonb_build_object('sub', _tu, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
          perform set_config('request.jwt.claim.sub', _tu::text, true);
        end if;

        if _ta = 'primegram' then
          insert into public.posts (user_id, caption, media_type, media_url, media_items, thumbnail_url, visibility)
          values (_tu, nullif(_text, ''),
                  case when _video is not null then 'video' when cardinality(_images) > 0 then 'image' else 'text' end,
                  coalesce(_video, _images[1]),
                  case when cardinality(_images) > 1 then
                    (select jsonb_agg(jsonb_build_object('url', u, 'type', 'image', 'thumb', null) order by o) from unnest(_images) with ordinality as z(u, o))
                  end,
                  case when _video is not null then _thumb end,
                  'public')
          returning id into _new;
        elsif _ta = 'xora' then
          _plan := public.xora_plan_of(_tu);
          _xtext := _text;
          if char_length(_xtext) > _plan.post_chars then _xtext := left(_xtext, greatest(_plan.post_chars - 1, 0)) || '…'; end if;
          _ximgs := _images[1:greatest(_plan.photos, 1)];
          insert into public.xora_posts (user_id, content, media_urls, media_type, video_thumb_url)
          values (_tu, _xtext,
                  case when _video is not null then array[_video] else _ximgs end,
                  case when _video is not null then 'video' when cardinality(_ximgs) > 0 then 'image' end,
                  case when _video is not null then _thumb end)
          returning id into _new;
        elsif _ta = 'pixel' then
          insert into pixel.posts (user_id, caption, media_type, image_url, video_url, photos, audience)
          values (_tu, _text,
                  case when _video is not null then 'video' else 'image' end,
                  coalesce(_video, _images[1]),
                  _video,
                  case when _video is null and cardinality(_images) > 1 then _images end,
                  'public')
          returning id into _new;
        elsif _ta = 'nuron' then
          insert into public.ac_statuses (user_id, kind, body)
          values (_tu, 'text', left(_text, 700))
          returning id into _new;
        end if;

        perform set_config('request.jwt.claims', coalesce(_old_claims, ''), true);
        perform set_config('request.jwt.claim.sub', coalesce(_old_sub, ''), true);
        insert into public.acct_crossposts (owner_id, source_app, source_id, target_app, target_user, target_id, status)
          values (_uid, _source_app, _source_id, _ta, _tu, _new, 'posted');
      exception when others then
        perform set_config('request.jwt.claims', coalesce(_old_claims, ''), true);
        perform set_config('request.jwt.claim.sub', coalesce(_old_sub, ''), true);
        _why := sqlerrm;
        _new := null;
      end;
    end if;

    if _why is not null then
      insert into public.acct_crossposts (owner_id, source_app, source_id, target_app, target_user, status, error)
        select _uid, _source_app, _source_id, _ta, _tu, 'failed', left(_why, 300)
        where _tu is not null and _ta = any (public._acct_apps());
    end if;
    _out := _out || jsonb_build_array(jsonb_build_object('user_id', _tu, 'app', _ta, 'app_label', public._acct_app_label(_ta),
      'ok', _why is null, 'id', _new, 'error', _why, 'from', _from));
  end loop;
  return _out;
end $$;

revoke all on function public._acct_apps() from public, anon;
revoke all on function public._acct_app_profile(uuid, text) from public, anon, authenticated;
revoke all on function public._acct_email_hint(uuid) from public, anon, authenticated;
revoke all on function public._acct_has_mfa(uuid, boolean) from public, anon, authenticated;
revoke all on function public._acct_block_reason(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public._acct_account_card(uuid) from public, anon, authenticated;
revoke all on function public._acct_code_owner(text, boolean) from public, anon, authenticated;
revoke all on function public.acct_center() from public, anon;
revoke all on function public.acct_link_code_new(text) from public, anon;
revoke all on function public.acct_link_code_peek(text) from public, anon;
revoke all on function public.acct_link_code_redeem(text) from public, anon;
revoke all on function public.acct_share_targets(text) from public, anon;
revoke all on function public.acct_crosspost(text, uuid, jsonb) from public, anon;
grant execute on function public.acct_center() to authenticated;
grant execute on function public.acct_link_code_new(text) to authenticated;
grant execute on function public.acct_link_code_peek(text) to authenticated;
grant execute on function public.acct_link_code_redeem(text) to authenticated;
grant execute on function public.acct_share_targets(text) to authenticated;
grant execute on function public.acct_crosspost(text, uuid, jsonb) to authenticated;
