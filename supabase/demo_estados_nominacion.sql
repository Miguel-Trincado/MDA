-- ============================================================================
-- DEMO · Estados inventados para los clientes de Nominación y sus casos de Escrituración
-- ----------------------------------------------------------------------------
-- Sirve para MOSTRAR cómo funciona el sistema antes de entrar en marcha.
-- Qué hace:
--   1) Guarda un RESPALDO de nominacion_clientes y escrituracion_casos (solo la primera vez).
--   2) Crea la ficha de Nominación de los clientes promesados (si no existe) y reparte a TODOS los clientes de Nominación en 12 situaciones distintas (docs, crédito,
--      SERVIU, renuncia...).
--   3) A una cuarta parte de ellos (los "nominados avanzados") les crea/actualiza el caso de
--      Escrituración en 12 puntos distintos del proceso, desde la etapa 1 hasta cerrado,
--      incluyendo atrasos, reparos del CBR y documentos vigentes / por vencer / vencidos.
--   4) Carga títulos de dominio y GP del proyecto con vigencia.
-- Para volver a como estaba:  supabase/demo_estados_restaurar.sql
-- Se ejecuta en Supabase > SQL Editor. Es repetible (siempre reparte igual).
-- ============================================================================

-- 1) Respaldo (no se pisa si ya existe) ---------------------------------------
create table if not exists demo_respaldo_nominacion as table nominacion_clientes;
create table if not exists demo_respaldo_casos as table escrituracion_casos;
alter table demo_respaldo_nominacion enable row level security;   -- sin políticas: nadie la ve por la API
alter table demo_respaldo_casos enable row level security;

-- 2) Funciones auxiliares (temporales) ------------------------------------------
-- Datos de Nominación según la situación (slot 0..19) --------------------------
create or replace function pg_temp.demo_nom(p_slot int, p_rn int, p_hoy date) returns jsonb
language plpgsql as $$
declare
  v text[] := array['OK','OK','OK','OK','OK','N/A','N/A','N/A','OK'];   -- 9 documentos de la postulación
  emi date := p_hoy - (5 + (p_rn % 40));
  o jsonb;
  serv text := null; cred text := 'APROBADO'; carpeta text := 'COMPLETA'; carton text := 'SI';
  est text := 'VIGENTE'; obs text := null; con_c boolean := true;
begin
  if p_rn % 3 = 0 then v[6] := 'OK'; end if;                              -- cédula del cónyuge en algunos
  if p_slot in (0,1,2,3,4) then
    serv := to_char(p_hoy - (10 + (p_rn % 50)), 'DD/MM/YYYY');             -- ingresado a SERVIU (nominado)
  elsif p_slot in (5,6,7,19) then
    if p_slot in (7,19) then carton := 'NO'; end if;                       -- lista para nominar
  elsif p_slot = 8 then v[4] := 'PENDIENTE'; carpeta := 'INCOMPLETA';
  elsif p_slot = 9 then v[1] := 'PENDIENTE'; v[5] := 'PENDIENTE'; carpeta := 'INCOMPLETA'; cred := null; con_c := false;
  elsif p_slot = 10 then v[3] := 'PENDIENTE'; v[4] := 'PENDIENTE'; v[9] := 'PENDIENTE'; carpeta := 'INCOMPLETA'; cred := null; con_c := false; carton := 'NO';
  elsif p_slot = 11 then v := array['','','','','','','','','']; carpeta := 'SIN CARPETA'; carton := 'NO'; cred := null; con_c := false;
  elsif p_slot = 12 then v[5] := 'VENCIDO'; v[9] := 'VENCIDO'; carpeta := 'INCOMPLETA'; obs := 'Cédula vencida: pedir renovación al cliente';
  elsif p_slot = 13 then v[3] := 'Firma ilegible, reenviar'; v[8] := 'Falta timbre'; carpeta := 'CON OBSERVACIONES'; obs := 'Corregir firmas antes de ingresar';
  elsif p_slot = 14 then cred := null; con_c := false; obs := 'Esperando aprobación del banco';
  elsif p_slot = 15 then emi := p_hoy - 130; obs := 'Aprobación de crédito vencida, solicitar actualización al banco';
  elsif p_slot = 16 then v[7] := 'PENDIENTE'; v[8] := 'PENDIENTE'; carpeta := 'INCOMPLETA'; obs := 'Cliente extranjero: falta permanencia definitiva';
  elsif p_slot = 17 then est := 'RENUNCIA'; obs := 'Cliente renunció al subsidio'; cred := null; con_c := false;
  elsif p_slot = 18 then v[4] := 'PENDIENTE'; carpeta := 'INCOMPLETA'; serv := to_char(p_hoy - 6, 'DD/MM/YYYY'); obs := 'Ingresado a SERVIU con un documento por regularizar';
  end if;
  o := jsonb_build_object(
    'docs', jsonb_object(array['0','1','2','3','4','5','6','7','8'], v),
    'archivos', case when con_c then jsonb_build_object('c', jsonb_build_object('path', 'demo/aprobacion-credito.pdf', 'name', 'aprobacion-credito.pdf', 'emision', emi::text)) else '{}'::jsonb end,
    'estado', est, 'carpeta', carpeta, 'carton', carton, 'credito', cred, 'serv', serv, 'observacion', obs);
  return o;
