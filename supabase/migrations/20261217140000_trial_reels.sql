-- Trial reels: shown to people who don't follow the creator first. The creator can then share with followers.
alter table public.reels add column if not exists is_trial boolean not null default false;
alter table public.reels add column if not exists trial_shared_at timestamptz;
create index if not exists reels_trial_idx on public.reels (user_id) where is_trial;

-- A restrictive policy is ANDed with every other select policy, so followers can't see a trial reel
-- in any feed, profile, link or search. The creator always sees their own.
drop policy if exists "Trial reels are hidden from followers" on public.reels;
create policy "Trial reels are hidden from followers" on public.reels as restrictive for select to authenticated
  using (
    not is_trial
    or user_id = auth.uid()
    or not exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = reels.user_id)
  );

-- Sharing is one-way: once a reel has gone to followers it can't go back to trial.
create or replace function public.reels_trial_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if old.is_trial is not true and new.is_trial is true then new.is_trial := false; new.trial_shared_at := old.trial_shared_at; end if;
    if old.is_trial is true and new.is_trial is not true then new.trial_shared_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists reels_trial_guard on public.reels;
create trigger reels_trial_guard before update on public.reels for each row execute function public.reels_trial_guard();
