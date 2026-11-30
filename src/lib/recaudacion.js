// Proyección de recaudación (réplica de la hoja "PUERTO HORIZONTE" del informe de proyección).
//
// Todo se calcula desde LÍNEAS DE PLAN DE PAGO, una por cliente y tipo de financiamiento:
//   { opp, cliente, unidad, etapa (1|2), estado ("Escriturada"|"Promesada"|"Disponible"),
//     cartera ("sana"|"riesgo"|"noEscriturable"), tipo ("CHIP"|"SUBSIDIO"|"ENLACE"|"AHORRO"|"CONTADO"|"DISPONIBLE"),
//     monto (UF pactadas), pagado (UF recaudadas), fecha (ISO del pago proyectado), escritura (ISO) }
//
// Hoy esas líneas salen de simular(); cuando se conecten los datos reales basta con que una función
// (p. ej. desdeCuotasPago) devuelva el mismo formato y todo lo demás sigue igual.

export const TIPOS = ["CHIP", "SUBSIDIO", "ENLACE", "AHORRO", "CONTADO", "DISPONIBLE"];
export const TIPO_NOMBRE = { CHIP: "Crédito hipotecario (CHIP)", SUBSIDIO: "Subsidio", ENLACE: "Crédito enlace", AHORRO: "Ahorro", CONTADO: "Contado", DISPONIBLE: "Disponible (por vender)" };
export const ETAPAS = [1, 2];
export const MESES_VENTANA = 6;
const EPS = 0.0005;

const r3 = (n) => Math.round(n * 1000) / 1000;

