// Pendientes por usuario y contexto para el agente de Escrituración.
// Todo se calcula en el navegador con los mismos datos que ve el usuario.
import { contextoSistema } from "./contextoSistema";
import { contextoNominacion, enAlcanceNom, resumen } from "./nominacion";
import { ETAPAS, estadoDoc, estadoFecha, quien, fmtLarga, fmtCorta, diasCorridos } from "./escrituracion";

const ETAPA_DOC = { 2: 2, 3: 2, 4: 1, 5: 3 }; // id de documento por unidad -> etapa (índice) desde la que se exige
const SEV = { bad: 0, warn: 1, pend: 2, ok: 3 };

// Devuelve { suyos, terceros, proyecto } ordenados por gravedad.
// ejecutivo: nombre del ejecutivo cuyos casos se miran ("" = todos).
export function pendientes({ filas, cfg, hoy, proyecto, ejecutivo, nomin = [] }) {
  const suyos = [];
  const terceros = [];
  const norm = (s) => String(s || "").trim().toLowerCase();
  for (const { c, k } of filas) {
    if (ejecutivo && norm(c.ejecutivo) !== norm(ejecutivo)) continue;
    const base = { clave: c.clave, unidad: c.unidad || c.clave, cliente: c.cliente, ejecutivo: c.ejecutivo || "Sin asignar" };
    if (k.estado !== "done") {
      const [rol, nom] = quien(k.actual, c, cfg);
      const sev = k.estado === "bad" ? "bad" : k.estado === "warn" ? "warn" : "ok";
      const it = { ...base, sev, tipo: "paso", texto: `${ETAPAS[k.actual.e][0]} · paso ${k.actual.n}: ${k.actual.nom}`, detalle: `${k.dias}/${k.sla} d · vence ${fmtCorta(k.venc)}`, quien: `${nom} (${rol})` };
      (k.actual.resp === "MDA" ? suyos : terceros).push(it);
    }
    cfg.docs.filter((d) => !d.proy).forEach((d) => {
      const e = estadoDoc(d, c.datos.docs?.[d.id], cfg, hoy);
      if (e.est === "bad") suyos.push({ ...base, sev: "bad", tipo: "doc", texto: `${d.nom} vencido`, detalle: `venció hace ${-e.rest} d`, quien: "Ejecutivo" });
      else if (e.est === "warn") suyos.push({ ...base, sev: "warn", tipo: "doc", texto: `${d.nom} por vencer`, detalle: `vence en ${e.rest} d`, quien: "Ejecutivo" });
      else if (e.est === "pend" && k.estado !== "done" && k.actual.e >= ETAPA_DOC[d.id]) suyos.push({ ...base, sev: "pend", tipo: "doc", texto: `${d.nom}: sin cargar`, detalle: "ya corresponde tenerlo", quien: "Ejecutivo" });
    });
    cfg.fechas.forEach((f) => {
      const e = estadoFecha(f, hoy);
      if (e.d && k.estado !== "done" && k.fin > e.d) suyos.push({ ...base, sev: "bad", tipo: "fecha", texto: `Proyección posterior a “${f.nom}”`, detalle: `término proyectado ${fmtLarga(k.fin)} vs límite ${fmtLarga(e.d)}`, quien: "Ejecutivo" });
    });
  }
  const proy = [];
  cfg.fechas.forEach((f) => {
    const e = estadoFecha(f, hoy);
    if (!e.d) proy.push({ sev: "pend", texto: `${f.nom}: sin fecha definida`, detalle: "se define en Configurar SLA" });
    else if (e.est !== "ok") proy.push({ sev: e.est, texto: f.nom, detalle: e.rest < 0 ? `venció hace ${-e.rest} d` : `vence en ${e.rest} d (${fmtLarga(e.d)})` });
  });
  cfg.docs.filter((d) => d.proy).forEach((d) => {
    const e = estadoDoc(d, proyecto.datos.docs?.[d.id], cfg, hoy);
    if (e.est === "bad") proy.push({ sev: "bad", texto: `${d.nom} (proyecto) vencido`, detalle: `venció hace ${-e.rest} d` });
    else if (e.est === "warn") proy.push({ sev: "warn", texto: `${d.nom} (proyecto) por vencer`, detalle: `vence en ${e.rest} d` });
    else if (e.est === "pend") proy.push({ sev: "pend", texto: `${d.nom} (proyecto): sin cargar`, detalle: "" });
  });
  const ord = (a, b) => SEV[a.sev] - SEV[b.sev];
  const S = resumen(enAlcanceNom(nomin, ejecutivo), hoy);
  const nominacion = S.conFaltantes.filter((o) => o.e.estado === "por_nominar").map((o) => ({ sev: o.e.faltan.some((f) => f.venc) ? "bad" : "pend", texto: `${o.r.nombre} · ${o.r.rut}`, detalle: `Faltan: ${o.e.faltan.map((f) => `${f.corto} (${f.motivo})`).join(", ")}` })).sort(ord);
  return { suyos: suyos.sort(ord), terceros: terceros.sort(ord), proyecto: proy.sort(ord), nominacion, nomResumen: { total: S.total, nominados: S.nominados.length, porNominar: S.porNominar.length, listos: S.listos.length } };
}

