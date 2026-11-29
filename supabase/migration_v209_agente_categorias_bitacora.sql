-- =====================================================================
-- Migración v209: categorías del conocimiento del agente y bitácora.
--  * agente_conocimiento.categoria (General, Legal, Banco, Notaría, CBR, Municipal, Modalidades)
--  * agente_bitacora: registro de consultas, aprendizajes y decisiones
--    (la ve solo el administrador; cada usuario puede insertar lo suyo).
-- Requiere v205, v207 y v208. Es seguro correr varias veces.
-- =====================================================================
alter table agente_conocimiento add column if not exists categoria text not null default 'General';

create table if not exists agente_bitacora (
  id          bigint generated always as identity primary key,
  tipo        text not null check (tipo in ('consulta','aprendizaje','valoracion')),
  pregunta    text,
  respuesta   text,
  detalle     text,
  autor       uuid default auth.uid(),
  autor_email text,
  created_at  timestamptz not null default now()
);
alter table agente_bitacora enable row level security;
drop policy if exists "agbit_select" on agente_bitacora;
drop policy if exists "agbit_insert" on agente_bitacora;
drop policy if exists "agbit_delete" on agente_bitacora;
create policy "agbit_select" on agente_bitacora for select to authenticated using (es_admin());
create policy "agbit_insert" on agente_bitacora for insert to authenticated
  with check ((puede_ver_escrituracion() or puede_ver_nominacion()) and autor = auth.uid());
create policy "agbit_delete" on agente_bitacora for delete to authenticated using (es_admin());
revoke all on agente_bitacora from anon, authenticated;
grant select, insert, delete on agente_bitacora to authenticated;
grant all on agente_bitacora to service_role;
