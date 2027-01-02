-- The tick needs an ID check: the kind of ID, its back (cards) and a photo of the person holding it.
-- Files stay in the private verification-docs bucket and are deleted once an admin decides.
alter table public.verification_requests
  add column if not exists doc_type text check (doc_type in ('national_id', 'drivers_licence', 'passport', 'other_id')),
  add column if not exists back_path text,
  add column if not exists selfie_path text;

drop function if exists public.submit_verification_request(text, text, text, text[], text);
create or replace function public.submit_verification_request(
  _category text, _full_name text, _document_path text, _links text[], _note text,
  _doc_type text default null, _back_path text default null, _selfie_path text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); why text; l text; rid uuid; f text; nm text := btrim(coalesce(_full_name, ''));
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  why := public.my_verification_block();
  if why is not null then raise exception '%', why using errcode = '42501'; end if;
  if _category is null or _category not in ('creator', 'public_figure', 'business', 'journalist', 'other') then raise exception 'Pick a category' using errcode = '22023'; end if;
  if char_length(nm) < 2 or char_length(nm) > 100 then raise exception 'Enter your full name' using errcode = '22023'; end if;
  if _doc_type is null or _doc_type not in ('national_id', 'drivers_licence', 'passport', 'other_id') then
    raise exception 'Update the app, then pick the kind of ID' using errcode = '22023';
  end if;
  if _document_path is null or _selfie_path is null then raise exception 'Add your ID and a photo of you holding it' using errcode = '22023'; end if;
  if _doc_type in ('national_id', 'drivers_licence') and _back_path is null then raise exception 'Add the back of your ID' using errcode = '22023'; end if;
  foreach f in array array_remove(array[_document_path, _back_path, _selfie_path], null) loop
    if split_part(f, '/', 1) <> me::text or char_length(f) > 200
       or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = f) then
      raise exception 'Upload your ID documents first' using errcode = '22023';
    end if;
  end loop;
  if cardinality(coalesce(_links, '{}')) > 5 then raise exception 'Add up to 5 links' using errcode = '22023'; end if;
  foreach l in array coalesce(_links, '{}') loop
    if l is null or l !~ '^https://[^\s]{4,190}$' then raise exception 'Links must start with https://' using errcode = '22023'; end if;
  end loop;
  if _note is not null and char_length(_note) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '22023'; end if;
  insert into public.verification_requests (user_id, category, full_name, document_path, links, note, doc_type, back_path, selfie_path)
  values (me, _category, nm, _document_path, coalesce(_links, '{}'), nullif(btrim(coalesce(_note, '')), ''), _doc_type, _back_path, _selfie_path)
  returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_verification_request(text, text, text, text[], text, text, text, text) from public, anon;
grant execute on function public.submit_verification_request(text, text, text, text[], text, text, text, text) to authenticated;

-- Forget the file names once a request is decided.
create or replace function public._forget_verification_files() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status <> 'pending' then new.document_path := null; new.back_path := null; new.selfie_path := null; end if;
  return new;
end $$;
drop trigger if exists forget_verification_files on public.verification_requests;
create trigger forget_verification_files before update on public.verification_requests
  for each row execute function public._forget_verification_files();
