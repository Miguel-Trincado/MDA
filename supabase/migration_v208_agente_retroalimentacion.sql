-- =====================================================================
-- Migración v208: retroalimentación del agente de Escrituración.
--  * Cualquier usuario con el menú puede valorar una respuesta (👍/👎) y
--    proponer conocimiento nuevo; el administrador revisa y aprueba.
--  * Cada usuario ve solo lo suyo; el administrador ve y gestiona todo.
-- Requiere v205 y v207. Es seguro correr varias veces.
-- =====================================================================
create table if not exists agente_propuestas (
  id           bigint generated always as identity primary key,
  tipo         text not null check (tipo in ('conocimiento','valoracion')),
  titulo       text,
  contenido    text,
  pregunta     text,
  respuesta    text,
  valor        integer check (valor in (-1, 1)),
  comentario   text,
  autor        uuid default auth.uid(),
  autor_email  text,
  estado       text not null default 'pendiente' check (estado in ('pendiente','aprobada','rechazada','revisada')),
  created_at   timestamptz not null default now()
);
alter table agente_propuestas enable row level security;

drop policy if exists "agprop_select" on agente_propuestas;
drop policy if exists "agprop_insert" on agente_propuestas;
drop policy if exists "agprop_update" on agente_propuestas;
drop policy if exists "agprop_delete" on agente_propuestas;
create policy "agprop_select" on agente_propuestas for select to authenticated using (es_admin() or autor = auth.uid());
create policy "agprop_insert" on agente_propuestas for insert to authenticated
  with check ((puede_ver_escrituracion() or puede_ver_nominacion()) and autor = auth.uid());
create policy "agprop_update" on agente_propuestas for update to authenticated using (es_admin()) with check (es_admin());
create policy "agprop_delete" on agente_propuestas for delete to authenticated using (es_admin());

revoke all on agente_propuestas from anon, authenticated;
grant select, insert, update, delete on agente_propuestas to authenticated;
grant all on agente_propuestas to service_role;
