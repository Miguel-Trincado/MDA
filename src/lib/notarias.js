// Directorio nacional de notarías, conservadores y archiveros (Excel "Notarias.xlsx" convertido a src/data/notarias.json
// con scripts/notarias_desde_excel.py). Se carga bajo demanda para no pesar en el arranque de la app.
let cache = null;
export async function cargarNotarias() {
  if (!cache) cache = import("../data/notarias.json").then((m) => m.default || m);
  return cache; // { regiones: [...], items: [...] }
}

export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9@.\s-]/g, " ").replace(/\s+/g, " ").trim();
export const textoFicha = (x) => norm([x.titulo, x.titular, x.dir, x.comuna, x.jur, x.region, x.reg, x.tel.join(" "), x.mail.join(" "), x.nota, x.tipos.join(" ")].join(" "));

// Búsqueda por INICIO de palabra, sin tildes ("alem" encuentra "Villa Alemana"; "queda" ya no calza con "Baquedano").
// Un número chico ("4", "4ta", "cuarta") se entiende como número de notaría y se compara con el número del título.
const ORD = { primera: 1, primer: 1, segunda: 2, tercera: 3, cuarta: 4, quinta: 5, sexta: 6, septima: 7, octava: 8, novena: 9, decima: 10 };
const ORD_RE = /^(\d{1,2})(ra|da|er|ma|ta|va|mo|vo|a|o)?$/;
const palabras = (t) => norm(t).split(" ").map((w) => w.replace(/\.+$/, "")).filter(Boolean);
function consulta(texto) {
  const pal = [], ord = [];
  for (const w of palabras(texto)) {
    if (ORD[w]) ord.push(ORD[w]);
    else if (ORD_RE.test(w)) ord.push(Number(ORD_RE.exec(w)[1]));
    else pal.push(w);
  }
  return { pal, ord };
}
const ordinalDe = (x) => { const m = /^(\d{1,2})/.exec(palabras(x.titulo)[0] || ""); return m ? Number(m[1]) : null; };
const pajar = (x) => x._h || (x._h = " " + palabras(textoFicha(x)).join(" "));
// Cuántos términos de la consulta cumple la ficha (palabras por inicio + número de notaría).
const aciertos = (x, q) => q.pal.filter((w) => pajar(x).includes(" " + w)).length + q.ord.filter((n) => ordinalDe(x) === n).length;
const total = (q) => q.pal.length + q.ord.length;

// Fichas que cumplen TODAS las palabras del texto, más los filtros de tipo / región / comuna.
export function filtrarNotarias(items, texto, { tipo = "todos", region = "", comuna = "" } = {}) {
  const q = consulta(texto);
  return items.filter((x) => {
    if (tipo !== "todos" && !x.tipos.includes(tipo)) return false;
    if (region && x.region !== region) return false;
    if (comuna && x.comuna !== comuna) return false;
    return !total(q) || aciertos(x, q) === total(q);
  });
}

/* ---------------------------- contexto para el agente ---------------------------- */
const PARADAS = new Set(("de del la el los las un una unos unas y o a en con por para que cual cuales cuanto donde dime dame dar busca buscar buscame necesito quiero favor " +
  "me mi mis te tu se su es esta estan hay tiene tienen como es son ver mostrar mostrame muestrame info informacion datos dato contacto numero telefono telefonos fono celular " +
  "correo correos mail email direccion direcciones ubicacion horario notaria notarias notario notarios conservador conservadores conservadora cbr archivero archiveros archivera " +
  "bienes raices comercio region comuna ciudad oficina oficio cerca todas todos todo lista listado les sus al lo si no pero mas menos sobre entre desde hasta hoy ahora " +
  "cliente escritura escrituras unidad unidades firma firmar queda quedan ubicada ubicado ubicadas esta estan quien quienes cuando vive atiende atienden abre abren").split(" "));

