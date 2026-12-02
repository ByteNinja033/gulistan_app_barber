// Server-only PostgreSQL layer. Set DATABASE_URL; tables are created automatically on first start
// (no manual SQL to run). Photos are stored in the database too, so no disk is needed.
import pg from "pg";

pg.types.setTypeParser(20, (v) => Number(v)); // bigint (Telegram ids, counts) -> number

const g = globalThis;
export const pool = () => {
  if (!g.__pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    g.__pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL, max: 10,
      ssl: /sslmode=require|supabase|neon\.tech|render\.com/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
    });
  }
  return g.__pool;
};

const SCHEMA = `
create table if not exists profiles (
  id uuid primary key default gen_random_uuid(),
  tg_id bigint unique not null, name text, phone text, created_at timestamptz not null default now());
create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id) on delete set null,
  name text not null, address text not null, kids boolean not null default false,
  photos text[] not null default '{}', views_month int not null default 0, bookings_month int not null default 0,
  sub_status text not null default 'trial' check (sub_status in ('trial','active','expired')),
  sub_ends_at timestamptz not null default now() + interval '30 days', sub_reminded boolean not null default false,
  created_at timestamptz not null default now());
create table if not exists barbers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  name text not null, experience_years int not null default 0, phone text, avatar_url text,
  status text not null default 'work' check (status in ('work','lunch')),
  queue_count int not null default 0 check (queue_count >= 0), hold_until timestamptz,
  work_start text not null default '09:00', work_end text not null default '20:00',
  tg_id bigint, rating_access boolean not null default false,
  served_total int not null default 0, no_shows int not null default 0, created_at timestamptz not null default now());
create table if not exists barber_services (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  name jsonb not null, price_uzs int not null, duration_min int not null default 30);
create table if not exists barber_busy (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  starts_at timestamptz not null, ends_at timestamptz not null, note text);
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  author_id uuid not null references profiles(id) on delete cascade,
  author_name text not null, stars int not null check (stars between 1 and 5), body text,
  created_at timestamptz not null default now(), unique (shop_id, author_id));
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  barber_id uuid not null references barbers(id) on delete cascade,
  client_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('hold','slot')),
  status text not null check (status in ('held','arrived','cancelled','expired','booked','done','no_show')),
  hold_until timestamptz, starts_at timestamptz, ends_at timestamptz,
  service_id uuid, service_name text, price_uzs int, client_name text, client_phone text,
  created_at timestamptz not null default now());
create table if not exists payments (
  id uuid primary key default gen_random_uuid(), seq bigserial,
  shop_id uuid not null references shops(id) on delete cascade,
  amount_uzs int not null, state text not null default 'new', provider_trans_id text, paid_at timestamptz,
  created_at timestamptz not null default now());
create table if not exists shop_views (shop_id uuid, viewer_id uuid, day date, primary key (shop_id, viewer_id, day));
create table if not exists media (name text primary key, type text not null, data bytea not null, created_at timestamptz not null default now());
create index if not exists barbers_shop on barbers(shop_id);
create index if not exists bookings_barber on bookings(barber_id, status);
create index if not exists bookings_client on bookings(client_id);
`;

/** Run a query (creates tables on the very first call). */
export async function q(sql, params = [], c) {
  if (!g.__ready) g.__ready = pool().query(SCHEMA).catch((e) => { g.__ready = null; throw e; });
  await g.__ready;
  return (c || pool()).query(sql, params);
}

/** Run fn(client) inside a transaction. */
export async function tx(fn) {
  await q("select 1");
  const c = await pool().connect();
  try { await c.query("begin"); const r = await fn(c); await c.query("commit"); return r; }
  catch (e) { await c.query("rollback").catch(() => {}); throw e; }
  finally { c.release(); }
}
