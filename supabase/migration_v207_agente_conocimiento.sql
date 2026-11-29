-- =====================================================================
-- Migración v207: conocimiento adicional del agente de Escrituración.
-- El administrador agrega/edita/desactiva textos (procedimientos, reglas
-- internas, preguntas frecuentes) que el agente usa en cada consulta.
-- Requiere v205. Es seguro correr varias veces.
-- =====================================================================
create table if not exists agente_conocimiento (
  id          bigint generated always as identity primary key,
  titulo      text not null,
  contenido   text not null default '',
  activo      boolean not null default true,
  orden       integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
alter table agente_conocimiento enable row level security;

drop policy if exists "agcon_select" on agente_conocimiento;
drop policy if exists "agcon_insert" on agente_conocimiento;
drop policy if exists "agcon_update" on agente_conocimiento;
drop policy if exists "agcon_delete" on agente_conocimiento;
create policy "agcon_select" on agente_conocimiento for select to authenticated using (puede_ver_escrituracion() or puede_ver_nominacion());
create policy "agcon_insert" on agente_conocimiento for insert to authenticated with check (es_admin());
create policy "agcon_update" on agente_conocimiento for update to authenticated using (es_admin()) with check (es_admin());
create policy "agcon_delete" on agente_conocimiento for delete to authenticated using (es_admin());

revoke all on agente_conocimiento from anon, authenticated;
grant select, insert, update, delete on agente_conocimiento to authenticated;
grant all on agente_conocimiento to service_role;
