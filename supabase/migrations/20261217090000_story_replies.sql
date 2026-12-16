-- Story replies by DM: a reply to a story is a normal message whose media_type is
-- 'story_reply'. media_url keeps a small preview of the story (so it still shows after
-- the story expires) and shared_ref holds the story's post id.
alter table public.messages add column if not exists shared_ref uuid;

alter table public.messages drop constraint if exists messages_media_type_check;
alter table public.messages add constraint messages_media_type_check
  check (media_type = any (array['image','video','audio','post','reel','ppv','gif','story_reply']));
