-- Chatbot icons uploaded from Settings > Look. One small image per bot (resized to 256px in
-- the browser), served publicly from /api/avatar/<botId>?v=<sha>. Base64 text rather than
-- bytea so PostgREST returns it as-is.
create table if not exists public.bot_avatars (
  bot_id uuid primary key references public.bots(id) on delete cascade,
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  data_b64 text not null check (length(data_b64) <= 350000), -- about 256 KB of image
  sha text not null,
  updated_at timestamptz not null default now()
);

-- Service role only: the dashboard writes through server actions and the public route reads
-- with the admin client. No policies, so anon/authenticated clients see nothing.
alter table public.bot_avatars enable row level security;
