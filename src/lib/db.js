import { supabase } from "../supabaseClient";
import { parseMaestro, parseAvalCompleto } from "./parseMaestro";
import { parseTiposUnidad } from "./parseListaPrecios";
import { todayISO, nowISO } from "./helpers";

/* ---------------------------------------------------------------------
 * Conversión genérica snake_case (Postgres) <-> camelCase (JS/React)
 * ------------------------------------------------------------------- */
const toCamel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const toSnake = (s) => s.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase());

function rowToObj(row) {
  if (!row) return row;
  const out = {};
  for (const k of Object.keys(row)) out[toCamel(k)] = row[k];
  return out;
}
function objToRow(obj, omit = []) {
  const out = {};
  for (const k of Object.keys(obj)) {
    if (omit.includes(k)) continue;
    out[toSnake(k)] = obj[k];
  }
  return out;
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Supabase devuelve como máximo 1000 filas por consulta: se pide por tramos
// (el resto en paralelo, ya que el Aval completo tiene decenas de miles de filas).
async function fetchPaginado(table, orderCol, columns = "*") {
  // orderCol puede ser una columna o una lista (clave compuesta): el orden debe
  // ser único por fila, si no las páginas pueden repetir o saltarse filas.
  const orden = Array.isArray(orderCol) ? orderCol : [orderCol];
  const ordenar = (q) => orden.reduce((acc, c) => acc.order(c), q);
  // La cuenta total y la primera página se piden a la vez.
  const [conteo, primera] = await Promise.all([
    supabase.from(table).select(orden[0], { count: "exact", head: true }),
    ordenar(supabase.from(table).select(columns)).range(0, 999),
  ]);
  if (primera.error) return { data: [], error: primera.error };
  const total = conteo.count || (primera.data || []).length;
  const out = [...(primera.data || [])];
  const paginas = [];
  for (let from = 1000; from < total; from += 1000) paginas.push(from);
  const resto = await Promise.all(
    paginas.map((from) => ordenar(supabase.from(table).select(columns)).range(from, from + 999))
  );
  for (const r of resto) {
    if (r.error) return { data: out, error: r.error };
    out.push(...(r.data || []));
  }
  return { data: out, error: null };
}

// Lee código → Tipo Unidad/Tipología; si la columna tipologia aún no existe
// (falta la migración v159), lee solo el Tipo Unidad.
async function fetchTiposUnidad() {
  const r = await fetchPaginado("lista_tipo_unidad", "codigo", "codigo,tipo_unidad,tipologia");
  if (!r.error) return r;
  return fetchPaginado("lista_tipo_unidad", "codigo", "codigo,tipo_unidad");
}

// Guarda código → Tipo Unidad del listado (todos los proyectos) para el Dashboard.
// No rompe la carga del listado si la tabla aún no existe.
export async function guardarTiposUnidadRemote(text) {
  const filas = parseTiposUnidad(text);
  if (filas.length === 0) return { filas: 0, tipos: {}, error: "" };
  try {
    await upsertInChunks("lista_tipo_unidad", filas.map((f) => objToRow(f)), "codigo");
    const tipos = {};
    filas.forEach((f) => { tipos[f.codigo] = { tipoUnidad: f.tipoUnidad, tipologia: f.tipologia }; });
    return { filas: filas.length, tipos, error: "" };
  } catch (e) {
    return { filas: 0, tipos: null, error: e.message || String(e) };
  }
}

// ---------- Cuotas y Pagos (migración v167) ----------
export async function fetchCuotasPago() {
  const r = await fetchPaginado("cuotas_pago", ["opp", "tipo_financiamiento", "nro_cuota"]);
  if (r.error) throw r.error;
  return (r.data || []).map(rowToObj);
}

// Guarda la foto de cobranza: sube las cuotas nuevas y borra las que ya no
// vienen, solo de los proyectos que trae el archivo.
export async function guardarCuotasPagoRemote(filas, proyectosEnArchivo) {
  const carga = nowISO();
  const { guardadas } = await guardarCuotasPagoTrozoRemote(filas, carga);
  const { borradas } = await cerrarCargaCuotasPagoRemote(proyectosEnArchivo, carga);
  return { guardadas, borradas };
}

// Versión por trozos (sincronización automática con Vivet): cada trozo sube sus cuotas con la
// misma marca de carga y, al final, se borran las que ya no vienen.
export async function guardarCuotasPagoTrozoRemote(filas, carga) {
  const rows = filas.map((f) => objToRow({ ...f, carga }));
  await upsertInChunks("cuotas_pago", rows, "opp,tipo_financiamiento,nro_cuota");
  return { guardadas: rows.length };
}

export async function cerrarCargaCuotasPagoRemote(proyectosEnArchivo, carga) {
  let borradas = 0;
  for (const proyecto of proyectosEnArchivo || []) {
    const { data, error } = await supabase
      .from("cuotas_pago")
      .delete()
      .eq("proyecto", proyecto)
      .neq("carga", carga)
      .select("opp");
    if (error) throw error;
    borradas += (data || []).length;
  }
  // Proyectos que no se manejan aquí (SALF, Sendero): se borran siempre.
  for (const patron of ["%salf%", "%sendero%"]) {
    const { data, error } = await supabase.from("cuotas_pago").delete().ilike("proyecto", patron).select("opp");
    if (error) throw error;
    borradas += (data || []).length;
  }
  return { borradas };
}

// Cuotas marcadas como "Bono pie" (no se suman a lo adeudado) — migración v173.
export async function fetchBonosPie() {
  const { data, error } = await supabase.from("cuotas_bono_pie").select("opp,tipo_financiamiento,nro_cuota");
  if (error) throw error;
  return (data || []).map((r) => `${r.opp}|${r.tipo_financiamiento}|${r.nro_cuota}`);
}

export async function marcarBonoPieRemote({ opp, tipoFinanciamiento, nroCuota }, marcado, usuario) {
  const q = supabase.from("cuotas_bono_pie");
  const { error } = marcado
    ? await q.upsert({ opp, tipo_financiamiento: tipoFinanciamiento, nro_cuota: nroCuota, marcado_por: usuario || "", updated_at: new Date().toISOString() }, { onConflict: "opp,tipo_financiamiento,nro_cuota" })
    : await q.delete().eq("opp", opp).eq("tipo_financiamiento", tipoFinanciamiento).eq("nro_cuota", nroCuota);
  if (error) throw error;
}

export async function guardarAvalCompletoRemote(rows) {
  try {
    await upsertInChunks("aval_completo", rows.map((r) => objToRow(r)), "opp");
  } catch (e) {
    // Sin la migración v175 (columna del cupón): se guarda igual, sin el cupón.
    if (!/cupon_contra_escritura/i.test(e.message || "")) throw e;
    await upsertInChunks("aval_completo", rows.map((r) => { const o = objToRow(r); delete o.cupon_contra_escritura; return o; }), "opp");
  }
}

// Cupón Pago Contra Escritura del Aval, por Opp (para cruzarlo con la cuota de Pago contra escritura).
export async function fetchCuponesPce(opps) {
  const mapa = new Map();
  for (const parte of chunk([...new Set(opps)], 150)) {
    const { data, error } = await supabase.from("aval_completo").select("opp,cupon_contra_escritura").in("opp", parte);
    if (error) throw error;
    for (const r of data || []) if (r.cupon_contra_escritura !== null && r.cupon_contra_escritura !== undefined) mapa.set(String(r.opp), Number(r.cupon_contra_escritura));
  }
  return mapa;
}

async function upsertInChunks(table, rows, onConflict, chunkSize = 400) {
  for (const part of chunk(rows, chunkSize)) {
    if (part.length === 0) continue;
    const { error } = await supabase.from(table).upsert(part, { onConflict });
    if (error) throw error;
  }
}

/* ---------------------------------------------------------------------
 * Carga inicial de todos los datos
 * ------------------------------------------------------------------- */
// Datos pesados que solo usa el Dashboard: se leen aparte para no retrasar
// la pantalla inicial. Con caché local se muestran al instante al refrescar.
export async function fetchDatosAval() {
  const [tiposUnidadRes, avalCompletoRes] = await Promise.all([
    fetchTiposUnidad(),
    fetchPaginado("aval_completo", "opp", "opp,rut,cliente,ejecutivo,proyecto,estado,tipologia,region,lote,fecha,fecha_opp,fecha_promesa,fecha_escritura,fecha_desistimiento"),
  ]);
  if (avalCompletoRes.error) console.warn("No se pudo cargar aval_completo:", avalCompletoRes.error.message);
  if (tiposUnidadRes.error) console.warn("No se pudo cargar lista_tipo_unidad:", tiposUnidadRes.error.message);
  const avalCompleto = (avalCompletoRes.data || []).map(rowToObj);
  const tiposUnidad = {};
  (tiposUnidadRes.data || []).forEach((row) => {
    tiposUnidad[String(row.codigo || "").trim().toUpperCase()] = {
      tipoUnidad: row.tipo_unidad || "",
      ...(row.tipologia !== undefined ? { tipologia: row.tipologia || "" } : {}),
    };
  });
  // Si falló la lectura, se devuelve null para no pisar lo que ya había.
  return {
    avalCompleto: avalCompletoRes.error ? null : avalCompleto,
    tiposUnidad: tiposUnidadRes.error ? null : tiposUnidad,
  };
}

export async function fetchDatosBase() {
  const [gestionRes, controlRes, cambiosRes, historialRes, cotizacionesRes, listaPreciosRes, metasRes, cambiosEstadoOppRes, cargasRes] = await Promise.all([
    supabase.from("gestion").select("*"),
    supabase.from("control_interno").select("*"),
    supabase.from("cambios_ejecutivo").select("*").order("fecha_deteccion", { ascending: false }),
    supabase.from("historial").select("*").order("fecha", { ascending: false }).limit(1500),
    supabase.from("cotizaciones").select("*"),
    supabase.from("lista_precios").select("*").order("unidad"),
    supabase.from("metas_mensuales").select("*"),
    supabase.from("cambios_estado_opp").select("*").order("fecha_deteccion", { ascending: false }),
    supabase.from("cargas_archivos").select("*").order("created_at", { ascending: false }).limit(60),
  ]);

  for (const res of [gestionRes, controlRes, cambiosRes, historialRes, cotizacionesRes]) {
    if (res.error) throw res.error;
  }
  // lista_precios, metas_mensuales y cambios_estado_opp son opcionales: si
  // esas tablas todavía no existen (migración no corrida), no rompen la
  // carga del resto del sistema.
  if (listaPreciosRes.error) console.warn("No se pudo cargar lista_precios:", listaPreciosRes.error.message);
  if (metasRes.error) console.warn("No se pudo cargar metas_mensuales:", metasRes.error.message);
  if (cambiosEstadoOppRes.error) console.warn("No se pudo cargar cambios_estado_opp:", cambiosEstadoOppRes.error.message);

  const gestion = {};
  (gestionRes.data || []).forEach((row) => {
    gestion[row.rut] = rowToObj(row);
  });

  const control = {};
  (controlRes.data || []).forEach((row) => {
    control[row.rut] = rowToObj(row);
  });

  const cotizaciones = {};
  (cotizacionesRes.data || []).forEach((row) => {
    cotizaciones[row.opp] = rowToObj(row);
  });

  const listaPrecios = {};
  (listaPreciosRes.data || []).forEach((row) => {
    listaPrecios[row.id] = rowToObj(row);
  });

  const metas = {};
  (metasRes.data || []).forEach((row) => {
    metas[row.mes] = row.valor;
  });

  const cambiosEstadoOpp = (cambiosEstadoOppRes.data || []).map(rowToObj);

  const cambios = (cambiosRes.data || []).map(rowToObj);
  const historial = (historialRes.data || []).map(rowToObj);

  // Última carga por tipo (opcional: si la tabla aún no existe, queda vacío).
  const cargas = {};
  (cargasRes.data || []).forEach((row) => {
    if (!cargas[row.tipo]) cargas[row.tipo] = rowToObj(row);
  });

  return { gestion, control, cambios, historial, cotizaciones, metas, listaPrecios, cambiosEstadoOpp, cargas };
}

// Carga completa (base + Aval), por si se necesita todo junto.
export async function fetchAllData() {
  const [base, aval] = await Promise.all([fetchDatosBase(), fetchDatosAval()]);
  return { ...base, avalCompleto: aval.avalCompleto || [], tiposUnidad: aval.tiposUnidad || {} };
}

/* ---------------------------------------------------------------------
 * Guardar una gestión (ejecutivo edita la ficha de un cliente)
 * ------------------------------------------------------------------- */
export async function saveGestionRemote(prevGestion, rut, updates) {
  const today = todayISO();
  const merged = { ...prevGestion, ...updates, rut };
  merged.ultimaRevisionFecha = today;
  merged.ultimaActualizacionEjecutivo = nowISO();
  if (!merged.fechaPrimeraGestionEfectiva) merged.fechaPrimeraGestionEfectiva = today;
  merged.fechaUltimaAccionEfectiva = today;
  merged.flagSistema = "";
  merged.cambioEstadoDetalle = "";
  // fecha_proxima_accion es una columna "date" real: un string vacío no
  // es una fecha válida para Postgres, así que se normaliza a null aquí
  // también, sin importar por qué camino haya llegado el guardado.
  if (!merged.fechaProximaAccion) merged.fechaProximaAccion = null;

  const row = objToRow(merged, ["createdAt", "updatedAt", "_alerta"]);
  const { error } = await supabase.from("gestion").update(row).eq("rut", rut);
  if (error) throw error;

  const historialEntry = {
    fecha: nowISO(),
    ejecutivo: merged.ejecutivo,
    cliente: merged.cliente,
    rut,
    estado: merged.estado,
    nivelInteres: merged.nivelInteres,
    etapaComercial: merged.etapaComercial,
    accionRealizada: merged.accionRealizada,
    respuesta: merged.respuesta,
    observaciones: merged.observaciones,
  };
  const { data: histRow, error: histErr } = await supabase
    .from("historial")
    .insert(objToRow(historialEntry))
    .select()
    .single();
  if (histErr) throw histErr;

  return { gestion: merged, historialEntry: rowToObj(histRow) };
}

/* ---------------------------------------------------------------------
 * Marcar como revisado hoy, sin cambios de gestión
 * ------------------------------------------------------------------- */
export async function markRevisadoRemote(prevGestion, rut) {
  const updates = { ultimaRevisionFecha: todayISO(), flagSistema: "", cambioEstadoDetalle: "" };
  const { error } = await supabase
    .from("gestion")
    .update(objToRow(updates))
    .eq("rut", rut);
  if (error) throw error;

  const merged = { ...prevGestion, ...updates };
  const historialEntry = {
    fecha: nowISO(),
    ejecutivo: merged.ejecutivo,
    cliente: merged.cliente,
    rut,
    nota: "Revisado sin gestión",
  };
  const { data: histRow, error: histErr } = await supabase
    .from("historial")
    .insert(objToRow(historialEntry))
    .select()
    .single();
  if (histErr) throw histErr;

  return { gestion: merged, historialEntry: rowToObj(histRow) };
}

/* ---------------------------------------------------------------------
 * Detecta, por RUT, si alguna de sus Opp ya existentes cambió de Estado
 * en el Aval (ej. de "Cotización" a "Pre-Reservada", "Reservada",
 * "Promesada", etc.). La Opp es la identidad única: si ya existía, se
 * compara su Estado anterior contra el nuevo; si no existía, es una Opp
 * nueva y no aplica esta comparación.
 * ------------------------------------------------------------------- */
function detectarCambiosDeEstadoOpp(filasDetalle, currentCotizaciones) {
  const porRut = {};
  filasDetalle.forEach((r) => {
    const prev = currentCotizaciones[r.opp];
    if (prev && r.estado && prev.estado && prev.estado !== r.estado) {
      if (!porRut[r.rut]) porRut[r.rut] = [];
      porRut[r.rut].push({ opp: r.opp, estadoAnterior: prev.estado, estadoNuevo: r.estado });
    }
  });
  return porRut;
}

/* ---------------------------------------------------------------------
 * Subida del Maestro Aval: parsear + comparar contra el estado actual
 * + escribir en Supabase (upserts por lote)
 * ------------------------------------------------------------------- */
function diffMaestro(byRut, gestionDict, controlDict, estadoCambiosPorRut) {
  const gestionOut = { ...gestionDict };
  const controlOut = { ...controlDict };
  const cambiosNuevos = [];
  const summary = { nuevos: 0, nuevasCotizaciones: 0, cambiosEjecutivo: 0, cambiosEstado: 0, actualizados: 0 };
  const now = nowISO();

  Object.values(byRut).forEach((rec) => {
    const prevControl = controlDict[rec.rut];
    const prevGestion = gestionDict[rec.rut];

    if (!prevControl || !prevGestion) {
      gestionOut[rec.rut] = {
        rut: rec.rut, cliente: rec.cliente, telefono: rec.telefono, renta: rec.renta,
        fechaUltimaCotizacion: rec.fechaUltimaCotizacion, nCotizaciones: rec.nCotizaciones,
        estado: "Activo", nivelInteres: "", etapaComercial: "Cotizado", estadoEvaluacionBancaria: "No iniciada",
        accionRealizada: "", respuesta: "", objecionActual: "", motivoPerdida: "",
        proximaAccion: "", fechaProximaAccion: null, observaciones: "",
        ejecutivo: rec.ejecutivo, flagSistema: "NUEVO", flagCambioEjecutivo: "", cambioEstadoDetalle: "",
        ultimaRevisionFecha: null, ultimaActualizacionEjecutivo: null,
        fechaPrimeraGestionEfectiva: null, fechaUltimaAccionEfectiva: null,
        proyecto: rec.proyecto || "PILPILEN",
      };
      controlOut[rec.rut] = {
        rut: rec.rut, cotizaciones: rec.nCotizaciones, ejecutivo: rec.ejecutivo,
        fechaReserva: rec.fechaReserva, fechaPromesa: rec.fechaPromesa,
      };
      summary.nuevos++;
      return;
    }

    const g = { ...prevGestion };
    if (rec.cliente) g.cliente = rec.cliente;
    if (rec.telefono) g.telefono = rec.telefono;
    if (rec.renta) g.renta = rec.renta;
    if (rec.fechaUltimaCotizacion) g.fechaUltimaCotizacion = rec.fechaUltimaCotizacion;
    g.nCotizaciones = rec.nCotizaciones;

    const ejecutivoCambio = prevControl.ejecutivo && rec.ejecutivo && prevControl.ejecutivo !== rec.ejecutivo;
    const cotizacionesSubieron = rec.nCotizaciones > (prevControl.cotizaciones || 0);
    const cambiosEstadoDeEsteRut = estadoCambiosPorRut[rec.rut];

    if (ejecutivoCambio) {
      g.flagCambioEjecutivo = "CAMBIO";
      cambiosNuevos.push({
        fechaDeteccion: now, rut: rec.rut, cliente: g.cliente,
        ejecutivoAnterior: prevControl.ejecutivo, ejecutivoNuevo: rec.ejecutivo,
        estadoPrevio: g.estado, etapaPrevia: g.etapaComercial,
        resolucion: "PENDIENTE REVISIÓN", fechaResolucion: null, observacion: "",
      });
      summary.cambiosEjecutivo++;
    } else if (cambiosEstadoDeEsteRut && cambiosEstadoDeEsteRut.length > 0) {
      g.flagSistema = "ESTADO";
      g.cambioEstadoDetalle = cambiosEstadoDeEsteRut
        .map((c) => `Opp ${c.opp}: ${c.estadoAnterior} → ${c.estadoNuevo}`)
        .join("; ");
      summary.cambiosEstado++;
    } else if (cotizacionesSubieron) {
      g.flagSistema = "SI";
      summary.nuevasCotizaciones++;
    }

    gestionOut[rec.rut] = g;
    controlOut[rec.rut] = {
      rut: rec.rut, cotizaciones: rec.nCotizaciones, ejecutivo: rec.ejecutivo,
      fechaReserva: rec.fechaReserva, fechaPromesa: rec.fechaPromesa,
    };
    summary.actualizados++;
  });

  return { gestionOut, controlOut, cambiosNuevos, summary };
}

export async function uploadMaestroRemote(text, currentGestion, currentControl, currentCotizaciones) {
  const { byRut, filas, clientes, filasDetalle, filasOtrosProyectos, filasSinOpp, oppsDuplicadosEnCarga } = parseMaestro(text);
  const estadoCambiosPorRut = detectarCambiosDeEstadoOpp(filasDetalle, currentCotizaciones || {});
  const { gestionOut, controlOut, cambiosNuevos, summary } = diffMaestro(byRut, currentGestion, currentControl, estadoCambiosPorRut);

  // Solo se escriben los registros que realmente cambiaron o son nuevos
  const rutsAfectados = Object.keys(byRut);
  const gestionRows = rutsAfectados.map((rut) => objToRow(gestionOut[rut], ["createdAt", "updatedAt"]));
  const controlRows = rutsAfectados.map((rut) => objToRow(controlOut[rut]));

  await upsertInChunks("gestion", gestionRows, "rut");
  await upsertInChunks("control_interno", controlRows, "rut");

  // Regla de negocio: una Opp, una vez creada, es inmutable salvo su Estado
  // (que sí puede avanzar de Cotización a Pre-Reserva, Reserva, Promesada,
  // etc.). Por eso una Opp nueva se inserta completa, pero una Opp que ya
  // existía SOLO recibe una actualización de su columna estado — nunca se
  // reescriben su fecha, tipología, región, RUT u otro dato, aunque el
  // Aval traiga algo distinto para esa fila.
  const cotizacionesNuevas = [];
  const cotizacionesEstadoActualizado = [];
  const cambiosEstadoLog = [];
  filasDetalle.forEach((r) => {
    const prev = (currentCotizaciones || {})[r.opp];
    if (!prev) {
      cotizacionesNuevas.push(r);
      // Si la Opp es nueva para el sistema pero el Aval ya la trae
      // "Promesada" desde su primera aparición (se saltó los estados
      // intermedios, o simplemente nunca se había subido un Aval antes),
      // igual hay que dejar registrado ese evento en cambios_estado_opp —
      // si no, Comisiones y "Promesados del mes" en Jefa nunca la cuentan,
      // porque ambos dependen exclusivamente de esa tabla, no del Estado
      // que quede guardado en la cotización.
      if (r.estado === "Promesada" && r.fechaPromesa) {
        cambiosEstadoLog.push({
          opp: r.opp, rut: r.rut,
          estadoAnterior: "", estadoNuevo: r.estado,
          fechaPromesa: r.fechaPromesa,
        });
      }
      return;
    }
    const estadoCambio = r.estado && prev.estado !== r.estado;
    const fechaPromesaNueva = r.fechaPromesa && r.fechaPromesa !== prev.fechaPromesa;
    // El Lote (la unidad concreta) muchas veces no viene informado en el
    // Aval mientras la Opp está recién "Cotización" — se asigna después,
    // al reservarla o promesarla. Igual que la Fecha Promesa, hay que
    // dejarlo entrar cuando llega o cambia, aunque no haya cambio de
    // Estado, para que Comisiones pueda cruzarlo con el listado de precios.
    const loteNuevo = r.lote && r.lote !== prev.lote;
    // El "Precio Lista" (precio real de venta de esa Opp, según el Aval)
    // sigue exactamente la misma regla que el Lote: no siempre viene
    // informado mientras la Opp está en "Cotización", así que hay que
    // dejarlo entrar cuando aparece o cambia, aunque no haya cambio de
    // Estado — es lo que usa Comisiones para calcular sobre el precio
    // real en vez del precio genérico del listado.
    const precioListaNuevo = r.precioLista != null && r.precioLista !== prev.precioLista;
    // El % de descuento de la unidad principal sigue la misma regla.
    const descuentoUniPrincipalNuevo =
      r.descuentoUniPrincipal != null && r.descuentoUniPrincipal !== prev.descuentoUniPrincipal;
    // El descuento real en UF (suma de cupones/descuentos del Aval, ver
    // parseMaestro.js) sigue la misma regla: puede no venir informado
    // mientras la Opp está recién "Cotización".
    const descuentoUfAvalNuevo =
      r.descuentoUfAval != null && r.descuentoUfAval !== prev.descuentoUfAval;
    if (
      estadoCambio ||
      (r.estado === "Promesada" && (fechaPromesaNueva || loteNuevo || precioListaNuevo || descuentoUniPrincipalNuevo || descuentoUfAvalNuevo)) ||
      loteNuevo || precioListaNuevo || descuentoUniPrincipalNuevo || descuentoUfAvalNuevo
    ) {
      const payload = {
        opp: r.opp,
        estado: r.estado || prev.estado,
        fechaPromesa: r.fechaPromesa || prev.fechaPromesa || "",
        lote: r.lote || prev.lote || "",
        precioLista: r.precioLista != null ? r.precioLista : (prev.precioLista ?? null),
        descuentoUniPrincipal:
          r.descuentoUniPrincipal != null ? r.descuentoUniPrincipal : (prev.descuentoUniPrincipal ?? null),
        descuentoUfAval: r.descuentoUfAval != null ? r.descuentoUfAval : (prev.descuentoUfAval ?? null),
      };
      cotizacionesEstadoActualizado.push(payload);
      if (estadoCambio || (r.estado === "Promesada" && fechaPromesaNueva)) {
        cambiosEstadoLog.push({
          opp: r.opp, rut: r.rut,
          estadoAnterior: prev.estado, estadoNuevo: r.estado || prev.estado,
          fechaPromesa: payload.fechaPromesa,
        });
      }
    }
  });

  await upsertInChunks("cotizaciones", cotizacionesNuevas.map((r) => objToRow(r)), "opp");
  await upsertInChunks("cotizaciones", cotizacionesEstadoActualizado.map((r) => objToRow(r)), "opp");

  // Historial con fecha real de cada cambio de Estado de Opp — es la
  // única forma de saber después cuántas Opp pasaron a "Promesada"
  // durante un mes específico (el campo Estado de la ficha, que edita
  // el ejecutivo a mano, no tiene fecha ni viene del Aval).
  if (cambiosEstadoLog.length > 0) {
    const rows = cambiosEstadoLog.map((c) => objToRow(c));
    for (const part of chunk(rows, 400)) {
      if (part.length === 0) continue;
      const { error } = await supabase.from("cambios_estado_opp").insert(part);
      if (error) throw error;
    }
  }

  const cotizacionesOut = { ...currentCotizaciones };
  filasDetalle.forEach((r) => {
    const prev = cotizacionesOut[r.opp];
    cotizacionesOut[r.opp] = prev
      ? {
          ...prev,
          estado: r.estado !== prev.estado ? r.estado : prev.estado,
          fechaPromesa: r.fechaPromesa || prev.fechaPromesa,
          lote: r.lote || prev.lote,
          precioLista: r.precioLista != null ? r.precioLista : prev.precioLista,
          descuentoUniPrincipal: r.descuentoUniPrincipal != null ? r.descuentoUniPrincipal : prev.descuentoUniPrincipal,
          descuentoUfAval: r.descuentoUfAval != null ? r.descuentoUfAval : prev.descuentoUfAval,
        }
      : r;
  });

  let cambiosInsertados = [];
  if (cambiosNuevos.length > 0) {
    const { data, error } = await supabase
      .from("cambios_ejecutivo")
      .insert(cambiosNuevos.map((c) => objToRow(c)))
      .select();
    if (error) throw error;
    cambiosInsertados = (data || []).map(rowToObj);
  }

  // Aval completo para el Dashboard (todos los proyectos y estados). Si la
  // tabla aún no existe (falta la migración v147) no rompe la carga normal.
  let avalCompleto = null;
  let avalCompletoError = "";
  try {
    avalCompleto = parseAvalCompleto(text);
    await guardarAvalCompletoRemote(avalCompleto);
  } catch (e) {
    avalCompleto = null;
    avalCompletoError = e.message || String(e);
  }

  return {
    gestion: gestionOut,
    control: controlOut,
    cotizaciones: cotizacionesOut,
    cambiosNuevos: cambiosInsertados,
    avalCompleto,
    summary: { ...summary, filas, clientes, filasOtrosProyectos, filasSinOpp, oppsDuplicadosEnCarga, avalCompletoFilas: avalCompleto ? avalCompleto.length : 0, avalCompletoError },
  };
}

/* ---------------------------------------------------------------------
 * Resolver un cambio de ejecutivo pendiente
 * ------------------------------------------------------------------- */
export async function resolveCambioRemote(cambio, decision, prevGestion, prevControl) {
  const resolucion = decision === "aprobar" ? "APROBAR CAMBIO" : "SOLICITAR NUEVA COTIZACIÓN AL EJECUTIVO ANTERIOR";
  const fechaResolucion = nowISO();

  const { error: cambioErr } = await supabase
    .from("cambios_ejecutivo")
    .update({ resolucion, fecha_resolucion: fechaResolucion })
    .eq("id", cambio.id);
  if (cambioErr) throw cambioErr;

  const gestionUpdates = { flagCambioEjecutivo: "" };
  if (decision === "aprobar") gestionUpdates.ejecutivo = cambio.ejecutivoNuevo;

  const { error: gestionErr } = await supabase
    .from("gestion")
    .update(objToRow(gestionUpdates))
    .eq("rut", cambio.rut);
  if (gestionErr) throw gestionErr;

  let controlOut = prevControl;
  if (decision !== "aprobar" && prevControl) {
    const controlUpdates = { ejecutivo: prevGestion.ejecutivo };
    const { error: controlErr } = await supabase
      .from("control_interno")
      .update(objToRow(controlUpdates))
      .eq("rut", cambio.rut);
    if (controlErr) throw controlErr;
    controlOut = { ...prevControl, ...controlUpdates };
  }

  const gestionOut = { ...prevGestion, ...gestionUpdates };
  return { gestion: gestionOut, control: controlOut, resolucion, fechaResolucion };
}

/* ---------------------------------------------------------------------
 * Meta comercial mensual
 * ------------------------------------------------------------------- */
export async function fetchMetasMensuales() {
  const { data, error } = await supabase.from("metas_mensuales").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[row.mes] = row.valor;
  });
  return out;
}

