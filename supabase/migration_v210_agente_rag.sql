-- =====================================================================
-- Migración v210: búsqueda inteligente (RAG) sobre el conocimiento del agente.
-- Cada ficha activa se parte en fragmentos indexados (texto completo en
-- español, sin tildes). En cada consulta el agente recibe el índice de fichas
-- y SOLO los fragmentos más relevantes a la pregunta; si el conocimiento total
-- es pequeño (<= umbral) recibe todo, como antes. Los fragmentos se regeneran
-- solos al crear/editar/borrar una ficha.
-- Requiere v205, v207 y v209. Es seguro correr varias veces.
-- =====================================================================
create extension if not exists unaccent;

create table if not exists agente_fragmentos (
  id               bigint generated always as identity primary key,
  conocimiento_id  bigint not null references agente_conocimiento(id) on delete cascade,
  orden            integer not null default 0,
  categoria        text,
  titulo           text,
  texto            text not null,
  activo           boolean not null default true,
  tsv              tsvector
);
create index if not exists agente_fragmentos_tsv_idx on agente_fragmentos using gin (tsv);
create index if not exists agente_fragmentos_con_idx on agente_fragmentos (conocimiento_id);
alter table agente_fragmentos enable row level security;
drop policy if exists "agfrag_select" on agente_fragmentos;
create policy "agfrag_select" on agente_fragmentos for select to authenticated using (puede_ver_escrituracion() or puede_ver_nominacion());
revoke all on agente_fragmentos from anon, authenticated;
grant select on agente_fragmentos to authenticated;
grant all on agente_fragmentos to service_role;

-- Normaliza para indexar/buscar (minúsculas y sin tildes).
create or replace function public.agente_norm(t text) returns text
language sql stable set search_path = public, extensions, pg_temp as $$
  select lower(unaccent(coalesce(t, '')));
$$;

-- Parte una ficha en fragmentos de ~1200 caracteres respetando párrafos.
create or replace function public.agente_reindexar(p_id bigint) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  k agente_conocimiento%rowtype;
  par text; piece text; buf text := ''; n integer := 0; i integer;
begin
  delete from agente_fragmentos where conocimiento_id = p_id;
  select * into k from agente_conocimiento where id = p_id;
  if not found then return; end if;
  for par in select regexp_split_to_table(coalesce(k.contenido, ''), E'\\n[ \\t]*\\n') loop
    par := btrim(par, E' \\t\\r\\n');
    if par = '' then continue; end if;
    i := 1;
    while i <= length(par) loop
      piece := substr(par, i, 1200);
      i := i + 1200;
      if length(buf) > 0 and length(buf) + length(piece) + 2 > 1200 then
        insert into agente_fragmentos (conocimiento_id, orden, categoria, titulo, texto, activo, tsv)
        values (p_id, n, k.categoria, k.titulo, buf, k.activo,
                setweight(to_tsvector('spanish', agente_norm(k.titulo || ' ' || coalesce(k.categoria, ''))), 'A') ||
                setweight(to_tsvector('spanish', agente_norm(buf)), 'B'));
        n := n + 1; buf := '';
      end if;
      buf := case when buf = '' then piece else buf || E'\\n\\n' || piece end;
    end loop;
  end loop;
  if buf <> '' or n = 0 then
    insert into agente_fragmentos (conocimiento_id, orden, categoria, titulo, texto, activo, tsv)
    values (p_id, n, k.categoria, k.titulo, buf, k.activo,
            setweight(to_tsvector('spanish', agente_norm(k.titulo || ' ' || coalesce(k.categoria, ''))), 'A') ||
            setweight(to_tsvector('spanish', agente_norm(buf)), 'B'));
  end if;
end $$;

create or replace function public.agente_trg_reindexar() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform agente_reindexar(new.id);
  return new;
end $$;
drop trigger if exists agente_conocimiento_reindexar on agente_conocimiento;
create trigger agente_conocimiento_reindexar after insert or update on agente_conocimiento
  for each row execute function agente_trg_reindexar();

-- Contexto de conocimiento para una consulta.
create or replace function public.agente_conocimiento_contexto(p_query text, p_n integer default 12, p_umbral integer default 12000)
returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  total integer; salida text; indice text; q tsquery; toks text[]; frag text;
begin
  if not (puede_ver_escrituracion() or puede_ver_nominacion()) then return ''; end if;
  select coalesce(sum(length(contenido) + length(titulo)), 0) into total from agente_conocimiento where activo;
  if total = 0 then return ''; end if;
  if total <= p_umbral then
    select string_agg(format('### [%s] %s%s%s', categoria, titulo, E'\n', contenido), E'\n\n' order by orden, id) into salida
      from agente_conocimiento where activo;
    return coalesce(salida, '');
  end if;
  select string_agg(format('- [%s] %s', categoria, titulo), E'\n' order by categoria, titulo) into indice from agente_conocimiento where activo;
  select array_agg(distinct t) into toks
    from unnest(regexp_split_to_array(agente_norm(p_query), '[^a-z0-9]+')) as t where length(t) > 2;
  if toks is not null and array_length(toks, 1) > 0 then
    q := to_tsquery('spanish', array_to_string(toks, ' | '));
    select string_agg(format('### [%s] %s (fragmento %s)%s%s', categoria, titulo, orden + 1, E'\n', texto), E'\n\n' order by rnk desc) into frag
      from (select categoria, titulo, orden, texto, ts_rank_cd(tsv, q, 1) as rnk
              from agente_fragmentos where activo and tsv @@ q
              order by ts_rank_cd(tsv, q, 1) desc limit greatest(1, least(p_n, 30))) s;
  end if;
  salida := 'ÍNDICE DE FICHAS DISPONIBLES (el conocimiento es extenso: abajo solo van los fragmentos más relevantes a la consulta; si falta algo, pide al usuario que sea más específico o que revise la ficha en "Enseñar al agente"):' || E'\n' || coalesce(indice, '') ||
            E'\n\nFRAGMENTOS RELEVANTES:\n' || coalesce(frag, '(ningún fragmento coincide con la consulta)');
  return left(salida, 40000);
end $$;
grant execute on function public.agente_conocimiento_contexto(text, integer, integer) to authenticated;
grant execute on function public.agente_norm(text) to authenticated;

-- Indexa las fichas que ya existen.
do $$ declare r record; begin
  for r in select id from agente_conocimiento loop perform agente_reindexar(r.id); end loop;
end $$;
