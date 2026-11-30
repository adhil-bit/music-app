-- Music catalogue: songs found by the daily new-release job.
-- Additive only - users / playlists / tracks are untouched.

create table if not exists artists (
  id         bigserial primary key,
  name       text not null,
  name_lc    text generated always as (lower(name)) stored,
  created_at timestamptz not null default now()
);
create unique index if not exists artists_name_lc on artists (name_lc);

create table if not exists albums (
  id           bigserial primary key,
  title        text not null,
  artist_id    bigint references artists on delete set null,
  release_date date,
  cover_url    text,
  itunes_id    bigint unique
);

create table if not exists songs (
  id           bigserial primary key,
  title        text not null,
  artist_id    bigint references artists on delete set null,  -- primary artist
  artists      text,                                          -- display credit, "A, B & C"
  album_id     bigint references albums on delete set null,
  language     text,                                          -- same names as stations: Hindi, Tamil…
  genre        text,
  duration_s   int,
  release_date date,
  cover_url    text,
  itunes_id    bigint unique,
  first_seen   timestamptz not null default now()
);
create index if not exists songs_new on songs (release_date desc, language);

-- Where a song can be played. A song can have several YouTube uploads
-- (lyrical, full video, audio) plus a 30-second iTunes preview.
create table if not exists song_sources (
  song_id     bigint not null references songs on delete cascade,
  provider    text not null,          -- youtube | itunes_preview
  external_id text not null,
  url         text,
  kind        text,                   -- lyrical | video | audio | preview
  full_length boolean not null default false,
  published_at timestamptz,
  added_at    timestamptz not null default now(),
  primary key (provider, external_id)
);
create index if not exists song_sources_song on song_sources (song_id);

-- Every label upload we have seen, so each video is classified once and
-- unmatched ones can be retried (songs often reach iTunes a day or two later).
create table if not exists yt_videos (
  video_id     text primary key,
  channel_id   text not null,
  label        text,
  language     text,
  title        text not null,
  published_at timestamptz,
  status       text not null default 'new',   -- new | skipped | matched | unmatched
  reason       text,                          -- why skipped / what was searched
  song_id      bigint references songs on delete set null,
  tries        int not null default 0,
  checked_at   timestamptz,
  seen_at      timestamptz not null default now()
);
create index if not exists yt_videos_queue on yt_videos (status, published_at desc);

-- Chart snapshots, replaced on every run (e.g. Apple Music top songs, India).
create table if not exists chart_entries (
  chart      text not null,
  rank       int not null,
  song_id    bigint not null references songs on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (chart, rank)
);
