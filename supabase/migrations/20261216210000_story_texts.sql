-- Text on stories: up to 5 pieces of text, each with its words, position (0–1), colour, highlight and size.
alter table public.posts add column if not exists story_texts jsonb;
alter table public.posts drop constraint if exists valid_story_texts;
alter table public.posts add constraint valid_story_texts check (
  story_texts is null or (
    jsonb_typeof(story_texts) = 'array'
    and jsonb_array_length(story_texts) <= 5
    and pg_column_size(story_texts) <= 4000
  )
);