// Solo funciona si hay una sesión de Supabase Auth activa (la política
// de la base exige "authenticated" para escribir metas_mensuales) — si
// no la hay, Supabase devuelve un error de RLS y la UI lo muestra.
export async function setMetaMensualRemote(mes, valor) {
  const { error } = await supabase
    .from("metas_mensuales")
    .upsert({ mes, valor, updated_at: nowISO() }, { onConflict: "mes" });
  if (error) throw error;
  return { mes, valor };
}

export async function fetchCambiosEstadoOpp() {
  const { data, error } = await supabase
    .from("cambios_estado_opp")
    .select("*")
    .order("fecha_deteccion", { ascending: false });
  if (error) throw error;
  return (data || []).map(rowToObj);
}

/* ---------------------------------------------------------------------
 * Cotizador: listado de precios y cotizaciones generadas
 * ------------------------------------------------------------------- */

export async function fetchListaPrecios() {
  const { data, error } = await supabase.from("lista_precios").select("*").order("unidad");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[row.id] = rowToObj(row);
  });
  return out;
}

// Referencia fija de descuento % por unidad (ver descuentos_unidades),
// independiente del listado de precios que se sube — existe justamente
// porque ese listado a veces se sube sin la columna de descuento, y sin
// esto se perdería cada vez. fetchListaPrecios()/uploadListaPreciosRemote()
// la usan para rellenar descuentoMax cuando la fila subida no trae uno.
export async function fetchDescuentosUnidades() {
  const { data, error } = await supabase.from("descuentos_unidades").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[String(row.unidad).trim()] = Number(row.descuento_pct);
  });
  return out;
}