export const preguntaEsDeNotarias = (t) => /notar|conservador|\bcbr\b|archiver|archivera|archivero/i.test(String(t || ""));

const linea = (x) => {
  const bits = [`${x.titulo}${x.reg ? ` (${x.reg})` : ""}`, `titular: ${x.titular || "sin dato"}${x.interino ? " [interino]" : ""}`];
  if (x.dir) bits.push(`dirección: ${x.dir}`);
  if (x.tel.length) bits.push(`teléfono: ${x.tel.join(" / ")}`);
  if (x.mail.length) bits.push(`correo: ${x.mail.join(", ")}`);
  if (x.jur) bits.push(`jurisdicción: ${x.jur.length > 110 ? x.jur.slice(0, 110) + "…" : x.jur}`);
  if (x.nota) bits.push(`nota: ${x.nota}`);
  return "- " + bits.join(" · ");
};

// Sección de DATOS ACTUALES con las fichas que calzan con la pregunta ("" si la pregunta no es de notarías).
export function contextoNotarias(datos, pregunta, max = 25) {
  if (!datos || !preguntaEsDeNotarias(pregunta)) return "";
  const { items, regiones } = datos;
  const quiereNot = /notar/i.test(pregunta), quiereCons = /conserv|\bcbr\b/i.test(pregunta), quiereArch = /archiv/i.test(pregunta);
  const tipos = [quiereNot && "Notaría", quiereCons && "Conservador", quiereArch && "Archivero"].filter(Boolean);
  const q0 = consulta(pregunta);
  const q = { pal: q0.pal.filter((t) => !PARADAS.has(t) && t.length > 1), ord: q0.ord };
  const toks = [...q.pal, ...q.ord.map((n) => `N°${n}`)];
  const L = [`DIRECTORIO DE NOTARÍAS Y CONSERVADORES (directorio nacional cargado en la pestaña Notarías de Escrituración: ${items.length} fichas — ${items.filter((x) => x.tipos.includes("Notaría")).length} notarías, ${items.filter((x) => x.tipos.includes("Conservador")).length} conservadores, ${items.filter((x) => x.tipos.includes("Archivero")).length} archiveros). Son datos del Excel entregado; si el dato es crítico, recomienda confirmar con la oficina.`];
  let sel = items.filter((x) => (!tipos.length || x.tipos.some((t) => tipos.includes(t)) || !x.tipos.length));
  if (toks.length) {
    // 1) todas las palabras; 2) si no hay nada, las que calzan con la mayoría de las palabras.
    const pts = sel.map((x) => [x, aciertos(x, q)]);
    let ok = pts.filter(([, n]) => n === total(q)).map(([x]) => x);
    let parcial = false;
    if (!ok.length && total(q) > 1) { const mejor = Math.max(...pts.map(([, n]) => n)); if (mejor >= Math.ceil(total(q) / 2) && mejor > 0) { ok = pts.filter(([, n]) => n === mejor).map(([x]) => x); parcial = true; } }
    if (!ok.length) { L.push(`COINCIDENCIAS para "${toks.join(" ")}": ninguna ficha del directorio. Dilo y sugiere revisar la ortografía o buscar por comuna/región en la pestaña Notarías.`); return L.join("\n"); }
    L.push(`COINCIDENCIAS para "${toks.join(" ")}"${parcial ? " (aproximadas: no calzan todas las palabras)" : ""}: ${ok.length}${ok.length > max ? ` (se muestran ${max}; pide acotar por comuna o nombre)` : ""}`);
    L.push(...ok.slice(0, max).map(linea));
  } else {
    const porReg = regiones.map((r) => `${r}: ${sel.filter((x) => x.region === r).length}`).join("; ");
    L.push(`No se indicó comuna, ciudad ni nombre. Fichas por región: ${porReg}. Pide al usuario la comuna, ciudad o nombre para darle los datos exactos.`);
  }
  return L.join("\n");
}
