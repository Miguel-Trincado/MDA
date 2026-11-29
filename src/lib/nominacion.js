// Datos de Nominación compartidos entre la planilla y el agente.
import { parseISO } from "./escrituracion";

export const DOCS = [
  { c: "Comprobante RUKAN", nom: "Comprobante de postulación y/o reserva (RUKAN) con firmas de receptor y postulante", req: 1 },
  { c: "Cert. subsidio", nom: "Copia Certificado de Subsidio (anverso y reverso) debidamente firmado", req: 0 },
  { c: "Decl. jurada", nom: "Declaración jurada de postulación (debidamente firmada)", req: 1 },
  { c: "Núcleo familiar", nom: "Declaración de núcleo familiar y de no propiedad habitacional (firmada)", req: 1 },
  { c: "Cédula postulante", nom: "Copia cédula de identidad por ambos lados del postulante", req: 1 },
  { c: "Cédula cónyuge / núcleo", nom: "Copia cédula por ambos lados del cónyuge o mayor de 18 años del núcleo", req: 0 },
  { c: "Perm. extranjería", nom: "SI CORRESPONDE: Certificado de permanencia definitiva (Depto. de Extranjería)", req: 0 },
  { c: "Perm. PDI", nom: "SI CORRESPONDE: Certificado de permanencia definitiva (PDI)", req: 0 },
  { c: "Info. Rukan", nom: "Información Persona Rukan", req: 1 },
];

export function est(raw, req) {
  const v = String(raw || "").trim();
  const u = v.toUpperCase();
  if (!v) return req ? { t: "pend", note: "Sin cargar" } : { t: "na", note: "" };
  if (/^N\/?A$/.test(u) || u === "NO APLICA") return { t: "na", note: "" };
  if (u === "OK" || u === "OK AMBOS") return { t: "ok", note: "" };
  if (u.startsWith("PENDIENTE")) return { t: "pend", note: v };
  if (u.includes("VENCI")) return { t: "venc", note: v };
  return { t: "obs", note: v };
}
export function info(r) {
  const ds = DOCS.map((d, i) => est(r.docs?.[i], d.req));
  const req = ds.filter((x) => x.t !== "na").length;
  const ok = ds.filter((x) => x.t === "ok" || x.t === "obs").length;
  const pend = ds.filter((x) => x.t === "pend" || x.t === "venc").length;
  const ren = String(r.estado || "").toUpperCase().includes("RENUNCIA");
  return { ds, req, ok, pend, pct: req ? Math.round((ok / req) * 100) : 100, comp: !pend && !ren, ren };
}

// Clientes guardados + promesados del Aval que aún no tienen carpeta (con su ejecutivo).
export function armarLista(filas, unidades) {
  const ej = new Map((unidades || []).map((u) => [u.rut, u.ejecutivo]));
  const base = (filas || []).map((r) => ({ ...r, docs: r.docs || {}, archivos: r.archivos || {}, ejecutivo: ej.get(r.rut) || "" }));
  const ruts = new Set(base.map((r) => r.rut));
  const nuevos = [];
  (unidades || []).forEach((u) => {
    if (!u.rut || ruts.has(u.rut)) return;
    ruts.add(u.rut);
    nuevos.push({ rut: u.rut, proyecto: u.proyecto, nombre: u.cliente, estado: "Promesada", docs: {}, archivos: {}, ejecutivo: u.ejecutivo || "", _nuevo: true });
  });
  return [...base, ...nuevos].map((r, i) => ({ ...r, n: r.n || base.length + i + 1 }));
}

const esNo = (v) => /^(no|n\/?a|pendiente|-|—)\b/i.test(String(v || "").trim());
export const esNominado = (r) => { const v = String(r.serv || "").trim(); return !!v && !esNo(v); };