const MAX_UNIDADES = 60;
const nrm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function unidadesParaContexto(enAlcance, pregunta) {
  const q = nrm(pregunta);
  const orden = { bad: 0, warn: 1, ok: 2, done: 3 };
  const foco = q ? enAlcance.filter(({ c }) => (c.unidad && q.includes(nrm(c.unidad))) || (c.cliente && c.cliente.length > 3 && q.includes(nrm(c.cliente)))) : [];
  const resto = [...enAlcance].sort((a, b) => (orden[a.k.estado] ?? 2) - (orden[b.k.estado] ?? 2)).filter((x) => !foco.includes(x));
  return [...foco, ...resto].slice(0, MAX_UNIDADES);
}

// Texto compacto con los datos que el agente puede usar (ya filtrado para el usuario).
export function contextoAgente({ filas, cfg, hoy, proyecto, ejecutivo, usuario, pregunta = "", nomin = [], crm = null }) {
  const p = pendientes({ filas, cfg, hoy, proyecto, ejecutivo });
  const L = [];
  L.push(`Fecha de hoy: ${fmtLarga(hoy)}. Usuario: ${usuario}. Alcance: ${ejecutivo ? `unidades del ejecutivo ${ejecutivo}` : "todas las unidades del proyecto"}.`);
  L.push(`SLA en días ${cfg.habiles ? "hábiles" : "corridos"}; aviso "por vencer" ${cfg.aviso} d antes; aviso de documentos ${cfg.docAviso} d.`);
  L.push("SLA y responsable configurados por paso: " + cfg.pasos.filter((s) => !s.cond || true).map((s) => `${ETAPAS[s.e][0]}.${s.n} ${s.resp}/${s.sla}d`).join("; "));
  L.push("Vigencia de documentos (días corridos): " + cfg.docs.map((d) => `${d.nom}: ${d.dias ?? "sin vencimiento"}`).join("; "));
  const enAlcance = filas.filter(({ c }) => !ejecutivo || String(c.ejecutivo || "").trim().toLowerCase() === ejecutivo.trim().toLowerCase());
  const cuenta = (e) => enAlcance.filter((f) => f.k.estado === e).length;
  L.push(`Unidades en seguimiento: ${enAlcance.length} (en plazo ${cuenta("ok")}, por vencer ${cuenta("warn")}, vencidas ${cuenta("bad")}, terminadas ${cuenta("done")}).`);
  const fmt = (x) => `- [${x.sev === "bad" ? "VENCIDO" : x.sev === "warn" ? "POR VENCER" : x.sev === "pend" ? "PENDIENTE" : "EN PLAZO"}] Unidad ${x.unidad} · ${x.cliente} · ej. ${x.ejecutivo} · ${x.texto} · ${x.detalle} · responsable ${x.quien}`;
  L.push("\nLE TOCA AL EJECUTIVO (responsable MDA / documentos):\n" + (p.suyos.slice(0, 50).map(fmt).join("\n") || "(nada)"));
  L.push("\nEN ESPERA DE TERCEROS (banco, cliente, notaría, CBR, etc.):\n" + (p.terceros.slice(0, 50).map(fmt).join("\n") || "(nada)"));
  L.push("\nPROYECTO (aplica a todos):\n" + (p.proyecto.map((x) => `- [${x.sev}] ${x.texto} ${x.detalle}`).join("\n") || "(sin alertas)"));
  L.push("\nFechas límite del proyecto: " + cfg.fechas.map((f) => `${f.nom}: ${f.f || "sin fecha"}`).join("; "));
  L.push(`\nUNIDADES (una línea por unidad; se muestran ${Math.min(enAlcance.length, MAX_UNIDADES)} de ${enAlcance.length}, priorizando vencidas, por vencer y las que menciona la pregunta; si piden otra, que indiquen su código de unidad):\n` + unidadesParaContexto(enAlcance, pregunta).map(({ c, k }) => {
    const hechos = k.pasos.filter((x) => x.fin).map((x) => `${ETAPAS[x.s.e][0]}.${x.s.n}:${fmtCorta(x.fin)}`).join(",");
    const docs = cfg.docs.filter((d) => !d.proy).map((d) => { const e = estadoDoc(d, c.datos.docs?.[d.id], cfg, hoy); return `${d.nom}=${e.est === "pend" ? "sin cargar" : e.venc ? (e.rest < 0 ? "vencido" : `vigente ${e.rest}d`) : "cargado"}`; }).join("; ");
    return `- ${c.unidad || c.clave} · ${c.cliente} · RUT ${c.rut || "—"} · ej. ${c.ejecutivo || "—"} · banco ${c.banco || "por definir"} · modalidad ${({ hipotecario: "crédito hipotecario sin subsidio", contado: "contado" })[c.datos.modalidad] || "subsidio DS19 con crédito hipotecario"} · ${k.estado === "done" ? "TERMINADA" : `etapa ${ETAPAS[k.etapa][0]}, paso actual ${k.actual.n} ${k.actual.nom} (${k.dias}/${k.sla} d, ${k.estado})`} · inicio ${c.datos.inicio || "—"} · reparos CBR ${c.datos.rep ? "sí" : "no"} · pasos terminados [${hechos}] · docs ${docs}`;
  }).join("\n"));
  L.push("Bancos configurados: " + cfg.bancos.join(", "));
  const nom = contextoNominacion({ lista: nomin, hoy, pregunta, ejecutivo });
  if (nom) L.push("\n" + nom);
  if (crm) L.push("\n" + contextoSistema({ db: crm.db, menus: crm.menus, hoy, pregunta, ejecutivo, metasTxt: crm.metasTxt }));
  return L.join("\n");
}

