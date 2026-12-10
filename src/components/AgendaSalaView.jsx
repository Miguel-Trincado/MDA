import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, ChevronLeft, ChevronRight, Search, Clock, CalendarDays, Save, X, Download, FileSpreadsheet, FileText, CheckCircle2, Home } from "lucide-react";
import { PageHeader, KpiCard, PAGE_CLASS } from "./Shared";
import { hoyChile } from "../lib/cuotas";
import { fetchAgendaSala, guardarVisitaAgendaRemote, eliminarVisitaAgendaRemote, fetchAgendaConfig, guardarAgendaConfigRemote } from "../lib/db";
import {
  ESTADOS, SLOTS, DIAS_SEMANA, rango, cfgAgenda, slotsDelDia, sumaDias, lunesDe, deIso, nombreDia,
  limpiaRut, formatoRut, rutValido, ordenar, ocupados,
} from "../lib/agendaSala";

const COLOR_ESTADO = { Agendada: "bg-[#EAF1FF] text-[#1E5AA8]", Confirmada: "bg-emerald-50 text-emerald-700", "Asistió": "bg-emerald-100 text-emerald-800", Reprogramada: "bg-amber-50 text-amber-700", "No llegó": "bg-rose-50 text-rose-700" };
const dmy = (iso) => iso.split("-").reverse().join("-");
const rangoTxt = (dia, periodo) => {
  if (periodo === "mes") { const [y, m] = dia.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("es-CL", { month: "long", year: "numeric" }); }
  const d = lunesDe(dia); return `${dmy(d)} al ${dmy(sumaDias(d, 6))}`;
};
const inp = "h-9 px-2.5 text-sm rounded-lg border border-[#D5DDEE] bg-white outline-none focus:border-[#1E5AA8]";
const Th = ({ children }) => <th className="text-left text-[11px] font-semibold text-stone-500 uppercase tracking-wide px-2 py-2 border-b border-[#EEF1F8] whitespace-nowrap">{children}</th>;
const Card = ({ children, className = "" }) => <div className={`bg-white border border-[#EEF1F8] rounded-2xl shadow-card p-4 ${className}`}>{children}</div>;
const Err = ({ t }) => <div className="text-xs text-rose-600 mt-0.5 min-h-[14px]">{t}</div>;
const Lab = ({ children }) => <label className="block text-[11px] font-semibold text-stone-500 uppercase tracking-wide mb-1">{children}</label>;