// Guarda (o actualiza) el descuento % de una lista de unidades — upsert
// por "unidad", nunca borra las que no vienen en la lista pegada, porque
// esta tabla es la referencia fija que no se reemplaza entera como el
// listado de precios.
export async function guardarDescuentosUnidades(filas) {
  const rows = filas.map((f) => ({
    unidad: String(f.unidad).trim(),
    descuento_pct: Number(f.descuentoPct) || 0,
    updated_at: nowISO(),
  }));
  for (const part of chunk(rows, 400)) {
    if (part.length === 0) continue;
    const { error } = await supabase.from("descuentos_unidades").upsert(part, { onConflict: "unidad" });
    if (error) throw error;
  }
  return fetchDescuentosUnidades();
}

// Reemplaza el listado de precios entero por el que se acaba de subir:
// a diferencia del Aval (que se acumula por Opp), el listado de precios
// es siempre "la foto actual" de lo disponible, así que si una unidad ya
// no aparece en el archivo nuevo (se vendió y se sacó de la lista, etc.)
// no debe quedar dando vueltas.
export async function uploadListaPreciosRemote(unidades) {
  // El listado real muchas veces no trae la columna de descuento — se
  // rellena acá con la referencia fija de descuentos_unidades (por
  // número de unidad) para no perderla en cada carga nueva. Si la fila
  // subida SÍ trae su propio descuento, ese manda sobre la referencia.
  const descuentosGuardados = await fetchDescuentosUnidades().catch(() => ({}));

  const { error: delError } = await supabase.from("lista_precios").delete().neq("unidad", "");
  if (delError) throw delError;

  const rows = unidades.map((u) =>
    objToRow({
      tipo: u.tipo,
      modelo: u.modelo,
      unidad: u.unidad,
      tipologia: u.tipologia,
      tipologiaReporte: u.tipologiaReporte,
      orientacion: u.orientacion,
      area: u.area,
      precio: u.precio,
      descuentoMax: u.descuentoMax != null ? u.descuentoMax : descuentosGuardados[String(u.unidad).trim()] ?? null,
      codigo: u.codigo,
      estado: u.estado,
      rawData: u.raw,
      updatedAt: nowISO(),
    })
  );
  // No hay ninguna columna que sirva de llave única confiable (el listado
  // real trae números de unidad repetidos de verdad), así que se inserta
  // directo en vez de hacer upsert por unidad — la tabla ya quedó vacía
  // por el delete de arriba.
  for (const part of chunk(rows, 400)) {
    if (part.length === 0) continue;
    const { error } = await supabase.from("lista_precios").insert(part);
    if (error) throw error;
  }
  return fetchListaPrecios();
}