export { diasCorridos };

// ---------- Revisión de una unidad SIN IA ----------
const paso = (k, e, n) => k.pasos.find((p) => p.s.e === e && p.s.n === n);
export function revisarUnidad({ c, k, cfg, hoy, proyecto }) {
  const docsU = cfg.docs.map((doc) => estadoDoc(doc, (doc.proy ? proyecto.datos : c.datos).docs?.[doc.id], cfg, hoy));
  const okDoc = (ids) => ids.every((i) => docsU[i].est === "ok");
  const detDoc = (ids) => ids.map((i) => `${docsU[i].nom}: ${docsU[i].est === "pend" ? "sin cargar" : docsU[i].venc ? (docsU[i].rest < 0 ? `vencido hace ${-docsU[i].rest} d` : `vigente ${docsU[i].rest} d`) : "cargado"}`).join(" · ");
  const hecho = (e, n) => !!paso(k, e, n)?.fin;
  const controlPrevio = GATE_ITEMS.map(([t, ids, pasos]) => {
    const ok = ids ? okDoc(ids) : pasos.every(([e, n]) => hecho(e, n));
    const det = ids ? detDoc(ids) : pasos.map(([e, n]) => { const p = paso(k, e, n); return `${p?.s.nom || ""}: ${p?.fin ? "listo" : "pendiente"}`; }).join(" · ");
    return { t, ok, det };
  });
  const e5 = k.pasos.filter((p) => p.s.e === 4).map((p) => ({ n: p.s.n, nom: p.s.nom, resp: quien(p.s, c, cfg).join(": "), fin: p.fin, est: p.est }));
  const fechas = cfg.fechas.map((f) => { const e = estadoFecha(f, hoy); return { nom: f.nom, d: e.d, rest: e.rest, est: e.est, holgura: e.d ? diasCorridos(k.fin, e.d) : null }; });
  const faltantes = [];
  docsU.filter((d) => !d.proy).forEach((d) => { if (d.est !== "ok") faltantes.push(`${d.nom}: ${d.est === "pend" ? "sin cargar" : d.est === "bad" ? "vencido" : "por vencer"}`); });
  if (!c.banco) faltantes.push("Banco aprobado: por definir");
  if (!c.ejecutivo) faltantes.push("Ejecutivo: sin asignar");
  return { controlPrevio, listoNotaria: controlPrevio.every((x) => x.ok), e5, fechas, faltantes };
}
const GATE_ITEMS = [
  ["Tasación realizada y aceptada por el banco", [3], null],
  ["Títulos de dominio y GP vigentes (proyecto)", [0, 1], null],
  ["Contribuciones al día", [2], null],
  ["Borrador revisado y validado", [5], null],
  ["Observaciones documentales, legales y de cláusulas resueltas", null, [[2, 19], [3, 24]]],
  ["Aprobación bancaria vigente", [4], null],
];

