// Descargas de la Agenda sala piloto: Excel (.xlsx) y PDF con las visitas de una semana o un mes.
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import { deIso, sumaDias, ordenar } from "./agendaSala";

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const dmy = (iso) => iso.split("-").reverse().join("-");
const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

// Rango de fechas de un período alrededor de una fecha: semana (lunes a domingo) o mes completo.
export function rangoPeriodo(fecha, periodo) {
  if (periodo === "mes") {
    const [y, m] = fecha.split("-").map(Number);
    const ult = new Date(y, m, 0).getDate();
    const mm = String(m).padStart(2, "0");
    return { desde: `${y}-${mm}-01`, hasta: `${y}-${mm}-${String(ult).padStart(2, "0")}`, etiqueta: new Date(y, m - 1, 1).toLocaleDateString("es-CL", { month: "long", year: "numeric" }), archivo: `${y}-${mm}` };
  }
  const desde = sumaDias(fecha, -((deIso(fecha).getDay() + 6) % 7));
  const hasta = sumaDias(desde, 6);
  return { desde, hasta, etiqueta: `Semana del ${dmy(desde)} al ${dmy(hasta)}`, archivo: `semana_${desde}` };
}

const porFechaHora = (lista) => [...lista].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora) || a.nombre.localeCompare(b.nombre));
const cuentaPor = (lista, f) => { const m = new Map(); lista.forEach((v) => m.set(f(v) || "—", (m.get(f(v) || "—") || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); };

/* ------------------------------- Excel ------------------------------- */
export function exportarAgendaExcel({ visitas, rango, filtroTxt }) {
  const lista = porFechaHora(visitas);
  const wb = XLSX.utils.book_new();
  const filas = lista.map((v) => ({ Fecha: dmy(v.fecha), Día: DIAS[deIso(v.fecha).getDay()], Hora: v.hora, "Nombre cliente": v.nombre, RUT: v.rut || "", Teléfono: v.telefono || "", Correo: v.correo || "", "Tipología a visitar": v.tipologia || "", Ejecutiva: v.ejecutiva || "", Comentarios: v.comentarios || "", Estado: v.estado }));
  const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ Fecha: "Sin visitas en el período" }]);
  ws["!cols"] = [11, 11, 7, 28, 13, 16, 28, 16, 22, 40, 13].map((w) => ({ wch: w }));
  ws["!autofilter"] = { ref: `A1:K${Math.max(filas.length, 1) + 1}` };
  ws["!freeze"] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(wb, ws, "Visitas");

  const resumen = [
    ["AGENDA SALA PILOTO"], [rango.etiqueta], [filtroTxt || "Todas las ejecutivas"], [`Total de visitas: ${lista.length}`], [],
    ["Por estado", "Visitas"], ...cuentaPor(lista, (v) => v.estado), [],
    ["Por ejecutiva", "Visitas"], ...cuentaPor(lista, (v) => v.ejecutiva), [],
    ["Por tipología", "Visitas"], ...cuentaPor(lista, (v) => v.tipologia), [],
    ["Por día", "Visitas"], ...cuentaPor(lista, (v) => `${DIAS[deIso(v.fecha).getDay()]} ${dmy(v.fecha)}`).sort((a, b) => a[0].split(" ")[1].split("-").reverse().join("").localeCompare(b[0].split(" ")[1].split("-").reverse().join(""))),
  ];
  const wr = XLSX.utils.aoa_to_sheet(resumen);
  wr["!cols"] = [{ wch: 34 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, wr, "Resumen");
  XLSX.writeFile(wb, `Agenda_sala_piloto_${rango.archivo}.xlsx`);
}

/* --------------------------------- PDF --------------------------------- */
export function exportarAgendaPdf({ visitas, rango, filtroTxt }) {
  const lista = porFechaHora(visitas);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 12, RH = 6;
  const AZUL = [30, 90, 168], OSCURO = [19, 35, 74];
  let y = M;

  const cols = [{ h: "Hora", w: 14 }, { h: "Nombre cliente", w: 42 }, { h: "RUT", w: 25 }, { h: "Teléfono", w: 27 }, { h: "Correo", w: 42 }, { h: "Tipología", w: 17 }, { h: "Ejecutiva", w: 34 }, { h: "Comentarios", w: 52 }, { h: "Estado", w: 20 }];
  const clip = (txt, w) => { let s = String(txt ?? ""); if (doc.getTextWidth(s) <= w - 2) return s; while (s.length > 1 && doc.getTextWidth(s + "…") > w - 2) s = s.slice(0, -1); return s + "…"; };
  const total = cols.reduce((a, c) => a + c.w, 0);
  const cabecera = () => {
    doc.setFillColor(...AZUL); doc.rect(M, y, total, RH, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(255, 255, 255);
    let x = M; for (const c of cols) { doc.text(c.h, x + 1.5, y + 4.1); x += c.w; }
    y += RH;
  };

  doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...OSCURO);
  doc.text("Agenda sala piloto", M, y + 5); y += 8;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(90, 98, 120);
  const et = rango.etiqueta.charAt(0).toUpperCase() + rango.etiqueta.slice(1);
  doc.text(`${et}  ·  ${filtroTxt || "Todas las ejecutivas"}  ·  ${lista.length} visita${lista.length === 1 ? "" : "s"}`, M, y + 3); y += 8;

  // Resumen compacto
  const r = (t, arr) => `${t}: ${arr.map(([k, n]) => `${k} ${n}`).join(" · ") || "—"}`;
  doc.setFontSize(8.5); doc.setTextColor(...OSCURO);
  for (const t of [r("Por estado", cuentaPor(lista, (v) => v.estado)), r("Por ejecutiva", cuentaPor(lista, (v) => v.ejecutiva)), r("Por tipología", cuentaPor(lista, (v) => v.tipologia))]) {
    const partes = doc.splitTextToSize(t, W - 2 * M);
    doc.text(partes, M, y + 3); y += 4.2 * partes.length;
  }
  y += 3;

  if (!lista.length) { doc.setFontSize(11); doc.setTextColor(120, 128, 154); doc.text("No hay visitas agendadas en este período.", M, y + 6); }

  const fechas = [...new Set(lista.map((v) => v.fecha))];
  for (const f of fechas) {
    const delDia = ordenar(lista.filter((v) => v.fecha === f));
    if (y > H - M - 3 * RH) { doc.addPage(); y = M; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(...OSCURO);
    doc.text(`${DIAS[deIso(f).getDay()]} ${dmy(f)}  ·  ${delDia.length} visita${delDia.length === 1 ? "" : "s"}`, M, y + 4); y += 6;
    cabecera();
    delDia.forEach((v, i) => {
      if (y > H - M - RH) { doc.addPage(); y = M; cabecera(); }
      if (i % 2) { doc.setFillColor(247, 249, 253); doc.rect(M, y, total, RH, "F"); }
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...OSCURO);
      const vals = [v.hora, v.nombre, v.rut, v.telefono, v.correo, v.tipologia, v.ejecutiva, v.comentarios, v.estado];
      let x = M; cols.forEach((c, k) => { doc.text(clip(vals[k], c.w), x + 1.5, y + 4.1); x += c.w; });
      y += RH;
    });
    y += 4;
  }
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(150, 156, 175); doc.text(`Página ${p} de ${n}`, W - M, H - 6, { align: "right" }); }
  doc.save(`Agenda_sala_piloto_${rango.archivo}.pdf`);
}