export async function fetchCotizacionesDeCliente(rut) {
  const { data, error } = await supabase
    .from("cotizaciones_generadas")
    .select("*")
    .eq("rut_cliente", rut)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(rowToObj);
}

// Todas las simulaciones generadas, de todos los clientes (no solo el
// cliente seleccionado) — para el listado general debajo del Simulador.
// Se limita a las 500 más recientes para no cargar de más; el buscador de
// la UI filtra sobre ese set.
export async function fetchTodasCotizacionesGeneradas() {
  const { data, error } = await supabase
    .from("cotizaciones_generadas")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data || []).map(rowToObj);
}

export async function eliminarCotizacionGenerada(id) {
  const { error } = await supabase.from("cotizaciones_generadas").delete().eq("id", id);
  if (error) throw error;
}

// Guarda una cotización generada. Se llama una sola vez por sesión del
// Cotizador (si ya se guardó, se reutiliza la misma fila y su N°, en vez
// de crear una nueva cada vez que se descarga o previsualiza el PDF).
export async function guardarCotizacionGenerada(payload) {
  const row = objToRow(payload, ["displayId", "createdAt"]);
  const { data, error } = await supabase.from("cotizaciones_generadas").insert(row).select().single();
  if (error) throw error;
  return rowToObj(data);
}

