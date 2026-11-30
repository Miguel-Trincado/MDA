-- =====================================================================
-- Migración v211: módulo "Agenda sala piloto" (visitas diarias).
-- Una fila por visita agendada. Pueden ver/editar TODOS los usuarios con perfil
-- (ejecutivas incluidas), salvo a quien se le apague el menú en Usuarios
-- (perfiles_ejecutivas.permisos.agenda = 'false'). Ver: todas las visitas.
-- Crear/editar/eliminar: cada una solo las suyas; admin y jefes todas.
-- Es seguro correr varias veces.
-- =====================================================================

create or replace function public.puede_ver_agenda() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from perfiles_ejecutivas
    where user_id = auth.uid()
      and (rol in ('admin','jefe') or coalesce(permisos->>'agenda', 'true') <> 'false')
  );
$$;
grant execute on function public.puede_ver_agenda() to authenticated;

-- Una visita es "mía" si su ejecutiva coincide con el nombre de ejecutivo de mi perfil.
-- Admin y jefes pueden modificar cualquiera; el resto solo las suyas (pero ven todas).
create or replace function public.puede_editar_visita(ej text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from perfiles_ejecutivas
    where user_id = auth.uid()
      and (rol in ('admin','jefe')
           or (coalesce(permisos->>'agenda', 'true') <> 'false'
               and nullif(btrim(ejecutivo), '') is not null
               and lower(btrim(ejecutivo)) = lower(btrim(coalesce(ej, '')))))
  );
$$;
grant execute on function public.puede_editar_visita(text) to authenticated;

create table if not exists agenda_sala_piloto (
  id          uuid primary key default gen_random_uuid(),
  fecha       date not null,
  hora        text not null,                 -- 'HH:MM'
  nombre      text not null,
  rut         text,                          -- con puntos y guion, como se muestra
  telefono    text,
  correo      text,
  tipologia   text,
  ejecutiva   text,
  comentarios text,
  estado      text not null default 'Agendada',  -- Agendada | Confirmada | Asistió | No llegó | Reprogramada
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
create index if not exists agenda_sala_piloto_fecha_idx on agenda_sala_piloto (fecha, hora);

alter table agenda_sala_piloto enable row level security;

drop policy if exists "agenda_select" on agenda_sala_piloto;
drop policy if exists "agenda_insert" on agenda_sala_piloto;
drop policy if exists "agenda_update" on agenda_sala_piloto;
drop policy if exists "agenda_delete" on agenda_sala_piloto;
create policy "agenda_select" on agenda_sala_piloto for select to authenticated using (puede_ver_agenda());
create policy "agenda_insert" on agenda_sala_piloto for insert to authenticated with check (puede_editar_visita(ejecutiva));
create policy "agenda_update" on agenda_sala_piloto for update to authenticated using (puede_editar_visita(ejecutiva)) with check (puede_editar_visita(ejecutiva));
create policy "agenda_delete" on agenda_sala_piloto for delete to authenticated using (puede_editar_visita(ejecutiva));

-- ---------- Horarios habilitados (configuración única) ----------
-- config = { capacidad, semana: { "1": ["10:00","10:30",...], ... "0": [] }, excepciones: { "2026-12-08": [] } }
-- Solo administrador y jefes la modifican; quien vea la agenda la lee.
create or replace function public.puede_configurar_agenda() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles_ejecutivas where user_id = auth.uid() and rol in ('admin','jefe'));
$$;
grant execute on function public.puede_configurar_agenda() to authenticated;

create table if not exists agenda_sala_config (
  id          integer primary key default 1 check (id = 1),
  config      jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
insert into agenda_sala_config (id, config) values (1, '{}'::jsonb) on conflict (id) do nothing;
alter table agenda_sala_config enable row level security;
drop policy if exists "agenda_cfg_select" on agenda_sala_config;
drop policy if exists "agenda_cfg_insert" on agenda_sala_config;
drop policy if exists "agenda_cfg_update" on agenda_sala_config;
create policy "agenda_cfg_select" on agenda_sala_config for select to authenticated using (puede_ver_agenda());
create policy "agenda_cfg_insert" on agenda_sala_config for insert to authenticated with check (puede_configurar_agenda());
create policy "agenda_cfg_update" on agenda_sala_config for update to authenticated using (puede_configurar_agenda()) with check (puede_configurar_agenda());
