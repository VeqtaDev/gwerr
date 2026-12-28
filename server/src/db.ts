/** La base : un seul fichier SQLite. Les règles d'accès sont dans app.ts, les bornes de chaque valeur sont ici. */
import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
create table people (
  id text primary key,
  -- Vide : compte supprimé, gardé sans nom parce que d'autres ont acheté ses projets.
  email text unique,
  name text check (length(name) between 2 and 30),
  -- Le nom sans majuscules, pour que deux personnes ne se ressemblent pas.
  name_key text unique,
  created integer not null
) strict;
create table codes (email text primary key, hash text not null, expires integer not null, tries integer not null default 0) strict;
create table sessions (hash text primary key, person text not null references people (id) on delete cascade, expires integer not null) strict;
create index sessions_person on sessions (person);

-- Un compte Stripe par vendeur. ready : Stripe a vérifié son identité et accepte de le payer.
create table sellers (person text primary key references people (id) on delete cascade, account text not null unique, ready integer not null default 0) strict;

create table works (
  id text primary key,
  author text not null references people (id),
  title text not null check (length(title) between 1 and 80),
  -- Le titre sans accents ni majuscules, pour la recherche.
  find text not null,
  description text not null default '' check (length(description) <= 1000),
  -- 0 : gratuit. Sous 1 €, les frais de paiement mangeraient tout.
  cents integer not null check (cents = 0 or cents between 100 and 50000),
  bpm real not null check (bpm between 20 and 400),
  seconds real not null check (seconds between 0 and 36000),
  cover text not null check (length(cover) < 60000),
  preview_from real not null check (preview_from >= 0),
  -- draft : fichiers en cours d'envoi. removed : retiré par l'auteur. banned : retiré par Gwerr.
  status text not null default 'draft' check (status in ('draft', 'live', 'removed', 'banned')),
  bytes integer not null default 0,
  downloads integer not null default 0,
  created integer not null
) strict;
create index works_recent on works (created desc) where status = 'live';
create index works_author on works (author, created);

create table purchases (
  work text not null references works (id),
  buyer text not null references people (id),
  cents integer not null,
  session text not null unique,
  payment text unique,
  created integer not null,
  primary key (work, buyer)
) strict;
create index purchases_buyer on purchases (buyer);
create table downloads (work text not null references works (id) on delete cascade, person text not null references people (id) on delete cascade, primary key (work, person)) strict, without rowid;
create table reports (
  work text not null references works (id) on delete cascade,
  person text not null references people (id) on delete cascade,
  reason text not null check (length(reason) between 3 and 1000),
  created integer not null,
  primary key (work, person)
) strict;
`

export function openBase(path: string) {
  const db = new DatabaseSync(path)
  db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma foreign_keys = on; pragma busy_timeout = 5000')
  const { user_version } = db.prepare('pragma user_version').get() as { user_version: number }
  if (user_version === 0) db.exec(`begin; ${SCHEMA} pragma user_version = 1; commit`)
  return db
}
export type Base = DatabaseSync