// Estado de nominación de un cliente + lo que le falta.
export function evaluar(r, hoy) {
  const x = info(r);
  const faltan = [];
  x.ds.forEach((d, i) => { if (d.t === "pend" || d.t === "venc") faltan.push({ doc: DOCS[i].nom, corto: DOCS[i].c, motivo: d.t === "venc" ? (d.note && !/^vencid/i.test(d.note) ? `vencido: ${d.note}` : "vencido") : d.note && d.note !== "Sin cargar" ? d.note : "sin cargar", venc: d.t === "venc" }); });
  const obs = x.ds.map((d, i) => (d.t === "obs" ? `${DOCS[i].c}: ${d.note}` : "")).filter(Boolean);
  const cred = r.archivos?.c;
  let credito = r.credito ? "aprobado" : "sin aprobar";
  if (cred?.emision && hoy) {
    const rest = Math.round((new Date(parseISO(cred.emision).getTime() + 90 * 864e5) - hoy) / 864e5);
    if (rest < 0) credito = `aprobación vencida hace ${-rest} d`;
    else credito = `aprobado, vigente ${rest} d`;
  }
  const credOk = !!r.credito && !/vencida/.test(credito);
  if (!credOk && !x.ren) faltan.push({ doc: "Aprobación de crédito", corto: "Aprobación de crédito", motivo: /vencida/.test(credito) ? credito : "sin aprobar", venc: /vencida/.test(credito) });
  const nominado = esNominado(r);
  const estado = x.ren ? "renuncia" : nominado ? "nominado" : "por_nominar";
  return { x, faltan, obs, credito, credOk, nominado, estado };
}

// Filtra por ejecutivo (si el usuario tiene alcance acotado).
export function enAlcanceNom(lista, ejecutivo) {
  if (!ejecutivo) return lista;
  const e = ejecutivo.trim().toLowerCase();
  return lista.filter((r) => String(r.ejecutivo || "").trim().toLowerCase() === e);
}

export function resumen(lista, hoy) {
  const ev = lista.map((r) => ({ r, e: evaluar(r, hoy) }));
  const act = ev.filter((o) => o.e.estado !== "renuncia");
  return {
    ev,
    total: act.length,
    nominados: act.filter((o) => o.e.estado === "nominado"),
    porNominar: act.filter((o) => o.e.estado === "por_nominar"),
    conFaltantes: act.filter((o) => o.e.faltan.length),
    listos: act.filter((o) => o.e.estado === "por_nominar" && !o.e.faltan.length),
    renuncias: ev.filter((o) => o.e.estado === "renuncia"),
    credito: act.filter((o) => o.e.credOk),
  };
}

const nrm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const rutPlano = (t) => String(t || "").replace(/[^0-9kK]/g, "").toLowerCase();
export const RUT_RE = /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g;

