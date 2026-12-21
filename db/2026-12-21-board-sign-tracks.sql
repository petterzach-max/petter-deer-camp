-- Camp board, deer sign map, blood trail tracks. Same access model as everything else.
create table if not exists board_items (
  id bigserial primary key, client_id uuid unique not null,
  text text not null, done boolean not null default false,
  created_by text, created_at timestamptz not null default now(), done_at timestamptz
);
create table if not exists sign_marks (
  id bigserial primary key, client_id uuid unique not null,
  kind text not null, lat double precision not null, lon double precision not null,
  note text, photo_path text, hunter text,
  seen_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table if not exists tracks (
  id bigserial primary key, client_id uuid unique not null,
  hunter text, stand_id int references stands(id),
  started_at timestamptz not null default now(), ended_at timestamptz,
  shot jsonb, hit jsonb, path jsonb, blood jsonb, outcome text, notes text,
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['board_items','sign_marks','tracks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists camp_rw on %I', t);
    execute format('create policy camp_rw on %I for all to authenticated using (is_camp_member()) with check (is_camp_member())', t);
    execute format('grant select, insert, update, delete on %I to authenticated, service_role', t);
    execute format('grant usage, select on sequence %I to authenticated, service_role', t || '_id_seq');
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;
select table_name from information_schema.tables where table_schema = 'public' and table_name in ('board_items','sign_marks','tracks') order by 1;