end $$;

-- Pasos del caso: todos los activos anteriores a p_actual terminados; p_actual en curso hace p_lag días.
create or replace function pg_temp.demo_pasos(p_actual int, p_rep boolean, p_lag int, p_hoy date) returns jsonb
language plpgsql as $$
declare ids int[]; r jsonb := '{}'; i int; n int; d date;
begin
  select coalesce(array_agg(x order by x), '{}') into ids from generate_series(0, 43) x where x < p_actual and (x not in (40,41) or p_rep);
  n := coalesce(array_length(ids, 1), 0);
  for i in 1..n loop
    d := p_hoy - p_lag - (n - i + 1) * 2;
    r := r || jsonb_build_object(ids[i]::text, jsonb_build_object('ini', d::text, 'fin', (d + 1)::text));
  end loop;
  if p_actual <= 43 then r := r || jsonb_build_object(p_actual::text, jsonb_build_object('ini', (p_hoy - p_lag)::text)); end if;
  return r;
end $$;

-- Caso completo según el escenario k (0..11) -------------------------------------
create or replace function pg_temp.demo_caso(p_k int, p_hoy date) returns jsonb
language plpgsql as $$
declare
  esc int := p_k % 12;
  cur int; lag int; rep boolean := false; n int; inicio date; docs jsonb := '{}'::jsonb; mod text;
  -- paso actual y días que lleva en curso por escenario
  curs int[] := array[1, 0, 7, 10, 13, 16, 20, 23, 27, 40, 42, 44];
  lags int[] := array[0, 12, 3, 12, 2, 4, 3, 10, 3, 12, 6, 0];
  ep_aprob date; ep_tas date; ep_con date;
begin
  cur := curs[esc + 1]; lag := lags[esc + 1]; rep := (esc = 9);
  n := (select count(*) from generate_series(0, 43) x where x < cur and (x not in (40,41) or rep));
  inicio := p_hoy - lag - n * 2;
  ep_aprob := case when esc in (8,10) then p_hoy - 86 else p_hoy - 30 end;        -- 90 días: por vencer
  ep_tas := p_hoy - 20;
  ep_con := case when esc in (5,7) then p_hoy - 40 when esc = 8 then p_hoy - 27 when esc >= 10 then p_hoy - 45 else p_hoy - 10 end;
  if cur > 11 then docs := docs || jsonb_build_object('4', jsonb_build_object('emision', ep_aprob::text, 'path', 'demo/aprobacion-bancaria.pdf', 'name', 'aprobacion-bancaria.pdf')); end if;
  if cur > 15 then docs := docs || jsonb_build_object('3', jsonb_build_object('emision', ep_tas::text, 'path', 'demo/informe-tasacion.pdf', 'name', 'informe-tasacion.pdf')); end if;
  if cur > 17 or esc in (5,7) then docs := docs || jsonb_build_object('2', jsonb_build_object('emision', ep_con::text, 'path', 'demo/contribuciones.pdf', 'name', 'contribuciones.pdf')); end if;
  if cur > 20 then docs := docs || jsonb_build_object('5', jsonb_build_object('emision', (p_hoy - 8)::text, 'path', 'demo/borrador-escritura.pdf', 'name', 'borrador-escritura.pdf')); end if;
  mod := case when p_k % 9 = 4 then 'hipotecario' when p_k % 13 = 7 then 'contado' else 'subsidio' end;
  return jsonb_build_object('inicio', inicio::text, 'rep', rep, 'modalidad', mod, 'demo', true, 'pasos', pg_temp.demo_pasos(cur, rep, lag, p_hoy), 'docs', docs);
end $$;

-- 3a) Crea la ficha de Nominación de cada cliente promesado de Sendero que aún no la tenga
--     (en la planilla aparecen desde el Aval, pero no están guardados hasta que se editan).
insert into nominacion_clientes (rut, proyecto, n, nombre, modelo, estado, programa, docs, archivos)
select x.rut, x.proyecto, (coalesce((select max(n) from nominacion_clientes), 0) + row_number() over (order by x.opp))::int,
       x.cliente, x.tipologia, 'VIGENTE', 'DS19', '{}'::jsonb, '{}'::jsonb