// ---------- Búsqueda flexible (RUT parcial, nombre aproximado, varias palabras) ----------
const PARADAS = new Set("busca buscar buscame busque encuentra encuentrame dime dame muestra muestrame quiero necesito consulta consultar revisa revisar dato datos info informacion cliente clientes persona gente rut run nombre nombres apellido que cual cuales como cuando donde quien quienes para por con sin del los las una uno unos unas esta este estos estas tiene tienen tengo falta faltan faltante faltantes documento documentos docs nominacion nominado nominada nominados nominar pendiente pendientes estado carpeta credito subsidio sendero monte favor porfa hola gracias todo todos toda todas mas mis sus esto eso ese esa son hay estan esta ver todas".split(" "));
const lev1 = (a, b) => { // ¿distancia de edición <= 1?
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
};
const palabrasNombre = (r) => nrm(r.nombre).split(/[^a-zñ0-9]+/).filter(Boolean);
// Puntaje de una palabra contra el nombre: 3 exacta, 2 empieza/contiene, 1 parecida (1 letra de diferencia)
function puntajePalabra(w, toks) {
  let best = 0;
  for (const t of toks) {
    if (t === w) return 3;
    if (w.length >= 3 && (t.startsWith(w) || (t.length >= 4 && w.startsWith(t)))) best = Math.max(best, 2);
    else if (w.length >= 4 && t.includes(w)) best = Math.max(best, 2);
    else if (w.length >= 5 && t.length >= 4 && lev1(w, t)) best = Math.max(best, 1);
    else if (w.length >= 5 && t.length >= 5 && w.slice(0, 4) === t.slice(0, 4) && (t.startsWith(w.slice(0, -1)) || w.startsWith(t.slice(0, -1)))) best = Math.max(best, 1);
  }
  return best;
}
// Extrae de un texto libre: secuencias numéricas (posible RUT) y palabras de nombre.
export function terminosDe(texto) {
  const t = nrm(texto);
  const nums = [];
  for (const m of t.match(/\d[\d.\-]*[\dk]?|\d/g) || []) { const p = rutPlano(m); if (p.length >= 3) nums.push(p); }
  const palabras = (t.replace(/\d[\d.\-]*[\dk]?/g, " ").match(/[a-zñ]+/g) || []).filter((w) => w.length >= 3 && !PARADAS.has(w));
  return { nums: [...new Set(nums)], palabras: [...new Set(palabras)] };
}
// modo "todas": cada término debe coincidir (búsqueda del panel). modo "alguna": basta con alguno (chat).
export function buscarDifuso(lista, texto, modo = "alguna") {
  const { nums, palabras } = terminosDe(texto);
  if (!nums.length && !palabras.length) return [];
  const sc = lista.map((r) => {
    const rp = rutPlano(r.rut), cuerpo = rp.slice(0, -1);
    const toks = palabrasNombre(r);
    let puntos = 0, aciertos = 0;
    const total = nums.length + palabras.length;
    for (const n of nums) { if (cuerpo.startsWith(n) || cuerpo.includes(n) || rp.includes(n)) { puntos += 4 + Math.min(n.length, 8); aciertos++; } }
    for (const w of palabras) { const p = puntajePalabra(w, toks); if (p) { puntos += p; aciertos++; } }
    return { r, puntos, aciertos, total };
  }).filter((x) => x.aciertos > 0 && (modo === "alguna" || x.aciertos === x.total));
  sc.sort((a, b) => b.aciertos - a.aciertos || b.puntos - a.puntos || String(a.r.nombre).localeCompare(b.r.nombre));
  if (modo === "alguna" && sc.length) { const top = sc[0].aciertos; return sc.filter((x) => x.aciertos === top).map((x) => x.r); }
  return sc.map((x) => x.r);
}

// Panel: primero todas las palabras; si no hay nada, coincidencias parciales.
export function buscarClientes(lista, q) {
  const exacto = buscarDifuso(lista, q, "todas");
  return exacto.length ? { lista: exacto, parcial: false } : { lista: buscarDifuso(lista, q, "alguna"), parcial: true };
}

// Clientes mencionados dentro de una frase (por RUT completo o parcial, o por nombre aproximado) — para el chat.
export function encontrarEnTexto(lista, texto) {
  return buscarDifuso(lista, texto, "alguna");
}

// Alias para anonimizar a los clientes de Nominación ante el servicio de IA.
export const aliasNom = (r) => `Cliente_N${r.n}`;

const lineaFaltan = (e) => (e.faltan.length ? e.faltan.map((f) => `${f.corto} (${f.motivo})`).join(", ") : "nada");