/* ---------------------------------------------------------------------
 * Comisiones (solo administrador). Estas tablas exigen sesión de
 * Supabase Auth incluso para leer (a diferencia de todo lo demás en el
 * sistema, que es de lectura abierta) — sin login, Supabase devuelve un
 * error de RLS, que la UI trata como "no hay datos aún".
 * ------------------------------------------------------------------- */
export async function fetchComisionesConfig() {
  const { data, error } = await supabase.from("comisiones_config").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[row.mes] = rowToObj(row);
  });
  return out;
}

export async function setComisionesConfigRemote(mes, { valorUf, retencionPct }) {
  const row = objToRow({ mes, valorUf, retencionPct, updatedAt: nowISO() });
  const { error } = await supabase.from("comisiones_config").upsert(row, { onConflict: "mes" });
  if (error) throw error;
  return { mes, valorUf, retencionPct };
}

export async function fetchComisionesVentas() {
  const { data, error } = await supabase.from("comisiones_ventas").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[row.opp] = rowToObj(row);
  });
  return out;
}

export async function guardarComisionVentaRemote(payload) {
  const row = objToRow({ ...payload, updatedAt: nowISO() });
  const { data, error } = await supabase.from("comisiones_ventas").upsert(row, { onConflict: "opp" }).select().single();
  if (error) throw error;
  return rowToObj(data);
}

