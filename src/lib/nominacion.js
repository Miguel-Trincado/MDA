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

// Búsqueda por RUT (con o sin puntos/guion, completo o parcial) o por nombre (en cualquier orden).
export function buscarClientes(lista, q) {
  const t = nrm(q).trim();
  if (!t) return [];
  const rp = rutPlano(t);
  const soloRut = /^[0-9.\-kK ]+$/.test(t) && rp.length >= 4;
  const toks = t.split(/[^a-zñ0-9]+/).filter((s) => s.length > 1);
  return lista.filter((r) => {
    if (rp.length >= 4 && (soloRut || /\d{6}/.test(rp))) { if (rutPlano(r.rut).includes(rp)) return true; if (soloRut) return false; }
    const n = nrm(r.nombre);
    return toks.length > 0 && toks.every((k) => n.includes(k));
  });
}

// Clientes mencionados dentro de una frase (por RUT o por nombre) — para el chat.
export function encontrarEnTexto(lista, texto) {
  const ruts = new Set((String(texto || "").match(RUT_RE) || []).map(rutPlano));
  const t = nrm(texto);
  const out = [];
  for (const r of lista) {
    if (ruts.has(rutPlano(r.rut))) { out.push(r); continue; }
    const toks = nrm(r.nombre).split(/[^a-zñ0-9]+/).filter((s) => s.length > 3);
    if (!toks.length) continue;
    const hits = toks.filter((k) => new RegExp(`\\b${k}\\b`).test(t)).length;
    if (hits >= Math.min(2, toks.length)) out.push(r);
  }
  return out.slice(0, 5);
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
  const detalle = (o) => `- ${o.r.nombre} · ${o.r.programa || "—"} · ${o.r.marca || "—"} · estado ${o.e.estado === "nominado" ? `NOMINADO (${o.r.serv})` : o.e.estado === "renuncia" ? "RENUNCIA" : "POR NOMINAR"} · crédito ${o.e.credito} · carpeta ${o.r.carpeta || "—"} ${o.r.obs2 || ""} · cartón ${o.r.carton || "—"} · ejecutivo ${o.r.ejecutivo || "—"} · FALTAN: ${lineaFaltan(o.e)}${o.e.obs.length ? ` · con observación: ${o.e.obs.join("; ")}` : ""}${o.r.observacion ? ` · obs: ${String(o.r.observacion).slice(0, 200)}` : ""}`;
  const foco = encontrarEnTexto(base, pregunta);
  // Si la pregunta no trata de esto, solo se envía el resumen (respuestas más rápidas).
  const tema = foco.length > 0 || /nomin|serviu|postul|carpeta|rukan|document|falta|pendient|cliente|renunc|credito|cedula|declaraci|rut\b|listo|vencid|nominad/.test(nrm(pregunta));
  if (!tema) return L.join("\n") + "\n(Detalle por cliente omitido: pregunta por nominación, por un cliente o por documentos faltantes para verlo.)";
  if (foco.length) L.push("\nCLIENTE(S) CONSULTADO(S) POR NOMBRE O RUT EN LA PREGUNTA (el RUT de la pregunta aparece como [RUT]; corresponde a estos):\n" + foco.map((r) => detalle({ r, e: evaluar(r, hoy) })).join("\n"));
  const linea = (o) => `- ${o.r.nombre} · ${o.e.estado === "nominado" ? "nominado" : "por nominar"} · crédito ${o.e.credito} · FALTAN: ${lineaFaltan(o.e)}`;
  const CAP = 120;
  const pend = S.porNominar.filter((o) => !foco.includes(o.r));
  L.push(`\nPOR NOMINAR (${S.porNominar.length}) — uno por línea${pend.length > CAP ? `; se muestran ${CAP}` : ""}:\n` + (pend.slice(0, CAP).map(linea).join("\n") || "(ninguno)"));
  L.push(`\nNOMINADOS (${S.nominados.length}): ` + (S.nominados.slice(0, 80).map((o) => o.r.nombre).join(", ") || "(ninguno)"));
  const rn = S.renuncias;
  if (rn.length) L.push(`RENUNCIAS (${rn.length}): ` + rn.slice(0, 40).map((o) => o.r.nombre).join(", "));
  return L.join("\n");
}