export default function AgendaSalaView({ esAdmin, esJefe, ejecutivas = [], miEjecutivo, tipologiasProyecto = [], email }) {
  const hoy = hoyChile();
  const puedeConfig = !!(esAdmin || esJefe);
  const [tab, setTab] = useState("agenda");
  const [dia, setDia] = useState(hoy);
  const [visitas, setVisitas] = useState([]);
  const [cfg, setCfg] = useState(() => cfgAgenda({}));
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState("");
  const [q, setQ] = useState("");
  const [fEj, setFEj] = useState(puedeConfig ? "" : miEjecutivo || "");
  const [fTip, setFTip] = useState("");
  const [form, setForm] = useState(null);
  const [errs, setErrs] = useState({});
  const [dupOk, setDupOk] = useState(false);
  const [exp, setExp] = useState(null); // { periodo, alcance } mientras el panel de descarga está abierto
  const [exportando, setExportando] = useState(false);

  const norm = (x) => String(x || "").trim().toLowerCase();
  // Todas ven todas las visitas; solo editan las suyas (admin y jefes, todas).
  const puedeEliminar = (email || "").toLowerCase() === "miguel.ts@gmail.com" || norm(miEjecutivo) === "sandra soto";
  const esMia = (v) => puedeConfig || (!!miEjecutivo && norm(v.ejecutiva) === norm(miEjecutivo));
  const puedeAgendar = puedeConfig || !!miEjecutivo;
  const avisar = (m) => { setAviso(m); clearTimeout(window.__agT); window.__agT = setTimeout(() => setAviso(""), 3500); };

  const cargar = useCallback(async () => {
    try {
      const [v, c] = await Promise.all([fetchAgendaSala(sumaDias(hoy, -60)), fetchAgendaConfig().catch(() => ({}))]);
      setVisitas(v); setCfg(cfgAgenda(c));
    } catch (e) { avisar(`No se pudo cargar la agenda: ${e.message}. ¿Corriste la migración v211?`); }
    setCargando(false);
  }, [hoy]);
  useEffect(() => { cargar(); }, [cargar]);

  // Tipologías reales del proyecto (lista de precios); las de visitas ya guardadas se mantienen para poder filtrarlas.
  const tipologias = useMemo(() => [...new Set([...tipologiasProyecto, ...visitas.map((v) => v.tipologia).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "es", { numeric: true })), [tipologiasProyecto, visitas]);
  const delDia = useMemo(() => ordenar(visitas.filter((v) => v.fecha === dia)), [visitas, dia]);
  const slotsHoy = slotsDelDia(cfg, dia);

  /* ------------------------------ guardar visita ------------------------------ */
  function abrir(v) {
    if (!v && !puedeAgendar) { avisar("Tu usuario no está vinculado a una ejecutiva; pide al administrador que lo vincule en Usuarios."); return; }
    const libre = slotsHoy.find((h) => ocupados(visitas, dia, h) < cfg.capacidad) || slotsHoy[0] || "";
    setForm(v ? { ...v, rut: v.rut || "", telefono: v.telefono || "", correo: v.correo || "", comentarios: v.comentarios || "" } : { fecha: dia, hora: libre, nombre: "", rut: "", telefono: "", correo: "", tipologia: tipologiasProyecto[0] || "", ejecutiva: miEjecutivo || (puedeConfig ? ejecutivas[0] : "") || "", comentarios: "", estado: "Agendada" });
    setErrs({}); setDupOk(false);
  }
  const cupo = form ? ocupados(visitas, form.fecha, form.hora, form.id) : 0;
  const horasForm = form ? [...new Set([...slotsDelDia(cfg, form.fecha), ...(form.id ? [form.hora] : [])])].sort() : [];
  const dup = form && form.rut && visitas.find((v) => v.id !== form.id && limpiaRut(v.rut) === limpiaRut(form.rut) && v.fecha === form.fecha && v.estado !== "Reprogramada");

  async function guardar() {
    const e = {};
    if (!form.nombre.trim()) e.nombre = "Ingresa el nombre del cliente";
    if (!form.hora) e.hora = "No hay horarios habilitados ese día";
    setErrs(e);
    if (Object.keys(e).length) return;
    if (dup && !dupOk) { setDupOk(true); return; }
    try {
      const g = await guardarVisitaAgendaRemote({ ...form, rut: rutValido(form.rut) ? formatoRut(form.rut) : form.rut.trim(), nombre: form.nombre.trim(), telefono: form.telefono.trim(), correo: form.correo.trim(), comentarios: form.comentarios.trim() });
      setVisitas((vs) => (form.id ? vs.map((v) => (v.id === g.id ? g : v)) : [...vs, g]));
      setDia(g.fecha); setForm(null); avisar(form.id ? "Visita actualizada" : "Visita agendada");
    } catch (er) { avisar(`No se pudo guardar: ${er.message}`); }
  }
  async function cambiarEstado(v, estado) {
    if (!esMia(v)) return;
    setVisitas((vs) => vs.map((x) => (x.id === v.id ? { ...x, estado } : x)));
    try { await guardarVisitaAgendaRemote({ ...v, estado }); } catch (er) { avisar(`No se pudo guardar: ${er.message}`); cargar(); }
  }
  async function eliminar(v) {
    if (!puedeEliminar) return;
    if (!window.confirm(`¿Eliminar la visita de ${v.nombre}?`)) return;
    try { await eliminarVisitaAgendaRemote(v.id); setVisitas((vs) => vs.filter((x) => x.id !== v.id)); avisar("Visita eliminada"); } catch (er) { avisar(`No se pudo eliminar: ${er.message}`); }
  }
  async function descargar(formato) {
    setExportando(true);
    try {
      const { rangoPeriodo, exportarAgendaExcel, exportarAgendaPdf } = await import("../lib/exportAgenda");
      const rango = rangoPeriodo(dia, exp.periodo);
      let datos = await fetchAgendaSala(rango.desde, rango.hasta);
      const soloMias = exp.alcance === "mias" && miEjecutivo;
      if (soloMias) datos = datos.filter((v) => norm(v.ejecutiva) === norm(miEjecutivo));
      const args = { visitas: datos, rango, filtroTxt: soloMias ? `Ejecutiva: ${miEjecutivo}` : "Todas las ejecutivas" };
      formato === "xlsx" ? exportarAgendaExcel(args) : exportarAgendaPdf(args);
      avisar(`Descarga lista (${datos.length} visita${datos.length === 1 ? "" : "s"})`);
      setExp(null);
    } catch (er) { avisar(`No se pudo generar el archivo: ${er.message}`); }
    setExportando(false);
  }

  /* ------------------------------ vista agenda ------------------------------ */
  const lunes = lunesDe(dia);
  const conf = delDia.filter((v) => v.estado === "Confirmada").length;
  const porTip = tipologias.map((t) => [t, delDia.filter((v) => v.tipologia === t).length]).filter((x) => x[1]).map((x) => `${x[0]}: ${x[1]}`).join(" · ") || "–";
  const topTip = tipologias.map((t) => [t, delDia.filter((v) => v.tipologia === t).length]).sort((a, b) => b[1] - a[1])[0];
  const libres = slotsHoy.filter((h) => ocupados(visitas, dia, h) < cfg.capacidad).length;
  const t = q.trim().toLowerCase();
  const lista = delDia.filter((v) => (!fEj || v.ejecutiva === fEj) && (!fTip || v.tipologia === fTip) && (!t || [v.nombre, v.rut, v.telefono].join(" ").toLowerCase().includes(t) || (limpiaRut(t).length > 2 && limpiaRut(v.rut).toLowerCase().includes(limpiaRut(t).toLowerCase()))));

  const tabCls = (a) => `px-4 py-2 text-sm border-b-2 -mb-px ${a ? "border-[#13234A] text-[#13234A] font-semibold" : "border-transparent text-stone-500 hover:text-[#13234A]"}`;

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="AGENDA SALA PILOTO" subtitle="Visitas diarias a la sala piloto, por ejecutiva y tipología">
        {tab === "agenda" && (
          <div className="flex gap-2 flex-wrap">
            <button onClick={() => setExp({ periodo: "semana", alcance: "todas" })} className="h-11 px-4 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] inline-flex items-center gap-2 text-sm"><Download size={15} /> Descargar</button>
            <button onClick={() => abrir()} className="h-11 px-4 rounded-xl bg-[#1E5AA8] text-white hover:bg-[#174a8c] inline-flex items-center gap-2 text-sm"><Plus size={16} /> Agendar o guardar visita</button>
          </div>
        )}
      </PageHeader>

      {puedeConfig && (
        <div className="flex gap-1 border-b border-[#E3E9F5] mb-4">
          <button className={tabCls(tab === "agenda")} onClick={() => setTab("agenda")}>Agenda</button>
          <button className={tabCls(tab === "horarios")} onClick={() => setTab("horarios")}>Horarios disponibles</button>
        </div>
      )}
      {aviso && <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] bg-[#13234A] text-white text-sm px-4 py-2.5 rounded-xl shadow-lg">{aviso}</div>}

      {tab === "horarios" && puedeConfig ? (
        <Horarios cfg={cfg} onGuardado={(c) => { setCfg(cfgAgenda(c)); avisar("Horarios guardados"); }} avisar={avisar} hoy={hoy} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Visitas del día" value={delDia.length} icon={CalendarDays} tone="blue" />
            <KpiCard label="Confirmadas" value={conf} sub={delDia.length ? `${Math.round((conf / delDia.length) * 100)}%` : ""} icon={CheckCircle2} tone="green" />
            <KpiCard label="Horarios libres" value={libres} icon={Clock} tone="amber" />
            <KpiCard label="Tipología más visitada" value={topTip && topTip[1] ? topTip[0] : "–"} small icon={Home} tone="purple" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button className="w-9 h-9 rounded-lg border border-[#D5DDEE] bg-white inline-flex items-center justify-center hover:bg-[#F6F8FC]" title="Semana anterior" onClick={() => setDia(sumaDias(dia, -7))}><ChevronLeft size={16} /></button>
            <div className="font-display text-xl text-[#13234A] min-w-[250px] text-center capitalize">{nombreDia(dia)}</div>
            <button className="w-9 h-9 rounded-lg border border-[#D5DDEE] bg-white inline-flex items-center justify-center hover:bg-[#F6F8FC]" title="Semana siguiente" onClick={() => setDia(sumaDias(dia, 7))}><ChevronRight size={16} /></button>
            <button className="h-9 px-3 text-sm rounded-lg border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF]" onClick={() => setDia(hoy)}>Hoy</button>
            <input type="date" className={inp} value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
          </div>

          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 7 }, (_, i) => { const s = sumaDias(lunes, i); const n = visitas.filter((v) => v.fecha === s).length; const d = deIso(s); const sel = s === dia; const cerrado = slotsDelDia(cfg, s).length === 0;
              return (
                <button key={s} onClick={() => setDia(s)} className={`rounded-xl border px-1.5 py-2 text-center leading-tight ${sel ? "bg-[#13234A] text-white border-[#13234A]" : s === hoy ? "bg-white border-[#1E5AA8]" : "bg-white border-[#D5DDEE] hover:bg-[#F6F8FC]"}`}>
                  <div className={`text-[10px] uppercase tracking-wide ${sel ? "text-[#b8c2dd]" : "text-stone-400"}`}>{d.toLocaleDateString("es-CL", { weekday: "short" })}</div>
                  <div className="text-lg font-bold">{d.getDate()}</div>
                  <div className={`inline-block mt-0.5 text-[11px] rounded-full px-2 ${sel ? "bg-[#2a3c6d]" : "bg-[#F6F8FC] text-stone-500"}`}>{cerrado ? "cerrado" : `${n} visita${n === 1 ? "" : "s"}`}</div>
                </button>
              ); })}
          </div>

          {slotsHoy.length === 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm px-4 py-2.5">La sala piloto no tiene horarios habilitados este día.{puedeConfig ? " Puedes abrirlos en la pestaña Horarios disponibles." : ""}</div>}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[["Visitas del día", delDia.length, "agendadas para esta fecha"], ["Confirmadas", conf, delDia.length ? `${Math.round((conf / delDia.length) * 100)}% del día` : "–"], ["Por tipología", <span className="text-[15px] font-sans font-semibold">{porTip}</span>, "tipología a visitar"], ["Horarios libres", libres, `de ${slotsHoy.length} habilitados (máx. ${cfg.capacidad} por bloque)`]].map(([l, v, s]) => (
              <div key={l} className="bg-white border border-[#EEF1F8] rounded-2xl shadow-card p-4 h-[104px] flex flex-col justify-between">
                <div className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide">{l}</div>
                <div className="font-display text-2xl text-[#13234A] leading-none">{v}</div>
                <div className="text-xs text-stone-400 truncate">{s}</div>
              </div>
            ))}
          </div>

          <Card>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" /><input className={`${inp} pl-8 w-60`} placeholder="Buscar nombre, RUT o teléfono" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <select className={inp} value={fEj} onChange={(e) => setFEj(e.target.value)}><option value="">Todas las ejecutivas</option>{ejecutivas.map((e) => <option key={e}>{e}</option>)}</select>
              <select className={inp} value={fTip} onChange={(e) => setFTip(e.target.value)}><option value="">Todas las tipologías</option>{tipologias.map((e) => <option key={e}>{e}</option>)}</select>
              <span className="text-xs text-stone-400 ml-auto">{lista.length} de {delDia.length} visitas</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr><Th>Hora</Th><Th>Nombre cliente</Th><Th>RUT</Th><Th>Teléfono</Th><Th>Correo</Th><Th>Tipología a visitar</Th><Th>Ejecutiva</Th><Th>Comentarios</Th><Th>Estado</Th><Th /></tr></thead>
                <tbody>
                  {cargando ? <tr><td colSpan={10} className="text-center text-stone-400 py-8 text-sm">Cargando…</td></tr>
                    : lista.length === 0 ? <tr><td colSpan={10} className="text-center text-stone-400 py-8 text-sm">No hay visitas {delDia.length ? "con esos filtros" : "agendadas para este día"}.</td></tr>
                    : lista.map((v) => (
                      <tr key={v.id} className="hover:bg-[#FAFBFE]">
                        <td className="px-2 py-2 border-b border-[#F3F5FA] font-display font-bold text-[#13234A] whitespace-nowrap align-top">{v.hora}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] font-semibold align-top"><button onClick={() => abrir(v)} className="text-left hover:underline hover:text-[#1E5AA8]" title="Ver ficha">{v.nombre}</button></td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] text-[13px] whitespace-nowrap align-top">{v.rut}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] text-[13px] whitespace-nowrap align-top">{v.telefono}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] text-xs text-stone-500 align-top">{v.correo}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] align-top"><span className="text-xs bg-[#F6F8FC] border border-[#D5DDEE] rounded-lg px-2 py-0.5">{v.tipologia}</span></td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] text-[13px] align-top">{v.ejecutiva}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] text-xs text-stone-500 max-w-[220px] align-top">{v.comentarios || "—"}</td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] align-top"><select value={v.estado} disabled={!esMia(v)} onChange={(e) => cambiarEstado(v, e.target.value)} className={`h-7 text-[11px] font-semibold rounded-full px-2 border-0 outline-none ${COLOR_ESTADO[v.estado] || ""}`}>{ESTADOS.map((e) => <option key={e}>{e}</option>)}</select></td>
                        <td className="px-2 py-2 border-b border-[#F3F5FA] align-top">{esMia(v) ? <div className="flex gap-1.5 justify-end"><button onClick={() => abrir(v)} className="h-7 px-2.5 text-xs rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC]">Editar</button>{puedeEliminar && <button onClick={() => eliminar(v)} className="h-7 px-2 text-xs rounded-lg border border-[#D5DDEE] bg-white hover:bg-rose-50 text-rose-600" title="Eliminar"><X size={13} /></button>}</div> : <div className="flex gap-1.5 justify-end"><button onClick={() => abrir(v)} className="h-7 px-2.5 text-xs rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC]">Ver</button></div>}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {exp && (
        <div className="fixed inset-0 z-50 bg-[#13234A]/45 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && setExp(null)}>
          <div className="bg-white rounded-2xl max-w-[440px] w-full p-6">
            <div className="font-display text-xl text-[#13234A] mb-1">Descargar agenda</div>
            <div className="text-xs text-stone-500 mb-4">Toma como referencia el día que estás viendo ({dmy(dia)}).</div>
            <Lab>Período</Lab>
            <div className="flex gap-2 mb-4">
              {[["semana", "Semana"], ["mes", "Mes"]].map(([k, n]) => <button key={k} onClick={() => setExp({ ...exp, periodo: k })} className={`h-9 px-4 text-sm rounded-full border ${exp.periodo === k ? "bg-[#13234A] text-white border-[#13234A]" : "bg-white text-stone-600 border-[#D5DDEE] hover:bg-[#F6F8FC]"}`}>{n}</button>)}
              <span className="text-xs text-stone-400 self-center ml-1">{rangoTxt(dia, exp.periodo)}</span>
            </div>
            {miEjecutivo && (<>
              <Lab>Visitas</Lab>
              <div className="flex gap-2 mb-4">
                {[["todas", "De todas las ejecutivas"], ["mias", "Solo las mías"]].map(([k, n]) => <button key={k} onClick={() => setExp({ ...exp, alcance: k })} className={`h-9 px-4 text-sm rounded-full border ${exp.alcance === k ? "bg-[#13234A] text-white border-[#13234A]" : "bg-white text-stone-600 border-[#D5DDEE] hover:bg-[#F6F8FC]"}`}>{n}</button>)}
              </div>
            </>)}
            <div className="flex gap-2 mt-5">
              <button disabled={exportando} onClick={() => descargar("xlsx")} className="flex-1 h-11 rounded-xl bg-[#1E5AA8] text-white hover:bg-[#174a8c] disabled:opacity-50 inline-flex items-center justify-center gap-2 text-sm"><FileSpreadsheet size={16} /> {exportando ? "Generando…" : "Excel"}</button>
              <button disabled={exportando} onClick={() => descargar("pdf")} className="flex-1 h-11 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] disabled:opacity-50 inline-flex items-center justify-center gap-2 text-sm"><FileText size={16} /> PDF</button>
            </div>
            <button onClick={() => setExp(null)} className="mt-3 w-full text-xs text-stone-400 hover:text-stone-600">Cancelar</button>
          </div>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 bg-[#13234A]/45 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && setForm(null)}>
          <div className="bg-white rounded-2xl max-w-[640px] w-full max-h-[92vh] overflow-auto p-6">
            <div className="font-display text-xl text-[#13234A] mb-4">{form.id ? (esMia(form) ? "Editar visita" : "Ficha de la visita") : "Agendar visita"}</div>
            <fieldset disabled={!!form.id && !esMia(form)} className="min-w-0 border-0 p-0 m-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Lab>Fecha</Lab><input type="date" className={`${inp} w-full`} value={form.fecha} onChange={(e) => { const f = e.target.value; const hs = slotsDelDia(cfg, f); setForm({ ...form, fecha: f, hora: hs.includes(form.hora) ? form.hora : hs.find((h) => ocupados(visitas, f, h, form.id) < cfg.capacidad) || hs[0] || "" }); }} /></div>
              <div><Lab>Hora</Lab>
                <select className={`${inp} w-full`} value={form.hora} onChange={(e) => setForm({ ...form, hora: e.target.value })}>
                  {horasForm.length === 0 && <option value="">Sin horarios habilitados</option>}
                  {horasForm.map((h) => { const n = ocupados(visitas, form.fecha, h, form.id); return <option key={h} value={h}>{h}{n >= cfg.capacidad ? " (lleno)" : n ? ` (${n} agendada${n > 1 ? "s" : ""})` : ""}</option>; })}
                </select><Err t={errs.hora} /></div>
              <div className="sm:col-span-2"><Lab>Nombre cliente</Lab><input className={`${inp} w-full`} placeholder="Nombre y apellidos" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /><Err t={errs.nombre} /></div>
              <div><Lab>RUT</Lab><input className={`${inp} w-full`} placeholder="12.345.678-9" value={form.rut} onChange={(e) => setForm({ ...form, rut: e.target.value })} onBlur={() => setForm((f) => ({ ...f, rut: rutValido(f.rut) ? formatoRut(f.rut) : f.rut }))} /><Err t={errs.rut} /></div>
              <div><Lab>Teléfono</Lab><input className={`${inp} w-full`} placeholder="+56 9 1234 5678" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /><Err t={errs.telefono} /></div>
              <div className="sm:col-span-2"><Lab>Correo</Lab><input type="email" className={`${inp} w-full`} placeholder="cliente@correo.cl" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} /><Err t={errs.correo} /></div>
              <div><Lab>Tipología a visitar</Lab>
                <select className={`${inp} w-full`} value={form.tipologia} onChange={(e) => setForm({ ...form, tipologia: e.target.value })}>
                  {[...new Set([...tipologias, form.tipologia].filter(Boolean))].map((x) => <option key={x} value={x}>{x}</option>)}
                  {tipologias.length === 0 && !form.tipologia && <option value="">Sin tipologías cargadas</option>}
                </select>
              </div>
              <div><Lab>Ejecutiva</Lab><select className={`${inp} w-full disabled:bg-[#F6F8FC]`} disabled={!puedeConfig} value={form.ejecutiva} onChange={(e) => setForm({ ...form, ejecutiva: e.target.value })}>{[...new Set([form.ejecutiva, ...ejecutivas].filter(Boolean))].map((e) => <option key={e}>{e}</option>)}</select></div>
              <div className="sm:col-span-2"><Lab>Comentarios</Lab><textarea className="w-full h-[70px] px-2.5 py-2 text-sm rounded-lg border border-[#D5DDEE] outline-none focus:border-[#1E5AA8] resize-y" placeholder="Ej: viene con su pareja, busca subsidio DS19…" value={form.comentarios} onChange={(e) => setForm({ ...form, comentarios: e.target.value })} /></div>
            </div>
            </fieldset>
            {cupo >= cfg.capacidad && form.hora && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-[13px] px-3 py-2">Ojo: ya hay {cupo} visitas a las {form.hora}. El máximo por horario es {cfg.capacidad}.</div>}
            {dup && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-[13px] px-3 py-2">Este cliente ya tiene una visita ese día a las {dup.hora}.{dupOk ? " Presiona Guardar otra vez para agendarla igual." : ""}</div>}
            <div className="flex gap-2 justify-end mt-5">
              <button onClick={() => setForm(null)} className="h-11 px-5 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] text-sm">{form.id && !esMia(form) ? "Cerrar" : "Cancelar"}</button>
              {(!form.id || esMia(form)) && <button onClick={guardar} className="h-11 px-5 rounded-xl bg-[#1E5AA8] text-white hover:bg-[#174a8c] text-sm">Guardar</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ panel de horarios disponibles ------------------------------ */
function Horarios({ cfg, onGuardado, avisar, hoy }) {
  const [b, setB] = useState(() => JSON.parse(JSON.stringify(cfg)));
  const [dow, setDow] = useState(1);
  const [ambito, setAmbito] = useState("todas"); // "todas" = horario habitual · "semana" = solo la semana elegida
  const [lunesSel, setLunesSel] = useState(() => lunesDe(hoy));
  const [fechaEx, setFechaEx] = useState("");
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cambiar = (fn) => { setB((p) => { const n = JSON.parse(JSON.stringify(p)); n.semanas = n.semanas || {}; fn(n); return n; }); setSucio(true); };
  const alternar = (arr, s) => (arr.includes(s) ? arr.filter((x) => x !== s) : [...arr, s].sort());
  const dmy = (iso) => iso.split("-").reverse().join("-");
  const finSemana = sumaDias(lunesSel, 6);

  const editandoFecha = !!fechaEx;
  const enSemana = !editandoFecha && ambito === "semana";
  const conjunto = enSemana ? (b.semanas?.[lunesSel] || b.semana) : b.semana; // horarios de los 7 días que se están editando
  const actual = editandoFecha ? slotsDelDia(b, fechaEx) : conjunto[dow] || [];

  function poner(arr) {
    cambiar((n) => {
      if (editandoFecha) n.excepciones[fechaEx] = arr;
      else if (enSemana) { n.semanas[lunesSel] = n.semanas[lunesSel] || JSON.parse(JSON.stringify(n.semana)); n.semanas[lunesSel][dow] = arr; }
      else n.semana[dow] = arr;
    });
  }
  function copiarA(dias, etiqueta) {
    cambiar((n) => {
      const destino = enSemana ? (n.semanas[lunesSel] = n.semanas[lunesSel] || JSON.parse(JSON.stringify(n.semana))) : n.semana;
      dias.forEach((d) => { destino[d] = [...actual]; });
    });
    avisar(`Horario copiado a ${etiqueta}${enSemana ? " de esa semana" : " de todas las semanas"}`);
  }
  function moverSemana(n) { setLunesSel((l) => sumaDias(l, 7 * n)); }

  async function guardar() {
    setGuardando(true);
    try {
      const lunesHoy = lunesDe(hoy);
      const limpio = {
        ...b,
        excepciones: Object.fromEntries(Object.entries(b.excepciones).filter(([f]) => f >= hoy)),
        semanas: Object.fromEntries(Object.entries(b.semanas || {}).filter(([l]) => l >= lunesHoy)),
      };
      await guardarAgendaConfigRemote(limpio); setSucio(false); onGuardado(limpio);
    } catch (e) { avisar(`No se pudo guardar: ${e.message}`); }
    setGuardando(false);
  }

  const resumen = (arr) => (arr.length ? `${arr[0]} a ${arr[arr.length - 1]} · ${arr.length} bloques` : "cerrado");
  const excs = Object.keys(b.excepciones).filter((f) => f >= hoy).sort();
  const semsEsp = Object.keys(b.semanas || {}).filter((l) => l >= lunesDe(hoy)).sort();
  const chip = (a) => `h-8 px-3 text-xs rounded-full border ${a ? "bg-[#13234A] text-white border-[#13234A]" : "bg-white text-stone-600 border-[#D5DDEE] hover:bg-[#F6F8FC]"}`;
  const btn = "h-8 px-3 text-xs rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC]";
  const btnAz = "h-8 px-3 text-xs rounded-lg border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF]";

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <Lab>Visitas simultáneas por horario</Lab>
            <input type="number" min={1} max={20} className={`${inp} w-24`} value={b.capacidad} onChange={(e) => cambiar((n) => { n.capacidad = Math.max(1, Math.round(+e.target.value) || 1); })} />
          </div>
          <div className="text-xs text-stone-500 max-w-md">Cada bloque dura 30 minutos. Al agendar, el sistema avisa cuando un bloque ya alcanzó este máximo, pero igual deja agendar.</div>
          <button disabled={!sucio || guardando} onClick={guardar} className="ml-auto h-11 px-5 rounded-xl bg-[#1E5AA8] text-white hover:bg-[#174a8c] disabled:opacity-40 inline-flex items-center gap-2 text-sm"><Save size={15} /> {guardando ? "Guardando…" : "Guardar horarios"}</button>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-2 mb-3"><Clock size={16} className="text-[#1E5AA8]" /><div className="font-display text-lg text-[#13234A]">{editandoFecha ? `Horario especial · ${nombreDia(fechaEx)}` : "Horarios habilitados"}</div></div>

        {!editandoFecha && (
          <>
            <Lab>Lo que configures se aplica a</Lab>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <button className={chip(ambito === "todas")} onClick={() => setAmbito("todas")}>Todas las semanas</button>
              <button className={chip(ambito === "semana")} onClick={() => setAmbito("semana")}>Solo una semana</button>
              {ambito === "semana" && (
                <span className="inline-flex items-center gap-1.5 ml-1">
                  <button className="w-8 h-8 rounded-lg border border-[#D5DDEE] bg-white inline-flex items-center justify-center hover:bg-[#F6F8FC]" onClick={() => moverSemana(-1)} disabled={lunesSel <= lunesDe(hoy)}><ChevronLeft size={15} /></button>
                  <span className="text-sm font-medium text-[#13234A] min-w-[190px] text-center">Semana del {dmy(lunesSel)} al {dmy(finSemana)}</span>
                  <button className="w-8 h-8 rounded-lg border border-[#D5DDEE] bg-white inline-flex items-center justify-center hover:bg-[#F6F8FC]" onClick={() => moverSemana(1)}><ChevronRight size={15} /></button>
                  <input type="date" className={inp} min={hoy} value="" onChange={(e) => e.target.value && setLunesSel(lunesDe(e.target.value))} title="Ir a una fecha" />
                </span>
              )}
            </div>
            <div className="text-xs text-stone-500 mb-3">
              {ambito === "todas"
                ? "Es el horario habitual: rige todas las semanas, salvo las semanas o fechas con horario especial."
                : b.semanas?.[lunesSel]
                  ? "Esta semana tiene horario propio. Las demás semanas siguen con el horario habitual."
                  : "Al cambiar un bloque, esta semana pasa a tener horario propio (parte igual al habitual). Las demás semanas no cambian."}
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              {DIAS_SEMANA.map(([d, n]) => <button key={d} className={chip(dow === d)} onClick={() => setDow(d)}>{n}{enSemana && <span className="ml-1 text-[10px] opacity-70">{dmy(sumaDias(lunesSel, (d + 6) % 7)).slice(0, 5)}</span>}<span className={`ml-1.5 text-[10px] ${dow === d ? "text-[#b8c2dd]" : "text-stone-400"}`}>{(conjunto[d] || []).length ? `${(conjunto[d] || []).length}` : "cerrado"}</span></button>)}
            </div>
          </>
        )}
        {editandoFecha && <div className="text-xs text-stone-500 mb-3">Este horario reemplaza al habitual y al de la semana solo para esa fecha.</div>}

        <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-9 gap-2">
          {SLOTS.map((s) => { const on = actual.includes(s); return (
            <button key={s} onClick={() => poner(alternar(actual, s))} className={`h-10 rounded-lg border text-sm font-medium ${on ? "bg-emerald-50 border-emerald-300 text-emerald-700" : "bg-white border-[#E3E9F5] text-stone-400 hover:bg-[#F6F8FC]"}`}>{s}</button>
          ); })}
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-3">
          <button className={btn} onClick={() => poner(rango("10:00", "18:00"))}>Abrir 10:00 a 18:00</button>
          <button className={btn} onClick={() => poner(actual.filter((s) => s < "13:00" || s > "13:30"))}>Cerrar colación (13:00–14:00)</button>
          <button className={btn} onClick={() => poner([])}>Cerrar el día</button>
          {!editandoFecha && <button className={btnAz} onClick={() => copiarA([1, 2, 3, 4, 5], "lunes a viernes")}>Copiar a lunes–viernes</button>}
          {!editandoFecha && <button className={btnAz} onClick={() => copiarA([1, 2, 3, 4, 5, 6, 0], "toda la semana (lunes a domingo)")}>Copiar a toda la semana</button>}
          {enSemana && b.semanas?.[lunesSel] && <button className={btn} onClick={() => cambiar((n) => { delete n.semanas[lunesSel]; })}>Volver al horario habitual</button>}
          <span className="text-xs text-stone-400 ml-auto">{resumen(actual)}</span>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-2 mb-3"><CalendarDays size={16} className="text-[#1E5AA8]" /><div className="font-display text-lg text-[#13234A]">Semanas y fechas con horario especial</div></div>
        <div className="text-xs text-stone-500 mb-3">Semanas completas con horario propio, y fechas sueltas (feriados, eventos). Para una fecha: elígela, crea el horario especial, ajusta los bloques y guarda.</div>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <input type="date" min={hoy} className={inp} value={fechaEx} onChange={(e) => setFechaEx(e.target.value)} />
          {editandoFecha && <>
            {!Array.isArray(b.excepciones[fechaEx]) && <button className="h-9 px-3 text-sm rounded-lg border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF]" onClick={() => poner([...slotsDelDia(b, fechaEx)])}>Crear horario especial</button>}
            {Array.isArray(b.excepciones[fechaEx]) && <button className="h-9 px-3 text-sm rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC]" onClick={() => cambiar((n) => { delete n.excepciones[fechaEx]; })}>Quitar excepción</button>}
            <button className="h-9 px-3 text-sm rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC]" onClick={() => setFechaEx("")}>Volver a los horarios por semana</button>
          </>}
        </div>
        {semsEsp.length === 0 && excs.length === 0 ? <div className="text-sm text-stone-400">No hay semanas ni fechas con horario especial.</div> : (
          <div className="flex flex-col">
            {semsEsp.map((l) => (
              <div key={l} className="flex items-center gap-3 py-1.5 border-t border-[#F3F5FA] first:border-0 text-sm">
                <span className="w-64">Semana del {dmy(l)} al {dmy(sumaDias(l, 6))}</span>
                <span className="text-stone-600">{Object.values(b.semanas[l]).reduce((a, x) => a + x.length, 0)} bloques en la semana</span>
                <span className="ml-auto flex gap-3">
                  <button className="text-xs text-[#1E5AA8] hover:underline" onClick={() => { setFechaEx(""); setAmbito("semana"); setLunesSel(l); }}>Editar</button>
                  <button className="text-xs text-rose-600 hover:underline" onClick={() => cambiar((n) => { delete n.semanas[l]; })}>Quitar</button>
                </span>
              </div>
            ))}
            {excs.map((f) => (
              <div key={f} className="flex items-center gap-3 py-1.5 border-t border-[#F3F5FA] first:border-0 text-sm">
                <span className="capitalize w-64">{nombreDia(f)}</span>
                <span className={b.excepciones[f].length ? "text-stone-600" : "text-rose-600 font-medium"}>{resumen(b.excepciones[f])}</span>
                <button className="ml-auto text-xs text-[#1E5AA8] hover:underline" onClick={() => setFechaEx(f)}>Editar</button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