export async function eliminarComisionVentaRemote(opp) {
  const { error } = await supabase.from("comisiones_ventas").delete().eq("opp", opp);
  if (error) throw error;
}

/* ---------------------------------------------------------------------
 * Validación de comisiones por ejecutivo y mes: la UF y la retención no
 * son un valor único para todo el mes — cada ejecutivo entrega su boleta
 * de honorarios un día distinto y se revisa caso a caso, así que el
 * administrador las aprueba ("valida") una por una.
 * ------------------------------------------------------------------- */
export async function fetchComisionesValidacion() {
  const { data, error } = await supabase.from("comisiones_validacion_ejecutivo").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => {
    out[`${row.mes}__${row.ejecutivo}`] = rowToObj(row);
  });
  return out;
}

export async function setComisionesValidacionRemote(mes, ejecutivo, { valorUf, retencionPct, validado }) {
  const payload = {
    mes, ejecutivo, valorUf, retencionPct,
    validado: !!validado,
    validadoAt: validado ? nowISO() : null,
    updatedAt: nowISO(),
  };
  // Cada vez que el administrador guarda o valida de nuevo, la ejecutiva debe responder otra vez.
  const conRespuesta = { ...payload, aceptacion: "pendiente", aceptadaAt: null, motivoRechazo: null };
  const guardar = (p) => supabase
    .from("comisiones_validacion_ejecutivo")
    .upsert(objToRow(p), { onConflict: "mes,ejecutivo" })
    .select()
    .single();
  let { data, error } = await guardar(conRespuesta);
  // Sin la migración v177 (columnas de aceptación): se guarda igual, sin ellas.
  if (error && /aceptacion|aceptada_at|motivo_rechazo/i.test(error.message || "")) ({ data, error } = await guardar(payload));
  if (error) throw error;
  return rowToObj(data);
}