// Texto para el agente. Lleva el nombre real, pero el navegador lo reemplaza por un alias antes de enviarlo (crearAnonimizador); el RUT no se incluye.
export function contextoNominacion({ lista, hoy, pregunta = "", ejecutivo = "" }) {
  const base = enAlcanceNom(lista, ejecutivo);
  if (!base.length) return "";
  const S = resumen(base, hoy);
  const L = [];
  L.push("NOMINACIÓN SERVIU (Sendero del Monte). Definiciones: NOMINADO = tiene fecha/registro en “Ingresado a SERVIU”; POR NOMINAR = cliente activo (sin renuncia) que aún no ingresa a SERVIU; los documentos exigidos son los 9 de la postulación (los que no aplican se omiten) más la aprobación de crédito (vigencia 90 días).");
  L.push(`Clientes activos: ${S.total} · nominados ${S.nominados.length} · por nominar ${S.porNominar.length} (listos para nominar, sin nada pendiente: ${S.listos.length}) · con documentos faltantes ${S.conFaltantes.length} · crédito aprobado vigente ${S.credito.length} · renuncias ${S.renuncias.length}.`);
  const porDoc = {};
  S.ev.filter((o) => o.e.estado !== "renuncia").forEach((o) => o.e.faltan.forEach((f) => { porDoc[f.corto] = (porDoc[f.corto] || 0) + 1; }));
  L.push("Documentos faltantes (clientes activos): " + (Object.entries(porDoc).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("; ") || "ninguno"));
  const hallados = encontrarEnTexto(base, pregunta);
  const foco = hallados.length === 1 ? hallados : [];
  // Si la pregunta no trata de esto, solo se envía el resumen (respuestas más rápidas).
  const tema = hallados.length > 0 || /nomin|serviu|postul|carpeta|rukan|document|falta|pendient|cliente|renunc|credito|cedula|declaraci|rut\b|listo|vencid|nominad|busca/.test(nrm(pregunta));
  if (!tema) return L.join("\n") + "\n(Detalle por cliente omitido: pregunta por nominación, por un cliente o por documentos faltantes para verlo.)";
  const detalle = (o) => `- ${o.r.nombre} · proyecto ${o.r.proyecto || "—"} · ${o.r.programa || "—"} · ${o.r.marca || "—"} · modelo ${o.r.modelo || "—"} · estado ${o.e.estado === "nominado" ? `NOMINADO (${o.r.serv})` : o.e.estado === "renuncia" ? "RENUNCIA" : "POR NOMINAR"} · crédito ${o.e.credito} · carpeta ${o.r.carpeta || "—"} ${o.r.obs2 || ""} · cartón ${o.r.carton || "—"} · ejecutivo ${o.r.ejecutivo || "—"} · FALTAN: ${lineaFaltan(o.e)}${o.e.obs.length ? ` · con observación: ${o.e.obs.join("; ")}` : ""}${o.r.observacion ? ` · obs: ${String(o.r.observacion).slice(0, 200)}` : ""}`;
  if (foco.length) L.push("\nCLIENTE(S) ENCONTRADO(S) POR NOMBRE O RUT (búsqueda flexible; el RUT o fragmento de la pregunta puede aparecer como [RUT] o como número, y corresponde a estos):\n" + foco.map((r) => detalle({ r, e: evaluar(r, hoy) })).join("\n"));
  else if (hallados.length) L.push(`\nCOINCIDENCIAS CON LA BÚSQUEDA (${hallados.length}${hallados.length > 40 ? "; se muestran 40" : ""}). Son varias: muéstralas al usuario como opciones (nombre, proyecto, programa, estado) y pregúntale cuál quiere revisar o por qué dato acotar (proyecto, apellido, parte del RUT):\n` + hallados.slice(0, 40).map((r) => { const e = evaluar(r, hoy); return `- ${r.nombre} · proyecto ${r.proyecto || "—"} · ${r.programa || "—"} · ${r.marca || "—"} · ${e.estado === "nominado" ? "nominado" : e.estado === "renuncia" ? "renuncia" : "por nominar"} · ${hallados.length <= 8 ? `FALTAN: ${lineaFaltan(e)}` : `faltan ${e.faltan.length} documentos`}`; }).join("\n"));
  // Búsqueda de un cliente concreto: no hace falta mandar el listado completo.
  if (hallados.length && !/pendient|todos|todas|lista|quienes|faltan|resumen|cuantos/.test(nrm(pregunta))) return L.join("\n");
  const linea = (o) => `- ${o.r.nombre} · ${o.e.estado === "nominado" ? "nominado" : "por nominar"} · crédito ${o.e.credito} · FALTAN: ${lineaFaltan(o.e)}`;
  const CAP = 120;
  const pend = S.porNominar.filter((o) => !foco.includes(o.r));
  L.push(`\nPOR NOMINAR (${S.porNominar.length}) — uno por línea${pend.length > CAP ? `; se muestran ${CAP}` : ""}:\n` + (pend.slice(0, CAP).map(linea).join("\n") || "(ninguno)"));
  L.push(`\nNOMINADOS (${S.nominados.length}): ` + (S.nominados.slice(0, 80).map((o) => o.r.nombre).join(", ") || "(ninguno)"));
  const rn = S.renuncias;
  if (rn.length) L.push(`RENUNCIAS (${rn.length}): ` + rn.slice(0, 40).map((o) => o.r.nombre).join(", "));
  return L.join("\n");
}