// ---------- Anonimización para el servicio de IA ----------
// Los nombres de clientes, RUT, teléfonos y correos nunca salen del navegador: se reemplazan por alias
// (Cliente_A1) al enviar y se vuelven a poner al mostrar la respuesta. Los nombres se buscan palabra por
// palabra (sin distinguir mayúsculas ni tildes), así funciona aun con miles de clientes.
const sinTilde = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const TOKENS = /[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu;
export function crearAnonimizador(filas, extras = []) {
  const usados = new Set();
  const lista = []; // [nombre, alias]
  const vistos = new Set();
  const agregar = (nombre, alias) => {
    const n = String(nombre || "").trim();
    if (n.length < 4 || vistos.has(sinTilde(n))) return;
    vistos.add(sinTilde(n));
    let a = alias;
    while (usados.has(a)) a += "x";
    usados.add(a);
    lista.push([n, a]);
  };
  for (const { c } of filas) agregar(c.cliente, `Cliente_${String(c.unidad || c.clave).replace(/[^A-Za-z0-9]/g, "")}`);
  for (const r of extras) agregar(r.nombre, r.alias || `Cliente_N${r.n}`);
  const porPrimera = new Map(); // primera palabra -> [{ pal: [..], alias }] (más largos primero)
  for (const [n, alias] of lista) {
    const pal = sinTilde(n).match(/[\p{L}\p{N}]+/gu) || [];
    if (!pal.length) continue;
    (porPrimera.get(pal[0]) || porPrimera.set(pal[0], []).get(pal[0])).push({ pal, alias });
  }
  for (const v of porPrimera.values()) v.sort((a, b) => b.pal.length - a.pal.length);
  const porAlias = new Map(lista.map(([n, a]) => [a, n]));
  const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g;
  const MAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
  const FONO = /(\+?56\s?)?\b9[\s-]?\d{4}[\s-]?\d{4}\b/g;
  return {
    anon: (t) => {
      const base = String(t || "").replace(MAIL, "[correo]").replace(RUT, "[RUT]").replace(FONO, "[teléfono]");
      if (!porPrimera.size) return base;
      const tk = base.match(TOKENS) || [];
      let out = "";
      for (let i = 0; i < tk.length; i++) {
        const cands = /^[\p{L}\p{N}]/u.test(tk[i]) ? porPrimera.get(sinTilde(tk[i])) : null;
        let hit = null;
        if (cands) {
          for (const c of cands) {
            let j = i, k = 0;
            for (; k < c.pal.length; k++, j += 2) {
              if (k > 0 && !/^\s+$/.test(tk[j - 1] || "x")) break;
              if (sinTilde(tk[j]) !== c.pal[k]) break;
            }
            if (k === c.pal.length) { hit = { c, fin: j - 2 }; break; }
          }
        }
        if (hit) { out += hit.c.alias; i = hit.fin; } else out += tk[i];
      }
      return out;
    },
    real: (t) => String(t || "").replace(/Cliente_[A-Za-z0-9]+/g, (m) => porAlias.get(m) || m),
  };
}
