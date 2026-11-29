-- Applied live on 2026-11-29: indexes for every unindexed foreign key, and RLS policies rewritten to evaluate
-- auth.uid()/auth.jwt()/auth.role() once per query instead of once per row. Same rules, faster.
create index if not exists idx_profiles_referred_by on public.profiles (referred_by);
create index if not exists idx_chat_groups_created_by on public.chat_groups (created_by);
create index if not exists idx_follows_following_id on public.follows (following_id);
create index if not exists idx_group_calls_group_id on public.group_calls (group_id);
create index if not exists idx_group_messages_reply_to on public.group_messages (reply_to);
create index if not exists idx_group_messages_sender_id on public.group_messages (sender_id);
create index if not exists idx_hangout_answers_prompt_id on public.hangout_answers (prompt_id);
create index if not exists idx_hangout_answers_user_id on public.hangout_answers (user_id);
create index if not exists idx_hangout_prompts_author_id on public.hangout_prompts (author_id);
create index if not exists idx_hangout_votes_user_id on public.hangout_votes (user_id);
create index if not exists idx_live_comments_user_id on public.live_comments (user_id);
create index if not exists idx_live_streams_host_id on public.live_streams (host_id);
create index if not exists idx_messages_ppv_item_id on public.messages (ppv_item_id);
create index if not exists idx_messages_reply_to on public.messages (reply_to);
create index if not exists idx_music_tracks_user_id on public.music_tracks (user_id);
create index if not exists idx_pair_streaks_user_b on public.pair_streaks (user_b);
create index if not exists idx_post_boosts_post_id on public.post_boosts (post_id);
create index if not exists idx_post_viewers_viewer_id on public.post_viewers (viewer_id);
create index if not exists idx_posts_ppv_item_id on public.posts (ppv_item_id);
create index if not exists idx_ppv_items_owner_id on public.ppv_items (owner_id);
create index if not exists idx_ppv_items_receiver_id on public.ppv_items (receiver_id);
create index if not exists idx_prime_subscriptions_user_id on public.prime_subscriptions (user_id);
create index if not exists idx_push_subscriptions_user_id on public.push_subscriptions (user_id);
create index if not exists idx_push_tokens_user_id on public.push_tokens (user_id);
create index if not exists idx_reel_comments_reel_id on public.reel_comments (reel_id);
create index if not exists idx_reel_saves_reel_id on public.reel_saves (reel_id);
create index if not exists idx_reel_viewers_viewer_id on public.reel_viewers (viewer_id);
create index if not exists idx_referral_bonuses_referred_id on public.referral_bonuses (referred_id);
create index if not exists idx_subscriptions_creator_id on public.subscriptions (creator_id);
create index if not exists idx_support_tickets_user_id on public.support_tickets (user_id);
create index if not exists idx_user_blocks_blocked_id on public.user_blocks (blocked_id);
create index if not exists idx_video_chat_reports_reporter_id on public.video_chat_reports (reporter_id);
create index if not exists idx_aurora_devices_user_id on public.aurora_devices (user_id);
create index if not exists idx_aurora_commands_user_id on public.aurora_commands (user_id);

do $$
declare p record; q text; w text; stmt text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public'
      and (coalesce(qual,'') || coalesce(with_check,'')) ~ 'auth\.(uid|jwt|role)\(\)'
      and (coalesce(qual,'') || coalesce(with_check,'')) !~* 'select\s+auth\.(uid|jwt|role)\(\)'
  loop
    q := case when p.qual is null then null else regexp_replace(p.qual, 'auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g') end;
    w := case when p.with_check is null then null else regexp_replace(p.with_check, 'auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g') end;
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if q is not null then stmt := stmt || format(' using (%s)', q); end if;
    if w is not null then stmt := stmt || format(' with check (%s)', w); end if;
    execute stmt;
  end loop;
end $$;