/* ------------------------------ fechas ------------------------------ */
const pad = (n) => String(n).padStart(2, "0");
export const mesDe = (iso) => String(iso || "").slice(0, 7);
export function sumaMeses(mes, n) {
  const [y, m] = mes.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function sumaDias(iso, dias) {
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(y, m - 1, d + dias);
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
}
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const etiquetaMes = (mes) => { const [y, m] = mes.split("-").map(Number); return `${MESES[m - 1]}-${String(y).slice(2)}`; };

/* ------------------------------ simulación ------------------------------ */
function rng(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOMBRES = ["Camila", "Matías", "Javiera", "Felipe", "Constanza", "Sebastián", "Valentina", "Diego", "Francisca", "Nicolás", "Catalina", "Tomás", "Fernanda", "Ignacio", "Daniela", "Cristóbal", "Paula", "Benjamín", "Andrea", "Rodrigo", "Carolina", "Pablo", "Macarena", "Gonzalo", "Natalia", "Esteban", "Ximena", "Claudio", "Pamela", "Marcelo"];
const APELLIDOS = ["González", "Muñoz", "Rojas", "Díaz", "Pérez", "Soto", "Contreras", "Silva", "Martínez", "Sepúlveda", "Morales", "Rodríguez", "López", "Fuentes", "Hernández", "Torres", "Araya", "Flores", "Espinoza", "Valenzuela", "Castillo", "Tapia", "Reyes", "Gutiérrez", "Castro", "Pizarro", "Álvarez", "Vásquez", "Sanhueza", "Carrasco"];

// Tamaño del proyecto simulado: igual al informe de Puerto Horizonte (409 unidades, 2 etapas).
export const PROYECTO_SIM = {
  nombre: "PUERTO HORIZONTE",
  etapas: { 1: { prom: 120, disp: 18, escrituradas: 34 }, 2: { prom: 241, disp: 30, escrituradas: 0 } },
};

export function simular({ hoy, semilla = 2024 }) {
  const R = rng(semilla);
  const ent = (a, b) => Math.floor(a + R() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const mesHoy = mesDe(hoy);
  const L = [];
  let opp = 70000;

  for (const et of ETAPAS) {
    const cfg = PROYECTO_SIM.etapas[et];
    const total = cfg.prom + cfg.disp;
    for (let i = 0; i < total; i++) {
      opp++;
      const unidad = `E${et}-${String(101 + i).padStart(3, "0")}`;
      const precio = r3(1700 + R() * 1000);
      if (i >= cfg.prom) {
        // Disponible: se vende y escritura más adelante (3 a 10 meses).
        const f = sumaDias(`${sumaMeses(mesHoy, ent(3, 10))}-15`, ent(-10, 10));
        L.push({ opp, cliente: "Por vender", unidad, etapa: et, estado: "Disponible", cartera: "sana", tipo: "DISPONIBLE", monto: precio, pagado: 0, fecha: f, escritura: f });
        continue;
      }
      const escriturada = i < cfg.escrituradas;
      const cliente = `${pick(NOMBRES)} ${pick(APELLIDOS)} ${pick(APELLIDOS)}`;
      const u = R();
      const cartera = escriturada ? "sana" : u < 0.7 ? "sana" : u < 0.92 ? "riesgo" : "noEscriturable";
      // Fecha de escritura: las escrituradas ya pasaron; las promesadas se reparten en los próximos ~8 meses.
      const esc = escriturada
        ? sumaDias(hoy, -ent(20, 120))
        : sumaDias(`${sumaMeses(mesHoy, Math.floor(Math.pow(R(), 1.2) * 8))}-15`, ent(-14, 13));
      const escFutura = esc >= hoy;

      const contado = R() < 0.25 ? r3(precio * (0.1 + R() * 0.2)) : 0;
      const subsidioTotal = R() < 0.8 ? r3(500 + R() * 300) : 0;
      const ahorro = R() < 0.85 ? r3(60 + R() * 60) : 0;
      const enlace = subsidioTotal > 0 && R() < 0.7 ? 300 : 0;
      const subsidioNeto = r3(subsidioTotal - enlace);
      const chip = r3(Math.max(0, precio - contado - subsidioTotal - ahorro));

      const lineas = [
        ["CHIP", chip, sumaDias(esc, 10)],
        ["SUBSIDIO", subsidioNeto, sumaDias(esc, 75)],
        ["ENLACE", enlace, sumaDias(esc, 45)],
        ["AHORRO", ahorro, esc],
        ["CONTADO", contado, esc],
      ];
      for (const [tipo, monto, fecha] of lineas) {
        if (monto <= EPS) continue;
        // Escriturada: lo que ya venció según fecha se da por recaudado, salvo atrasos ocasionales.
        const pagado = !escFutura && fecha <= hoy && R() > 0.12 ? monto : 0;
        L.push({ opp, cliente, unidad, etapa: et, estado: escriturada ? "Escriturada" : "Promesada", cartera, tipo, monto, pagado, fecha, escritura: esc });
      }
    }
  }
  return L;
}

// Aquí se conectarán los datos reales (tabla cuotas_pago + Aval). Debe devolver el mismo formato que simular().
// export function desdeCuotasPago(cuotas, aval) { ... }

/* ------------------------------ cálculos ------------------------------ */
const pend = (l) => Math.max(0, r3(l.monto - l.pagado));
const cuenta = (l, conRiesgo) => l.cartera === "sana" || (conRiesgo && l.cartera === "riesgo");

// Una fila por cliente/unidad, con sus líneas.
export function clientesDe(lineas) {
  const m = new Map();
  for (const l of lineas) {
    if (!m.has(l.opp)) m.set(l.opp, { opp: l.opp, cliente: l.cliente, unidad: l.unidad, etapa: l.etapa, estado: l.estado, cartera: l.cartera, escritura: l.escritura, lineas: [], total: 0, pagado: 0 });
    const c = m.get(l.opp);
    c.lineas.push(l);
    c.total = r3(c.total + l.monto);
    c.pagado = r3(c.pagado + l.pagado);
  }
  return [...m.values()].sort((a, b) => a.unidad.localeCompare(b.unidad));
}

// "DETALLE PROYECTO": unidades y UF por estado.
export function detalleEstados(clientes) {
  const est = ["Escriturada", "Promesada", "Disponible"];
  const tot = clientes.length || 1;
  const filas = est.map((e) => {
    const cs = clientes.filter((c) => c.estado === e);
    return { estado: e === "Escriturada" ? "Escrituradas" : e === "Promesada" ? "Promesadas" : "Disponibles", unidades: cs.length, uf: r3(cs.reduce((s, c) => s + c.total, 0)), pct: cs.length / tot, porEtapa: Object.fromEntries(ETAPAS.map((et) => [et, cs.filter((c) => c.etapa === et).length])) };
  });
  const totales = { estado: "Totales", unidades: clientes.length, uf: r3(filas.reduce((s, f) => s + f.uf, 0)), pct: 1, porEtapa: Object.fromEntries(ETAPAS.map((et) => [et, clientes.filter((c) => c.etapa === et).length])) };
  return { filas, totales };
}

// "FINANCIAMIENTO": pactado, recaudado, diferencia por cobrar y proyección del mes en curso.
export function financiamiento(lineas, mesHoy, { conRiesgo = true } = {}) {
  const filas = TIPOS.map((tipo) => {
    const ls = lineas.filter((l) => l.tipo === tipo);
    const pactado = r3(ls.reduce((s, l) => s + l.monto, 0));
    const recaudado = r3(ls.reduce((s, l) => s + l.pagado, 0));
    const mes = r3(ls.filter((l) => cuenta(l, conRiesgo) && mesDe(l.fecha) === mesHoy).reduce((s, l) => s + pend(l), 0));
    return { tipo, pactado, recaudado, dif: r3(pactado - recaudado), mes };
  });
  const total = filas.reduce((a, f) => ({ tipo: "TOTAL", pactado: r3(a.pactado + f.pactado), recaudado: r3(a.recaudado + f.recaudado), dif: r3(a.dif + f.dif), mes: r3(a.mes + f.mes) }), { pactado: 0, recaudado: 0, dif: 0, mes: 0 });
  return { filas, total: { ...total, tipo: "TOTAL" } };
}

// "UNIDADES ESCRITURADAS POR RECAUDAR EN UF": tipo × mes, para una etapa (o todas si etapa = null).
// Columnas: atrasado (fecha anterior al primer mes y aún sin pagar), 6 meses, posterior.
export function matrizRecaudacion(lineas, { etapa = null, mesInicio, conRiesgo = true }) {
  const meses = Array.from({ length: MESES_VENTANA }, (_, i) => sumaMeses(mesInicio, i));
  const ult = meses[meses.length - 1];
  const celdas = (tipo) => {
    const o = { atrasado: 0, meses: meses.map(() => 0), despues: 0 };
    for (const l of lineas) {
      if (l.tipo !== tipo || (etapa && l.etapa !== etapa) || !cuenta(l, conRiesgo)) continue;
      const p = pend(l);
      if (p <= EPS) continue;
      const m = mesDe(l.fecha);
      if (m < mesInicio) o.atrasado += p;
      else if (m > ult) o.despues += p;
      else o.meses[meses.indexOf(m)] += p;
    }
    o.atrasado = r3(o.atrasado); o.despues = r3(o.despues); o.meses = o.meses.map(r3);
    o.total = r3(o.atrasado + o.despues + o.meses.reduce((s, x) => s + x, 0));
    return o;
  };
  const filas = TIPOS.map((tipo) => ({ tipo, ...celdas(tipo) }));
  const total = { tipo: "TOTAL", atrasado: r3(filas.reduce((s, f) => s + f.atrasado, 0)), despues: r3(filas.reduce((s, f) => s + f.despues, 0)), meses: meses.map((_, i) => r3(filas.reduce((s, f) => s + f.meses[i], 0))), total: r3(filas.reduce((s, f) => s + f.total, 0)) };
  return { meses, filas, total };
}

// "RESUMEN CRÉDITO ENLACE": préstamos enlace recuperados y por recuperar, por mes.
export function resumenEnlace(lineas, { mesInicio }) {
  const ls = lineas.filter((l) => l.tipo === "ENLACE");
  const recuperado = ls.filter((l) => l.pagado > EPS);
  const porRecuperar = ls.filter((l) => pend(l) > EPS);
  const meses = Array.from({ length: MESES_VENTANA }, (_, i) => sumaMeses(mesInicio, i));
  const porMes = meses.map((mes) => { const x = porRecuperar.filter((l) => mesDe(l.fecha) === mes); return { mes, unidades: new Set(x.map((l) => l.opp)).size, uf: r3(x.reduce((s, l) => s + pend(l), 0)) }; });
  const u = (a) => new Set(a.map((l) => l.opp)).size;
  return {
    recuperado: { unidades: u(recuperado), uf: r3(recuperado.reduce((s, l) => s + l.pagado, 0)) },
    porRecuperar: { unidades: u(porRecuperar), uf: r3(porRecuperar.reduce((s, l) => s + pend(l), 0)) },
    porMes,
  };
}

// "CARTERA SANA / EN RIESGO / NO ESCRITURABLE": unidades promesadas por situación.
export function resumenCartera(clientes) {
  const prom = clientes.filter((c) => c.estado === "Promesada");
  const g = (k) => { const cs = prom.filter((c) => c.cartera === k); return { unidades: cs.length, uf: r3(cs.reduce((s, c) => s + (c.total - c.pagado), 0)) }; };
  return { sana: g("sana"), riesgo: g("riesgo"), noEscriturable: g("noEscriturable") };
}

// Barras por mes (apiladas por tipo) para el gráfico.
export function serieMensual(matriz) {
  const cols = [["Atrasado", (f) => f.atrasado], ...matriz.meses.map((m, i) => [etiquetaMes(m), (f) => f.meses[i]]), ["Después", (f) => f.despues]];
  return cols.map(([nombre, get]) => ({ mes: nombre, ...Object.fromEntries(matriz.filas.filter((f) => f.tipo !== "DISPONIBLE" || get(f) > 0).map((f) => [f.tipo, get(f)])) }));
}

// Deuda del proyecto (valores de ejemplo del informe; se editan en pantalla).
export const DEUDA_DEFECTO = [
  { id: "banco", nom: "Deuda banco", total: 487445, mes: 0, ant: 0 },
  { id: "enlace", nom: "Otros financiamientos (crédito enlace / préstamos)", total: 119400, mes: 0, ant: 0 },
  { id: "kp", nom: "Deuda KP", total: 45000, mes: 0, ant: 0 },
  { id: "prov", nom: "Proveedores / constructora", total: 0, mes: 0, ant: 0 },
  { id: "capital", nom: "Capital aportado", total: 39165, mes: 0, ant: 0 },
];
