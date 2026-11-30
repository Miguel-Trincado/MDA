-- ============================================================================
-- Deshace demo_estados_nominacion.sql: devuelve Nominación y Escrituración a como estaban
-- antes de la demostración, usando el respaldo que guardó ese script, y luego borra el respaldo.
-- Ejecutar en Supabase > SQL Editor.
-- ============================================================================
do $$ begin
  if to_regclass('public.demo_respaldo_nominacion') is null or to_regclass('public.demo_respaldo_casos') is null then
    raise exception 'No existe el respaldo de la demostración (¿ya se restauró?). No se cambió nada.';
  end if;
end $$;

-- Nominación: vuelve cada cliente a su estado original
update nominacion_clientes c set
  proyecto = b.proyecto, n = b.n, nombre = b.nombre, modelo = b.modelo, estado = b.estado, programa = b.programa,
  marca = b.marca, estado_civil = b.estado_civil, telefono = b.telefono, email = b.email, docs = b.docs,
  archivos = b.archivos, carpeta = b.carpeta, subcategoria = b.subcategoria, obs2 = b.obs2, carton = b.carton,
  credito = b.credito, serv = b.serv, observacion = b.observacion, updated_at = b.updated_at
from demo_respaldo_nominacion b where b.rut = c.rut;

-- Nominación: borra las fichas que creó la demostración (las que no estaban en el respaldo)
delete from nominacion_clientes c where not exists (select 1 from demo_respaldo_nominacion b where b.rut = c.rut);

-- Escrituración: borra los casos que creó la demostración y devuelve los demás a su versión original
delete from escrituracion_casos e
 where (e.datos ->> 'demo' = 'true' or e.clave = '__PROYECTO__')
   and not exists (select 1 from demo_respaldo_casos b where b.clave = e.clave);

update escrituracion_casos e set
  proyecto = b.proyecto, rut = b.rut, cliente = b.cliente, unidad = b.unidad, ejecutivo = b.ejecutivo,
  banco = b.banco, datos = b.datos, updated_at = b.updated_at
from demo_respaldo_casos b
where b.clave = e.clave and (e.datos ->> 'demo' = 'true' or e.clave = '__PROYECTO__');

drop table demo_respaldo_nominacion;
drop table demo_respaldo_casos;

select (select count(*) from nominacion_clientes) as clientes_nominacion,
       (select count(*) from escrituracion_casos) as casos_escrituracion,
       (select count(*) from escrituracion_casos where datos ->> 'demo' = 'true') as casos_demo_restantes;
