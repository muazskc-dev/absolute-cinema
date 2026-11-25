/** Ordered, append-only. Never edit an applied migration; add a new one. */
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: `
create table users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);

create table device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index device_tokens_user_idx on device_tokens(user_id);

create table ws_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  ticket_hash bytea not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index ws_tickets_expiry_idx on ws_tickets(expires_at);

create table rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references users(id),
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'waiting'
    check (status in ('waiting','active','ended')),
  invite_token_hash bytea not null,
  keep_in_sync boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);

create table room_members (
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'guest' check (role in ('host','guest')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- Backstop for the two-member rule; join also locks the room row.
create or replace function enforce_room_capacity() returns trigger as $$
begin
  if (select count(*) from room_members where room_id = new.room_id) >= 2 then
    raise exception 'room_full';
  end if;
  return new;
end;
$$ language plpgsql;

create trigger room_capacity
before insert on room_members
for each row execute function enforce_room_capacity();

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  sender_id uuid not null references users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index chat_room_created_idx on chat_messages(room_id, created_at desc, id desc);

create table chat_reactions (
  message_id uuid not null references chat_messages(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 32),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table room_timeline_snapshots (
  room_id uuid primary key references rooms(id) on delete cascade,
  media_id text,
  anchor_position double precision not null default 0,
  anchor_server_time bigint not null,
  playback_rate double precision not null default 1,
  paused boolean not null default true,
  revision bigint not null default 0,
  controller_id uuid references users(id),
  media_descriptor jsonb,
  updated_at timestamptz not null default now()
);
`,
  },
];
