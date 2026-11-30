// Utilidades de la Agenda sala piloto (funciones puras).
export const ESTADOS = ["Agendada", "Confirmada", "Asistió", "No llegó", "Reprogramada"];

// Grilla de bloques de 30 min que se pueden habilitar (el panel de horarios elige cuáles están abiertos).
export const SLOTS = (() => { const a = []; for (let h = 8; h <= 20; h++) { a.push(`${String(h).padStart(2, "0")}:00`); if (h < 20) a.push(`${String(h).padStart(2, "0")}:30`); } return a; })();
export const rango = (desde, hasta) => SLOTS.filter((x) => x >= desde && x <= hasta);
export const DIAS_SEMANA = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];

// Configuración de horarios: bloques abiertos por día de la semana (0=domingo) y excepciones por fecha
// (una fecha con lista vacía = sala cerrada ese día). Además, `semanas` guarda horarios solo para una semana
// (clave = lunes ISO, valor = los 7 días). Prioridad: excepción por fecha > semana específica > horario habitual.
export const CONFIG_DEFECTO = {
  capacidad: 2,
  semana: { 1: rango("10:00", "18:00"), 2: rango("10:00", "18:00"), 3: rango("10:00", "18:00"), 4: rango("10:00", "18:00"), 5: rango("10:00", "18:00"), 6: rango("10:00", "14:00"), 0: [] },
  excepciones: {},
};
export function cfgAgenda(c) {
  const cap = Math.round(Number(c?.capacidad));
  return { capacidad: cap > 0 ? cap : CONFIG_DEFECTO.capacidad, semana: { ...CONFIG_DEFECTO.semana, ...(c?.semana || {}) }, semanas: { ...(c?.semanas || {}) }, excepciones: { ...(c?.excepciones || {}) } };
}
const pad = (n) => String(n).padStart(2, "0");
export const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const deIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const sumaDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return isoDe(d); };
export const lunesDe = (s) => sumaDias(s, -((deIso(s).getDay() + 6) % 7));
export const nombreDia = (s) => deIso(s).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const limpiaRut = (r) => String(r || "").replace(/[^0-9kK]/g, "").toUpperCase();
export function dvRut(n) { let s = 1, m = 0; for (; n; n = Math.floor(n / 10)) s = (s + (n % 10) * (9 - (m++ % 6))) % 11; return s ? String(s - 1) : "K"; }
export function formatoRut(r) {
  const c = limpiaRut(r);
  if (c.length < 2) return c;
  return `${c.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${c.slice(-1)}`;
}
export const rutValido = (r) => { const c = limpiaRut(r); return c.length >= 8 && dvRut(+c.slice(0, -1)) === c.slice(-1); };

export const ordenar = (lista) => [...lista].sort((a, b) => a.hora.localeCompare(b.hora) || a.nombre.localeCompare(b.nombre));
export const ocupados = (visitas, fecha, hora, exceptoId) => visitas.filter((v) => v.fecha === fecha && v.hora === hora && v.id !== exceptoId && v.estado !== "Reprogramada").length;

export function textoAgenda(fecha, lista) {
  return `${nombreDia(fecha)}\nAGENDA SALA PILOTO\n\n` + (lista.map((v) => `${v.hora} · ${v.nombre} · ${v.rut || "s/RUT"} · ${v.telefono || "s/tel."} · ${v.tipologia || "-"} · ${v.ejecutiva || "-"}${v.comentarios ? " · " + v.comentarios : ""}`).join("\n") || "Sin visitas");
}

export function slotsDelDia(cfg, fecha) {
  const ex = cfg.excepciones[fecha];
  if (Array.isArray(ex)) return [...ex].sort();
  const dow = deIso(fecha).getDay();
  const sem = cfg.semanas?.[lunesDe(fecha)];
  if (sem && Array.isArray(sem[dow])) return [...sem[dow]].sort();
  return [...(cfg.semana[dow] || [])].sort();
}