from (
  select distinct on (upper(regexp_replace(a.rut, '[^0-9kK]', '', 'g')))
         left(upper(regexp_replace(a.rut, '[^0-9kK]', '', 'g')), -1) || '-' || right(upper(regexp_replace(a.rut, '[^0-9kK]', '', 'g')), 1) as rut,
         a.proyecto, a.cliente, a.tipologia, a.opp
  from aval_completo a
  where length(regexp_replace(coalesce(a.rut, ''), '[^0-9kK]', '', 'g')) >= 7
    and upper(coalesce(a.proyecto, '')) like '%SENDERO%'
    and (lower(coalesce(a.estado, '')) like '%promes%' or lower(coalesce(a.estado, '')) like '%escritur%')
  order by upper(regexp_replace(a.rut, '[^0-9kK]', '', 'g')), a.opp
) x
on conflict (rut) do nothing;

-- 3b) Nominación: reparte a todos los clientes ----------------------------------
with base as (
  select rut, row_number() over (order by n nulls last, rut) as rn from nominacion_clientes
), calc as (
  select b.rut, pg_temp.demo_nom(((b.rn - 1) % 20)::int, b.rn::int, current_date) as j from base b
)
update nominacion_clientes c set
  docs = (calc.j -> 'docs'),
  archivos = (calc.j -> 'archivos'),
  estado = case when (calc.j ->> 'estado') = 'RENUNCIA' then 'RENUNCIA' when upper(coalesce(c.estado,'')) like '%RENUNCIA%' then 'VIGENTE' else coalesce(c.estado, 'VIGENTE') end,
  carpeta = calc.j ->> 'carpeta',
  carton = calc.j ->> 'carton',
  credito = calc.j ->> 'credito',
  serv = calc.j ->> 'serv',
  observacion = calc.j ->> 'observacion',
  updated_at = now()
from calc where calc.rut = c.rut;

-- 4) Escrituración: casos en 12 puntos del proceso ------------------------------
do $$
declare
  r record; v_clave text; v_banco text; k int := 0; hoy date := current_date;
  bancos text[] := array['Banco Estado','BCI','Banco de Chile','Scotiabank','Itaú','Santander'];
begin
  for r in
    select c.rut, c.nombre, c.proyecto, row_number() over (order by c.n nulls last, c.rut) as rn
    from nominacion_clientes c
  loop
    if ((r.rn - 1) % 20) not in (0,1,2,3,4) then continue; end if;
    -- caso existente de ese RUT, o uno nuevo desde el Aval
    select e.clave into v_clave from escrituracion_casos e
      where upper(regexp_replace(e.rut, '[^0-9kK]', '', 'g')) = upper(regexp_replace(r.rut, '[^0-9kK]', '', 'g'))
      order by e.clave limit 1;
    if v_clave is null then
      insert into escrituracion_casos (clave, proyecto, rut, cliente, unidad, ejecutivo, banco, datos)
      select a.opp, a.proyecto, r.rut, coalesce(a.cliente, r.nombre), a.lote, a.ejecutivo, '', '{}'::jsonb
      from aval_completo a
      where upper(regexp_replace(a.rut, '[^0-9kK]', '', 'g')) = upper(regexp_replace(r.rut, '[^0-9kK]', '', 'g'))
        and upper(coalesce(a.proyecto,'')) like '%SENDERO%'
        and (lower(coalesce(a.estado,'')) like '%promes%' or lower(coalesce(a.estado,'')) like '%escritur%')
      order by a.opp limit 1
      returning clave into v_clave;
    end if;
    if v_clave is null then continue; end if;   -- el cliente no tiene unidad en el Aval: queda solo en Nominación
    v_banco := bancos[(k % array_length(bancos, 1)) + 1];
    update escrituracion_casos set banco = v_banco, datos = pg_temp.demo_caso(k, hoy), updated_at = now() where clave = v_clave;
    k := k + 1;
  end loop;
  raise notice 'Casos de escrituración de demostración: %', k;
end $$;

-- 5) Documentos del proyecto (títulos de dominio y GP) con vigencia ------------
insert into escrituracion_casos (clave, proyecto, rut, cliente, unidad, ejecutivo, banco, datos)
values ('__PROYECTO__', 'SENDERO DEL MONTE', null, null, null, null, '', '{}'::jsonb)
on conflict (clave) do nothing;
update escrituracion_casos set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('docs',
  coalesce(datos -> 'docs', '{}'::jsonb) || jsonb_build_object(
    '0', jsonb_build_object('emision', (current_date - 12)::text, 'path', 'demo/titulo-dominio.pdf', 'name', 'titulo-dominio.pdf'),
    '1', jsonb_build_object('emision', (current_date - 24)::text, 'path', 'demo/gp.pdf', 'name', 'gp.pdf'),
    '2', jsonb_build_object('emision', (current_date - 9)::text, 'path', 'demo/contribuciones.pdf', 'name', 'contribuciones.pdf')))
where clave = '__PROYECTO__';

-- Resumen
select 'nominación' as modulo, count(*) as clientes,
  count(*) filter (where serv is not null) as nominados,
  count(*) filter (where upper(estado) like '%RENUNCIA%') as renuncias from nominacion_clientes
union all
select 'escrituración (casos con demo)', count(*), 0, 0 from escrituracion_casos where datos ->> 'demo' = 'true';
