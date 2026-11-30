// Almacén de la demo: los datos de ejemplo (clientes ficticios) viven en la app y los cambios que haga
// cada visitante se guardan solo en SU navegador (localStorage). Las fechas se corren al día de hoy para que
// los vencimientos y atrasos se vean siempre vigentes.
const KEY = "demo_plataforma_v1";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dia = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function corrida(s, dias) { const d = new Date((dia(s) + dias) * 86400000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; }
function desplazar(v, dias) {
  if (!dias) return v;
  if (typeof v === "string") return ISO.test(v) ? corrida(v, dias) : v;
  if (Array.isArray(v)) return v.map((x) => desplazar(x, dias));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, desplazar(x, dias)]));
  return v;
}

let estado = null;
const archivos = new Map(); // documentos subidos en esta sesión
let cargando = null;

async function cargar() {
  if (estado) return estado;
  if (!cargando) cargando = (async () => {
    const base = (await import("./datos.json")).default;
    let guardado = null;
    try { guardado = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* sin storage */ }
    const hoy = hoyISO();
    if (guardado && guardado.v === 1 && guardado.estado) {
      estado = desplazar(guardado.estado, dia(hoy) - dia(guardado.base));
    } else {
      const { gen, ...resto } = JSON.parse(JSON.stringify(base));
      estado = { ...desplazar(resto, dia(hoy) - dia(gen)), config: {} };
    }
    persistir();
    return estado;
  })();
  return cargando;
}
function persistir() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, base: hoyISO(), estado })); } catch { /* sin storage */ } }

export async function avalDemo() { return (await cargar()).aval; }
export async function leerEscrituracion() { const e = await cargar(); return { config: e.config || {}, casos: e.casos }; }
export async function guardarConfig(c) { const e = await cargar(); e.config = c; persistir(); }
export async function guardarCaso(row) {
  const e = await cargar();
  const i = e.casos.findIndex((x) => x.clave === row.clave);
  const nuevo = { ...(i >= 0 ? e.casos[i] : {}), ...row };
  delete nuevo.updated_at; delete nuevo.updated_by;
  if (i >= 0) e.casos[i] = nuevo; else e.casos.push(nuevo);
  persistir();
}
export async function leerNominacion() { return [...(await cargar()).nominacion].sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9)); }
export async function guardarNominacionFilas(rows) {
  const e = await cargar();
  for (const r of rows) {
    const { updated_at, ...limpio } = r; // eslint-disable-line no-unused-vars
    const i = e.nominacion.findIndex((x) => x.rut === limpio.rut);
    if (i >= 0) e.nominacion[i] = { ...e.nominacion[i], ...limpio }; else e.nominacion.push(limpio);
  }
  persistir();
}
export async function reiniciarDemo() { try { localStorage.removeItem(KEY); } catch { /* sin storage */ } estado = null; cargando = null; archivos.clear(); }

/* Documentos: los subidos se guardan en memoria; los de ejemplo se descargan como un PDF de muestra. */
export function subirArchivo(path, file) { archivos.set(path, file); }
function pdfMuestra(nombre) {
  const t = String(nombre || "documento").replace(/[()\\]/g, " ");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const flujo = `BT /F1 20 Tf 60 760 Td (Documento de ejemplo) Tj 0 -30 Td /F1 12 Tf (${t}) Tj 0 -24 Td (Archivo de demostracion: no corresponde a un documento real.) Tj ET`;
  objs[3] = `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`;
  let out = "%PDF-1.4\n"; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: "application/pdf" });
}
export function leerArchivo(path) { return archivos.get(path) || pdfMuestra(String(path).split("/").pop()); }
