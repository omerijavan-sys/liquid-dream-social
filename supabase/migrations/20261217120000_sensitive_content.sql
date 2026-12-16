-- Sensitive Content Control: creators label what they post, each person chooses how much of it Explore and Reels show them.
--   0 = not sensitive, 1 = sensitive (suggestive, edgy), 2 = very sensitive (graphic, violent)
-- The label can be set by the creator at posting time and by moderators later (they already have update rights).
alter table public.posts add column if not exists sensitivity smallint not null default 0;
alter table public.reels add column if not exists sensitivity smallint not null default 0;
alter table public.posts drop constraint if exists posts_sensitivity_range;
alter table public.posts add constraint posts_sensitivity_range check (sensitivity between 0 and 2);
alter table public.reels drop constraint if exists reels_sensitivity_range;
alter table public.reels add constraint reels_sensitivity_range check (sensitivity between 0 and 2);
create index if not exists posts_sensitivity_idx on public.posts (sensitivity) where sensitivity > 0;
create index if not exists reels_sensitivity_idx on public.reels (sensitivity) where sensitivity > 0;
