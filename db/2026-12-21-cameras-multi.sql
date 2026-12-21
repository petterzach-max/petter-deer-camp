-- Multi-camera: cameras and their spots can be added/moved from the app (offline-safe client ids).
alter table cameras add column if not exists client_id uuid unique default gen_random_uuid();
alter table cameras add column if not exists created_at timestamptz not null default now();
alter table cameras add column if not exists active boolean not null default true;
alter table camera_placements add column if not exists client_id uuid unique default gen_random_uuid();
alter table camera_placements add column if not exists camera_client_id uuid;
alter table camera_placements add column if not exists created_at timestamptz not null default now();
alter table camera_placements add column if not exists notes text;
select table_name, column_name from information_schema.columns
where table_schema = 'public' and table_name in ('cameras', 'camera_placements') and column_name in ('client_id', 'camera_client_id', 'created_at', 'active', 'notes') order by 1, 2;
