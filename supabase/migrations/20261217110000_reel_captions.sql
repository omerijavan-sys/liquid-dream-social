-- Auto captions on reels: [{ "start": seconds, "end": seconds, "text": "..." }, ...]
-- Written by the creator's device (speech to text, then edited by the creator before posting).
-- Viewers can turn them off in their own settings; they are never burned into the video.
alter table public.reels add column if not exists captions jsonb;
alter table public.reels drop constraint if exists reels_captions_shape;
alter table public.reels add constraint reels_captions_shape check (
  captions is null or (jsonb_typeof(captions) = 'array' and jsonb_array_length(captions) <= 600 and pg_column_size(captions) <= 120000)
);
