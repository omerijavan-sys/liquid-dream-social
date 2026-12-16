-- Instagram-style profile links: up to 5 {title, url} entries, https only.
create or replace function public.valid_profile_links(l jsonb) returns boolean
language sql immutable set search_path to '' as $$
  select jsonb_typeof(l) = 'array' and jsonb_array_length(l) <= 5 and not exists (
    select 1 from jsonb_array_elements(l) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'url','') !~ '^https://[^\s]{3,}$'
       or length(e->>'url') > 300
       or length(coalesce(e->>'title','')) > 40
  )
$$;
alter table public.profiles add column if not exists links jsonb not null default '[]'::jsonb;
alter table public.profiles drop constraint if exists profiles_links_valid;
alter table public.profiles add constraint profiles_links_valid check (public.valid_profile_links(links));
