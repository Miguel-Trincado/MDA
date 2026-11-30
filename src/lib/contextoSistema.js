// Contexto de TODO el CRM para el agente (leads, clientes, ejecutivos, Aval, precios, metas...).
// Cada sección solo se incluye si el usuario tiene habilitado el módulo correspondiente, y los datos
// ya vienen filtrados por su ejecutivo (dbParaVista). No se envían teléfonos, correos ni RUT.
import { normalizarBusqueda as nb, parseFechaAMes, parseFechaCompleta, esProyectoExcluidoDashboard, normalizarCodigo, limpiarTipologiaLista, stripAccents } from "./helpers";
import { MESES_ES_LARGO } from "./constants";
import { RUT_RE } from "./nominacion";

const rutPlano = (t) => String(t || "").replace(/[^0-9kK]/g, "").toLowerCase();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const cuenta = (arr, f) => { const m = {}; arr.forEach((x) => { const k = f(x) || "(sin dato)"; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const lineaCuenta = (arr, f) => cuenta(arr, f).map(([k, v]) => `${k} ${v}`).join("; ");
const mesDe = (s) => { const f = parseFechaAMes(s); return f ? `${f.year}-${String(f.month).padStart(2, "0")}` : null; };

// Nombres de todos los clientes visibles (para anonimizarlos antes de enviarlos a la IA).
export function clientesDeCrm(db) {
  const vistos = new Map();
  const add = (n) => { const t = String(n || "").trim(); if (t.length >= 4 && !vistos.has(nb(t))) vistos.set(nb(t), t); };
  Object.values(db?.gestion || {}).forEach((g) => add(g.cliente));
  (db?.avalCompleto || []).forEach((r) => add(r.cliente));
  return [...vistos.values()].map((nombre, i) => ({ nombre, alias: `Cliente_C${i + 1}` }));
}

const fichaGestion = (g) => `- ${g.cliente} · ejecutivo ${g.ejecutivo || "—"} · proyecto ${g.proyecto || "—"} · estado ${g.estado} · etapa ${g.etapaComercial || "—"} · interés ${g.nivelInteres || "—"} · evaluación bancaria ${g.estadoEvaluacionBancaria || "—"} · cotizaciones ${g.nCotizaciones ?? "—"} (última ${g.fechaUltimaCotizacion || "—"}) · próxima acción “${g.proximaAccion || "—"}” ${g.fechaProximaAccion ? `para ${g.fechaProximaAccion}` : ""} · acción realizada “${g.accionRealizada || "—"}” · respuesta “${g.respuesta || "—"}” · objeción “${g.objecionActual || "—"}” · motivo de pérdida “${g.motivoPerdida || "—"}” · obs: ${String(g.observaciones || "—").slice(0, 300)}`;


// ---- Resumen del Dashboard (mismas reglas que el reporte ejecutivo) ----
const claseEstado = (e) => { const s = stripAccents(e || "").toLowerCase(); return s.includes("promes") ? "prom" : s.includes("escritur") ? "escr" : s.includes("desist") ? "desi" : "otro"; };
const etiquetaMes = (k) => { const [y, m] = k.split("-").map(Number); return `${k} (${MESES_ES_LARGO?.[m - 1] || m} ${y})`; };
function resumenDashboard(db, hoy, pregunta) {
  const fuente = Array.isArray(db?.avalCompleto) && db.avalCompleto.length ? db.avalCompleto : Object.values(db?.cotizaciones || {});
  const base = fuente.filter((r) => !esProyectoExcluidoDashboard(r.proyecto)).map((r) => ({ ...r, proyecto: String(r.proyecto || "(sin proyecto)").replace(/\s+/g, " ").trim() }));
  if (!base.length) return "";
  const tipos = db?.tiposUnidad || {};
  const tipo = (r) => { const i = tipos[normalizarCodigo(r.lote)]; return i && i.tipologia !== undefined ? limpiarTipologiaLista(i.tipologia) : r.tipologia || "(sin tipología)"; };
  const mesDeCampo = (v) => mesDe(v);
  const eventos = (r) => { // [clave de evento, mes]
    const ev = [["cot", mesDeCampo(r.fecha || r.fechaOpp)]];
    const c = claseEstado(r.estado);
    if (c === "prom") ev.push(["prom", mesDeCampo(r.fechaPromesa)]);
    if (c === "escr") ev.push(["escr", mesDeCampo(r.fechaEscritura)]);
    if (c === "desi") ev.push(["desi", mesDeCampo(r.fechaDesistimiento)]);
    return ev;
  };
  const P = {}; // proyecto -> mes -> {cot,prom,escr,desi, ruts:Set}
  const T = {}; // proyecto -> mes -> tipología -> cotizaciones
  const E = {}; // mes -> ejecutivo -> cotizaciones
  const total = {};
  base.forEach((r) => {
    eventos(r).forEach(([k, mes]) => {
      if (!mes) return;
      const pm = ((P[r.proyecto] ||= {})[mes] ||= { cot: 0, prom: 0, escr: 0, desi: 0, ruts: new Set() });
      pm[k]++; if (k === "cot" && r.rut) pm.ruts.add(r.rut);
      const tm = (total[mes] ||= { cot: 0, prom: 0, escr: 0, desi: 0, ruts: new Set() });
      tm[k]++; if (k === "cot" && r.rut) tm.ruts.add(r.rut);
      if (k === "cot") { const t = tipo(r); ((T[r.proyecto] ||= {})[mes] ||= {})[t] = (((T[r.proyecto] ||= {})[mes] ||= {})[t] || 0) + 1; const e = r.ejecutivo || "(sin ejecutivo)"; (E[mes] ||= {})[e] = (E[mes][e] || 0) + 1; }
    });
  });
  const ultimos = (obj, n = 14) => Object.keys(obj).sort().slice(-n);
  const fila = (mes, o) => `${etiquetaMes(mes)}: cotizaciones ${o.cot} (clientes distintos ${o.ruts.size}) · promesas ${o.prom} · escrituras ${o.escr} · desistimientos ${o.desi}`;
  const L = [];
  L.push("DASHBOARD (mismas cifras del módulo Dashboard del CRM). Reglas: COTIZACIONES = oportunidades (filas) del Aval, ubicadas en el mes de su fecha de cotización; PROMESAS, ESCRITURAS y DESISTIMIENTOS se ubican en el mes de su propia fecha. Se excluyen los proyectos que el Dashboard excluye. Para “cuántas cotizaciones cayeron en [mes] en [proyecto]” usa la línea del mes de ese proyecto; si no piden proyecto, da el total de todos y el desglose por proyecto.");
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  L.push(`Hoy es ${DIAS[hoy.getDay()]} ${iso(hoy)}; mes actual ${etiquetaMes(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`)}.`);
  const anualT = {};
  Object.entries(total).forEach(([m, o]) => { const y = m.slice(0, 4); const a = (anualT[y] ||= { cot: 0, prom: 0, escr: 0, desi: 0 }); a.cot += o.cot; a.prom += o.prom; a.escr += o.escr; a.desi += o.desi; });
  // Detalle diario de los últimos 60 días (para “el jueves”, “ayer”, “esta semana”...)
  const diaDe = (v) => { const d = parseFechaCompleta(v); return d ? d.toISOString().slice(0, 10) : null; };
  const D = {};
  base.forEach((r) => {
    const c = claseEstado(r.estado);
    const evs = [["cot", diaDe(r.fecha || r.fechaOpp)]];
    if (c === "prom") evs.push(["prom", diaDe(r.fechaPromesa)]);
    if (c === "escr") evs.push(["escr", diaDe(r.fechaEscritura)]);
    if (c === "desi") evs.push(["desi", diaDe(r.fechaDesistimiento)]);
    evs.forEach(([k, d]) => { if (!d) return; const o = (D[d] ||= { cot: 0, prom: 0, escr: 0, desi: 0, proy: {} }); o[k]++; if (k === "cot") o.proy[r.proyecto] = (o.proy[r.proyecto] || 0) + 1; });
  });
  const desde = iso(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 60));
  const dias = [];
  for (let i = 0; i <= 60; i++) { const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - i); const k = iso(d); if (k < desde) break; const o = D[k] || { cot: 0, prom: 0, escr: 0, desi: 0, proy: {} }; dias.push(`- ${k} (${DIAS[d.getDay()]}): cotizaciones ${o.cot}${o.cot ? ` [${Object.entries(o.proy).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join("; ")}]` : ""} · promesas ${o.prom} · escrituras ${o.escr} · desistimientos ${o.desi}`); }
  L.push("DETALLE DIARIO (últimos 60 días, del más reciente al más antiguo; usa estas líneas para preguntas por un día, “ayer”, “el jueves”, “esta semana” o “la semana pasada”, sumando los días que correspondan):\n" + dias.join("\n"));
  L.push("TODOS LOS PROYECTOS por año: " + Object.entries(anualT).sort().map(([y, a]) => `${y}: cotizaciones ${a.cot}, promesas ${a.prom}, escrituras ${a.escr}, desistimientos ${a.desi}`).join(" | "));
  L.push("TODOS LOS PROYECTOS (por mes):\n" + ultimos(total).reverse().map((m) => "- " + fila(m, total[m])).join("\n"));
  const todos = (k) => base.filter((r) => eventos(r).some(([e]) => e === k)).length;
  L.push(`Acumulado histórico (todos los proyectos): cotizaciones ${base.length}; promesas ${base.filter((r) => claseEstado(r.estado) === "prom").length}; escrituradas ${base.filter((r) => claseEstado(r.estado) === "escr").length}; desistidas ${base.filter((r) => claseEstado(r.estado) === "desi").length}.`);
  void todos;
  Object.entries(P).sort((a, b) => Object.values(b[1]).reduce((s, x) => s + x.cot, 0) - Object.values(a[1]).reduce((s, x) => s + x.cot, 0)).forEach(([proy, meses]) => {
    const tot = Object.values(meses).reduce((s, x) => s + x.cot, 0);
    L.push(`\nPROYECTO ${proy} — cotizaciones históricas ${tot}:\n` + ultimos(meses).reverse().map((m) => "- " + fila(m, meses[m])).join("\n"));
    const anual = {};
    Object.entries(meses).forEach(([m, o]) => { const y = m.slice(0, 4); const a = (anual[y] ||= { cot: 0, prom: 0, escr: 0, desi: 0 }); a.cot += o.cot; a.prom += o.prom; a.escr += o.escr; a.desi += o.desi; });
    L.push("  Por año: " + Object.entries(anual).sort().map(([y, a]) => `${y}: cotizaciones ${a.cot}, promesas ${a.prom}, escrituras ${a.escr}, desistimientos ${a.desi}`).join(" | "));
    const t = T[proy] || {};
    const ult = ultimos(t, 2).reverse();
    if (ult.length) L.push("  Cotizaciones por tipología: " + ult.map((m) => `${m}: ${Object.entries(t[m]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`).join(" | "));
  });
  // Promesas, escrituras y desistimientos con sus clientes, por proyecto y mes (últimos 6 meses)
  const TIPOS = [["prom", "PROMESAS", "promesas", "fechaPromesa", "Promesada"], ["escr", "ESCRITURAS", "escrituras", "fechaEscritura", "Escriturada"], ["desi", "DESISTIMIENTOS", "desistimientos", "fechaDesistimiento", "Desistida"]];
  TIPOS.forEach(([k, TIT, nom, campo, estadoTxt]) => {
    const PR = {};
    base.forEach((r) => { if (claseEstado(r.estado) !== k) return; const mes = mesDe(r[campo]); if (!mes) return; ((PR[r.proyecto] ||= {})[mes] ||= []).push(r); });
    const meses6 = [...new Set(Object.values(PR).flatMap((m) => Object.keys(m)))].sort().slice(-6);
    if (!meses6.length) return;
    const bloques = [];
    Object.entries(PR).forEach(([proy, meses]) => {
      meses6.slice().reverse().forEach((m) => {
        const f = (meses[m] || []).sort((x, y) => String(diaDe(x[campo])).localeCompare(String(diaDe(y[campo]))));
        if (!f.length) return;
        const porEj = {}; f.forEach((r) => { const e = r.ejecutivo || "(sin ejecutivo)"; porEj[e] = (porEj[e] || 0) + 1; });
        bloques.push(`${proy} · ${etiquetaMes(m)}: ${f.length} ${nom} (por ejecutivo: ${Object.entries(porEj).sort((x, y) => y[1] - x[1]).map(([e, n]) => `${e} ${n}`).join(", ")})\n` + f.slice(0, 200).map((r) => `  - ${diaDe(r[campo]) || "—"} · ${r.cliente || "—"} · unidad ${r.lote || "—"} · ${tipo(r)} · ejecutivo ${r.ejecutivo || "—"}`).join("\n") + (f.length > 200 ? `\n  (se muestran 200 de ${f.length})` : ""));
      });
    });
    L.push(`\n${TIT} CON SUS CLIENTES (por proyecto y mes, últimos 6 meses; estado ${estadoTxt}, ubicadas por su fecha de ${k === "prom" ? "promesa" : k === "escr" ? "escritura" : "desistimiento"}). Cada vez que respondas sobre ${nom}, muestra SIEMPRE los clientes de la lista (nombre, unidad, fecha, ejecutivo), no solo el total:\n` + bloques.join("\n"));
  });
  const em = ultimos(E, 2).reverse();
  if (em.length) L.push("\nCOTIZACIONES POR EJECUTIVO: " + em.map((m) => `${m}: ${Object.entries(E[m]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`).join(" | "));
  void pregunta;
  return L.join("\n");
}

export function contextoSistema({ db, menus = {}, hoy, pregunta = "", ejecutivo = "", metasTxt = "" }) {
  const puedeLeads = menus.ejecutivo || menus.jefa || menus.dashboard;
  const puedePrecios = menus.cotizador;
  const L = [];
  const q = nb(pregunta);
  const hoyISO = iso(hoy);
  L.push(`CRM PILPILÉN (MDA Inmobiliaria). Alcance de este usuario: ${ejecutivo ? `solo los clientes del ejecutivo ${ejecutivo}` : "todos los ejecutivos"}. Módulos habilitados para este usuario: ${Object.entries(menus).filter(([, v]) => v).map(([k]) => k).join(", ") || "ninguno"}. SOLO puedes responder con lo de esos módulos; si preguntan por algo de un módulo no habilitado (por ejemplo metas, comisiones, cuotas), di que su usuario no tiene acceso a ese módulo.`);

  if (puedeLeads) {
    const G = Object.values(db?.gestion || {});
    const A = db?.avalCompleto || [];
    L.push(`\nCLIENTES / LEADS (${G.length}): por estado: ${lineaCuenta(G, (g) => g.estado)}. Por etapa comercial: ${lineaCuenta(G, (g) => g.etapaComercial)}. Por nivel de interés: ${lineaCuenta(G, (g) => g.nivelInteres)}. Por proyecto: ${lineaCuenta(G, (g) => g.proyecto)}.`);
    const abiertos = G.filter((g) => g.estado === "Activo" || g.estado === "En espera");
    const vencidas = abiertos.filter((g) => g.fechaProximaAccion && String(g.fechaProximaAccion).slice(0, 10) < hoyISO);
    const sinAccion = abiertos.filter((g) => !g.fechaProximaAccion);
    L.push(`Seguimiento: ${vencidas.length} clientes abiertos con próxima acción vencida; ${sinAccion.length} abiertos sin próxima acción definida.`);
    const porEj = {};
    G.forEach((g) => { const e = g.ejecutivo || "(sin ejecutivo)"; const o = (porEj[e] ||= { total: 0, Activo: 0, "En espera": 0, Promesado: 0, Perdido: 0, venc: 0, sinAcc: 0 }); o.total++; o[g.estado] = (o[g.estado] || 0) + 1; if (g.estado === "Activo" || g.estado === "En espera") { if (!g.fechaProximaAccion) o.sinAcc++; else if (String(g.fechaProximaAccion).slice(0, 10) < hoyISO) o.venc++; } });
    L.push("POR EJECUTIVO (clientes: total/activos/en espera/promesados/perdidos · acciones vencidas · sin próxima acción):\n" + Object.entries(porEj).sort((a, b) => b[1].total - a[1].total).map(([e, o]) => `- ${e}: ${o.total}/${o.Activo}/${o["En espera"]}/${o.Promesado}/${o.Perdido} · vencidas ${o.venc} · sin acción ${o.sinAcc}`).join("\n"));

    if (A.length) {
      const mes = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
      const delMes = (campo) => A.filter((r) => mesDe(r[campo]) === mes);
      L.push(`\nAVAL / OPORTUNIDADES (${A.length} filas): por estado: ${lineaCuenta(A, (r) => r.estado)}. Por proyecto: ${lineaCuenta(A, (r) => r.proyecto)}.`);
      L.push(`Este mes (${mes}): cotizaciones ${delMes("fecha").length}, reservas ${delMes("fechaReserva").length}, promesas ${delMes("fechaPromesa").length}, escrituras ${delMes("fechaEscritura").length}, desistimientos ${delMes("fechaDesistimiento").length}. Promesas del mes por ejecutivo: ${lineaCuenta(delMes("fechaPromesa"), (r) => r.ejecutivo) || "ninguna"}.`);
    }
    if (menus.jefa) {
      const pend = (db?.cambios || []).filter((c) => /PENDIENTE/i.test(c.resolucion || ""));
      L.push(`Cambios de ejecutivo pendientes de resolver: ${pend.length}` + (pend.length ? " · " + pend.slice(0, 15).map((c) => `${c.cliente}: ${c.ejecutivoAnterior} → ${c.ejecutivoNuevo}`).join("; ") : "") + ".");
    }
    const ce = (db?.cambiosEstadoOpp || []).slice(0, 12);
    if (ce.length) L.push("Últimos cambios de estado de oportunidades: " + ce.map((c) => `${c.opp} ${c.estadoAnterior}→${c.estadoNuevo} (${String(c.fechaDeteccion || "").slice(0, 10)})`).join("; "));

    // ---- detalle según lo que pregunta ----
    const ruts = new Set((String(pregunta).match(RUT_RE) || []).map(rutPlano));
    const clientes = G.filter((g) => {
      if (ruts.has(rutPlano(g.rut))) return true;
      const toks = nb(g.cliente).split(/[^a-z0-9ñ]+/).filter((s) => s.length > 3);
      return toks.length > 0 && toks.filter((k) => new RegExp(`\\b${k}\\b`).test(q)).length >= Math.min(2, toks.length);
    }).slice(0, 8);
    if (clientes.length) {
      L.push("\nCLIENTE(S) CONSULTADO(S) POR NOMBRE O RUT (el RUT de la pregunta aparece como [RUT]; corresponde a estos):");
      clientes.forEach((g) => {
        L.push(fichaGestion(g));
        const ctl = db?.control?.[g.rut];
        if (ctl) L.push(`  control: reserva ${ctl.fechaReserva || "—"}, promesa ${ctl.fechaPromesa || "—"}`);
        A.filter((r) => rutPlano(r.rut) === rutPlano(g.rut)).slice(0, 10).forEach((r) => L.push(`  oportunidad ${r.opp}: ${r.proyecto} · unidad ${r.lote || "—"} · ${r.tipologia || "—"} · estado ${r.estado} · cotización ${r.fecha || "—"} · reserva ${r.fechaReserva || "—"} · promesa ${r.fechaPromesa || "—"} · escritura ${r.fechaEscritura || "—"} · desistimiento ${r.fechaDesistimiento || "—"}`));
        Object.values(db?.cotizaciones || {}).filter((c) => rutPlano(c.rut) === rutPlano(g.rut)).slice(0, 6).forEach((c) => L.push(`  cotización ${c.opp}: ${c.proyecto} · ${c.lote || "—"} · ${c.estado || "—"} · precio lista ${c.precioLista ?? "—"}`));
        (db?.historial || []).filter((h) => rutPlano(h.rut) === rutPlano(g.rut)).slice(0, 5).forEach((h) => L.push(`  historial ${String(h.fecha || "").slice(0, 10)} (${h.ejecutivo}): ${h.accionRealizada || ""} ${h.respuesta || ""} ${h.nota || ""}`.slice(0, 260)));
      });
    }
    const ejs = [...new Set(G.map((g) => g.ejecutivo).filter(Boolean))];
    const ejMencionados = ejs.filter((e) => { const n = nb(e); const toks = n.split(" ").filter((t) => t.length > 3); return q.includes(n) || (toks.length && toks.every((t) => new RegExp(`\\b${t}\\b`).test(q))) || (toks[0] && new RegExp(`\\b${toks[0]}\\b`).test(q) && ejs.filter((x) => nb(x).split(" ")[0] === toks[0]).length === 1); });
    const quiereLista = /lead|cliente|vencid|accion|seguimiento|gestion|interes|perdid|promes|reserv|cotiz|pendient|activo|espera|objecion|sin contact|tarea/.test(q);
    if (ejMencionados.length || (quiereLista && !clientes.length)) {
      const base = ejMencionados.length ? G.filter((g) => ejMencionados.includes(g.ejecutivo)) : G;
      const ord = (g) => (g.estado === "Activo" || g.estado === "En espera" ? (g.fechaProximaAccion && String(g.fechaProximaAccion).slice(0, 10) < hoyISO ? 0 : 1) : 2);
      const lista = [...base].sort((a, b) => ord(a) - ord(b) || String(a.fechaProximaAccion || "9").localeCompare(String(b.fechaProximaAccion || "9")));
      const CAP = 100;
      L.push(`\nLISTADO DE CLIENTES${ejMencionados.length ? ` DE ${ejMencionados.join(", ").toUpperCase()}` : ""} (${base.length}; vencidos primero${base.length > CAP ? `; se muestran ${CAP}, pide acotar por ejecutivo, estado o cliente para ver el resto` : ""}):\n` + lista.slice(0, CAP).map((g) => `- ${g.cliente} · ${g.ejecutivo || "—"} · ${g.estado} · ${g.etapaComercial || "—"} · interés ${g.nivelInteres || "—"} · próxima acción “${String(g.proximaAccion || "—").slice(0, 60)}” ${g.fechaProximaAccion ? `(${String(g.fechaProximaAccion).slice(0, 10)}${String(g.fechaProximaAccion).slice(0, 10) < hoyISO && ord(g) < 2 ? " VENCIDA" : ""})` : ""}`).join("\n"));
    }
    // Unidad (lote) mencionada
    const unidades = [...new Set(A.map((r) => String(r.lote || "").trim()).filter((x) => x.length >= 2))].filter((u) => new RegExp(`(^|[^a-z0-9])${nb(u).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(q)).slice(0, 5);
    if (unidades.length) {
      L.push("\nUNIDAD(ES) CONSULTADA(S) EN EL AVAL:");
      unidades.forEach((u) => A.filter((r) => String(r.lote).trim() === u).slice(0, 8).forEach((r) => L.push(`- unidad ${u} · ${r.cliente} · ejecutivo ${r.ejecutivo} · ${r.proyecto} · estado ${r.estado} · reserva ${r.fechaReserva || "—"} · promesa ${r.fechaPromesa || "—"} · escritura ${r.fechaEscritura || "—"}`)));
    }
  }

  if (menus.dashboard) { const d = resumenDashboard(db, hoy, pregunta); if (d) L.push("\n" + d); }

  if (puedePrecios) {
    const P = Object.values(db?.listaPrecios || {});
    if (P.length) {
      L.push(`\nLISTA DE PRECIOS (${P.length} unidades): por estado: ${lineaCuenta(P, (p) => p.estado)}.`);
      const disp = P.filter((p) => /dispon/i.test(p.estado || ""));
      const porTip = {};
      disp.forEach((p) => { const k = p.tipologia || "(sin tipología)"; const o = (porTip[k] ||= { n: 0, min: Infinity, max: 0 }); o.n++; if (p.precio) { o.min = Math.min(o.min, p.precio); o.max = Math.max(o.max, p.precio); } });
      L.push("Disponibles por tipología: " + (Object.entries(porTip).map(([k, o]) => `${k} ${o.n}${o.max ? ` (UF ${Math.round(o.min).toLocaleString("es-CL")} a ${Math.round(o.max).toLocaleString("es-CL")})` : ""}`).join("; ") || "ninguna"));
      const cod = P.filter((p) => q.includes(nb(p.unidad)) && nb(p.unidad).length >= 2).slice(0, 6);
      if (cod.length) L.push("UNIDADES CONSULTADAS EN LISTA DE PRECIOS:\n" + cod.map((p) => `- ${p.unidad} · ${p.tipologia || "—"} · orientación ${p.orientacion || "—"} · área ${p.area ?? "—"} · precio ${p.precio ?? "—"} · desc. máx ${p.descuentoMax ?? "—"} · ${p.estado}`).join("\n"));
    }
  }
  if (menus.metas && metasTxt) L.push("\nMETAS (solo para quien tiene el módulo Metas):\n" + metasTxt);
  if (menus.carga && db?.cargas) L.push("\nÚltimas cargas de archivos: " + Object.entries(db.cargas).map(([t, c]) => `${t}: ${String(c.createdAt || "").slice(0, 10)}`).join("; "));
  return L.join("\n");
}