// La ejecutiva acepta o rechaza su comisión ya validada (cierra el ciclo de pago) — migración v177.
export async function responderComisionRemote(mes, decision, motivo) {
  const { data, error } = await supabase.rpc("responder_comision", { p_mes: mes, p_decision: decision, p_motivo: motivo || null });
  if (error) throw error;
  return rowToObj(data);
}

// Período (desde/hasta) de cada mes de comisiones — migración v177. Sin la tabla, se usa el 25→24.
export async function fetchComisionesPeriodos() {
  const { data, error } = await supabase.from("comisiones_periodos").select("*");
  if (error) throw error;
  const out = {};
  (data || []).forEach((row) => { out[row.mes] = rowToObj(row); });
  return out;
}

export async function setComisionesPeriodoRemote(mes, desde, hasta) {
  const { error } = await supabase.from("comisiones_periodos").upsert({ mes, desde, hasta, updated_at: nowISO() }, { onConflict: "mes" });
  if (error) throw error;
}

export async function borrarComisionesPeriodoRemote(mes) {
  const { error } = await supabase.from("comisiones_periodos").delete().eq("mes", mes);
  if (error) throw error;
}


// ---------- Perfiles (admin / ejecutiva) — migración v120 ----------
export async function fetchMiPerfil(userId) {
  const { data, error } = await supabase
    .from("perfiles_ejecutivas")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ? rowToObj(data) : null;
}

export async function listarPerfilesRemote() {
  const { data, error } = await supabase.rpc("listar_perfiles");
  if (error) throw error;
  return (data || []).map(rowToObj);
}

// Marca "estoy conectado" (última conexión del usuario). Falla en silencio: no debe molestar a nadie.
export async function registrarConexionRemote() {
  const { error } = await supabase.rpc("registrar_conexion");
  if (error) console.warn("No se pudo registrar la conexión:", error.message);
}

export async function vincularEjecutivaRemote(email, ejecutivo) {
  const { error } = await supabase.rpc("vincular_ejecutiva", { p_email: email, p_ejecutivo: ejecutivo });
  if (error) throw error;
}

export async function desvincularEjecutivaRemote(userId) {
  const { error } = await supabase.rpc("desvincular_ejecutiva", { p_user_id: userId });
  if (error) throw error;
}

// ---------- Gestión de usuarios — migración v121 ----------
export async function crearUsuarioRemote({ email, password, rol, ejecutivo }) {
  const { data, error } = await supabase.rpc("crear_usuario", {
    p_email: email, p_password: password, p_rol: rol, p_ejecutivo: ejecutivo || null,
  });
  if (error) throw error;
  return data; // id del usuario creado
}

// Nombre y apellido que se muestran en Usuarios (migración v202).
export async function establecerNombreUsuarioRemote(userId, nombre, apellido) {
  const { error } = await supabase.rpc("establecer_nombre_usuario", { p_user_id: userId, p_nombre: nombre || null, p_apellido: apellido || null });
  if (error) throw error;
}

export async function cambiarPerfilUsuarioRemote(userId, rol, ejecutivo) {
  const { error } = await supabase.rpc("cambiar_perfil_usuario", {
    p_user_id: userId, p_rol: rol, p_ejecutivo: ejecutivo || null,
  });
  if (error) throw error;
}

// Ficha de permisos por menú (migración v201). permisos = null vuelve a lo del perfil.
export async function establecerPermisosUsuarioRemote(userId, permisos) {
  const { error } = await supabase.rpc("establecer_permisos_usuario", { p_user_id: userId, p_permisos: permisos });
  if (error) throw error;
}

export async function resetearClaveUsuarioRemote(userId, password) {
  const { error } = await supabase.rpc("resetear_clave_usuario", { p_user_id: userId, p_password: password });
  if (error) throw error;
}

export async function eliminarUsuarioRemote(userId) {
  const { error } = await supabase.rpc("eliminar_usuario", { p_user_id: userId });
  if (error) throw error;
}

// ---------- Registro de cargas — migración v128 ----------
export async function registrarCargaRemote({ tipo, archivo, usuario, resumen }) {
  const { data, error } = await supabase
    .from("cargas_archivos")
    .insert({ tipo, archivo: archivo || null, usuario: usuario || null, resumen: resumen || null })
    .select()
    .single();
  if (error) throw error;
  return rowToObj(data);
}


/* ---------------------------------------------------------------------
 * Cumplimiento de metas (migración v204)
 * ------------------------------------------------------------------- */
export async function fetchMetasCumplimiento() {
  const [a, c] = await Promise.all([supabase.from("metas_asignacion").select("*"), supabase.from("metas_config").select("*")]);
  if (a.error) throw a.error;
  if (c.error) throw c.error;
  const config = {};
  (c.data || []).forEach((r) => {
    config[r.mes] = { jefe: r.jefe || "", bono100: Number(r.bono_100) || 0, escala: Array.isArray(r.escala) ? r.escala : [] };
  });
  const asignaciones = (a.data || []).map((r) => ({ mes: r.mes, proyecto: r.proyecto, tipo: r.tipo_unidad, unidades: Number(r.unidades) || 0, peso: Number(r.peso) || 0 }));
  return { asignaciones, config };
}

// Reemplaza la asignación completa de un mes (solo administrador; lo exige la base).
export async function guardarMetasMesRemote(mes, { asignaciones, config }) {
  const { error } = await supabase.rpc("guardar_metas_mes", {
    p_mes: mes,
    p_asignaciones: asignaciones.map((x) => ({ proyecto: x.proyecto, tipo_unidad: x.tipo, unidades: x.unidades, peso: x.peso })),
    p_config: { jefe: config.jefe || "", bono_100: config.bono100 || 0, escala: config.escala || [] },
  });
  if (error) throw error;
}


/* ---------------------------------------------------------------------
 * Escrituración y Nominación (migración v205)
 * ------------------------------------------------------------------- */
