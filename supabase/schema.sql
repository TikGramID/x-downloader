-- ============================================================
--  X Downloader — skema database Supabase
--  Jalankan di: Supabase Dashboard -> SQL Editor -> New query
-- ============================================================

create table if not exists public.downloads (
  uid        text primary key,              -- id unik dari aplikasi
  tweet_id   text not null,
  tweet_url  text,
  author     text,
  text       text,
  media_type text not null check (media_type in ('photo', 'video', 'gif')),
  media_url  text not null,
  thumb      text,
  quality    text,
  created_at timestamptz not null default now()
);

create index if not exists downloads_created_at_idx
  on public.downloads (created_at desc);

-- Row Level Security
alter table public.downloads enable row level security;

-- Kebijakan publik (anon) untuk insert & baca riwayat.
-- Catatan: ini berarti siapa pun dengan anon key dapat membaca/menghapus
-- semua baris. Untuk aplikasi pribadi, ganti dengan auth users:
--   create policy "own rows" on public.downloads
--     for all using (auth.uid() = user_id);
create policy "anon_select" on public.downloads
  for select using (true);

create policy "anon_insert" on public.downloads
  for insert with check (true);

create policy "anon_delete" on public.downloads
  for delete using (true);