const BUCKET_DOCS = "escrituracion-docs";
import * as demo from "../demo/store";
import { MODO_DEMO } from "../demo/modo";

export async function fetchEscrituracion() {
  if (MODO_DEMO) { const r = await demo.leerEscrituracion(); return { config: r.config, casos: r.casos.map(rowToObj) }; }
  const [c, k] = await Promise.all([
    supabase.from("escrituracion_config").select("config").eq("id", 1).maybeSingle(),
    supabase.from("escrituracion_casos").select("*"),
  ]);
  if (c.error) throw c.error;
  if (k.error) throw k.error;
  return { config: c.data?.config || {}, casos: (k.data || []).map(rowToObj) };
}
export async function guardarEscrituracionConfigRemote(config) {
  if (MODO_DEMO) return demo.guardarConfig(config);
  const { error } = await supabase.rpc("guardar_escrituracion_config", { p_config: config });
  if (error) throw error;
}
export async function guardarCasoEscrituracionRemote(c) {
  if (MODO_DEMO) return demo.guardarCaso({ clave: c.clave, proyecto: c.proyecto || null, rut: c.rut || null, cliente: c.cliente || null, unidad: c.unidad || null, ejecutivo: c.ejecutivo || null, banco: c.banco || null, datos: c.datos || {} });
  const row = { clave: c.clave, proyecto: c.proyecto || null, rut: c.rut || null, cliente: c.cliente || null, unidad: c.unidad || null, ejecutivo: c.ejecutivo || null, banco: c.banco || null, datos: c.datos || {}, updated_at: new Date().toISOString() };
  const { error } = await supabase.from("escrituracion_casos").upsert(row, { onConflict: "clave" });
  if (error) throw error;
}

export async function fetchNominacion() {
  if (MODO_DEMO) return (await demo.leerNominacion()).map(rowToObj);
  const { data, error } = await supabase.from("nominacion_clientes").select("*").order("n", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data || []).map(rowToObj);
}
// filas en camelCase; rut obligatorio (clave)
export async function guardarNominacionRemote(filas) {
  if (MODO_DEMO) return demo.guardarNominacionFilas(filas.map((f) => objToRow(f)));
  const rows = filas.map((f) => ({ ...objToRow(f), updated_at: new Date().toISOString() }));
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await supabase.from("nominacion_clientes").upsert(rows.slice(i, i + 100), { onConflict: "rut" });
    if (error) throw error;
  }
}

export async function subirDocumentoRemote(path, file) {
  if (MODO_DEMO) return demo.subirArchivo(path, file);
  const { error } = await supabase.storage.from(BUCKET_DOCS).upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) throw error;
}
export async function descargarDocumentoRemote(path) {
  if (MODO_DEMO) return demo.leerArchivo(path);
  const { data, error } = await supabase.storage.from(BUCKET_DOCS).download(path);
  if (error) throw error;
  return data;
}

/* Conocimiento adicional del agente (migración v207) */
export async function fetchConocimientoAgente() {
  const { data, error } = await supabase.from("agente_conocimiento").select("*").order("orden", { ascending: true }).order("id", { ascending: true });
  if (error) throw error;
  return data || [];
}
export async function guardarConocimientoAgente(k) {
  const row = { titulo: k.titulo, contenido: k.contenido, categoria: k.categoria || "General", activo: k.activo, orden: k.orden || 0, updated_at: new Date().toISOString() };
  const q = k.id ? supabase.from("agente_conocimiento").update(row).eq("id", k.id) : supabase.from("agente_conocimiento").insert(row);
  const { error } = await q;
  if (error) throw error;
}
export async function eliminarConocimientoAgente(id) {
  const { error } = await supabase.from("agente_conocimiento").delete().eq("id", id);
  if (error) throw error;
}

/* Retroalimentación del agente (migración v208) */
export async function crearPropuestaAgente(p) {
  const { data: s } = await supabase.auth.getUser();
  const row = { ...p, autor: s?.user?.id, autor_email: s?.user?.email || null };
  const { error } = await supabase.from("agente_propuestas").insert(row);
  if (error) throw error;
}
export async function fetchPropuestasAgente() {
  const { data, error } = await supabase.from("agente_propuestas").select("*").order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return data || [];
}
export async function actualizarPropuestaAgente(id, estado) {
  const { error } = await supabase.from("agente_propuestas").update({ estado }).eq("id", id);
  if (error) throw error;
}

/* Bitácora del agente (migración v209) */
export async function crearBitacoraAgente(b) {
  const { data: s } = await supabase.auth.getUser();
  const { error } = await supabase.from("agente_bitacora").insert({ ...b, autor: s?.user?.id, autor_email: s?.user?.email || null });
  if (error) throw error;
}
export async function fetchBitacoraAgente() {
  const { data, error } = await supabase.from("agente_bitacora").select("*").order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}

// ---------- Agenda sala piloto (migración v211) ----------
export async function fetchAgendaSala(desde, hasta) {
  let q = supabase.from("agenda_sala_piloto").select("*").order("fecha", { ascending: true }).order("hora", { ascending: true });
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map(rowToObj);
}
// Crea (sin id) o actualiza (con id) una visita; devuelve la fila guardada.
export async function guardarVisitaAgendaRemote(v) {
  const row = { fecha: v.fecha, hora: v.hora, nombre: v.nombre, rut: v.rut || null, telefono: v.telefono || null, correo: v.correo || null, tipologia: v.tipologia || null, ejecutiva: v.ejecutiva || null, comentarios: v.comentarios || null, estado: v.estado || "Agendada", updated_at: new Date().toISOString() };
  const q = v.id ? supabase.from("agenda_sala_piloto").update(row).eq("id", v.id) : supabase.from("agenda_sala_piloto").insert(row);
  const { data, error } = await q.select().single();
  if (error) throw error;
  return rowToObj(data);
}
export async function eliminarVisitaAgendaRemote(id) {
  const { error } = await supabase.from("agenda_sala_piloto").delete().eq("id", id);
  if (error) throw error;
}
export async function fetchAgendaConfig() {
  const { data, error } = await supabase.from("agenda_sala_config").select("config").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data?.config || {};
}
export async function guardarAgendaConfigRemote(config) {
  const { error } = await supabase.from("agenda_sala_config").upsert({ id: 1, config, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (error) throw error;
}

// Modo abierto: clientes del aval embebidos.
export async function fetchAvalDemo() { return (await demo.avalDemo()).map(rowToObj); }
