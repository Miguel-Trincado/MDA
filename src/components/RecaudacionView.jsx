import { useMemo, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { RefreshCw, Search, ChevronDown, ChevronRight, FlaskConical } from "lucide-react";
import { PageHeader, PAGE_CLASS, Panel } from "./Shared";
import { hoyChile } from "../lib/cuotas";
import {
  TIPOS, TIPO_NOMBRE, ETAPAS, PROYECTO_SIM, DEUDA_DEFECTO, simular, clientesDe, detalleEstados, financiamiento,
  matrizRecaudacion, resumenEnlace, resumenCartera, serieMensual, mesDe, etiquetaMes,
} from "../lib/recaudacion";

const COLOR = { CHIP: "#1E5AA8", SUBSIDIO: "#0f9d6b", ENLACE: "#7a4fd6", AHORRO: "#d98a00", CONTADO: "#0e8fa8", DISPONIBLE: "#9aa5bd" };
const uf = (n) => (Math.abs(n) < 0.5 ? "–" : Math.round(n).toLocaleString("es-CL"));
const pct = (n) => `${(n * 100).toLocaleString("es-CL", { maximumFractionDigits: 1 })}%`;
const fecha = (iso) => (iso ? iso.split("-").reverse().join("-") : "");
const CLAVE_DEUDA = "pilpilen_recaudacion_deuda";

function leerDeuda() {
  try { const v = JSON.parse(localStorage.getItem(CLAVE_DEUDA) || "null"); if (Array.isArray(v) && v.length === DEUDA_DEFECTO.length) return v; } catch { /* sin storage */ }
  return DEUDA_DEFECTO;
}

const Th = ({ children, className = "" }) => <th className={`text-[11px] font-semibold text-stone-500 uppercase tracking-wide px-2 py-2 border-b border-[#EEF1F8] whitespace-nowrap ${className}`}>{children}</th>;
const Td = ({ children, className = "" }) => <td className={`px-2 py-1.5 text-[13px] border-b border-[#F6F8FC] whitespace-nowrap ${className}`}>{children}</td>;
const Punto = ({ tipo }) => <span className="inline-block w-2.5 h-2.5 rounded-full mr-1.5 align-middle" style={{ background: COLOR[tipo] }} />;

function Kpi({ label, value, sub }) {
  return (
    <div className="bg-white border border-[#EEF1F8] rounded-2xl shadow-card p-4 h-[104px] flex flex-col justify-between">
      <div className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide">{label}</div>
      <div className="font-display text-2xl text-[#13234A] leading-none">{value}</div>
      <div className="text-xs text-stone-400 truncate">{sub}</div>
    </div>
  );
}

function TablaMatriz({ m }) {
  const cols = [["Atrasado", (f) => f.atrasado], ...m.meses.map((mes, i) => [etiquetaMes(mes), (f) => f.meses[i]]), ["Después", (f) => f.despues]];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right">
        <thead><tr><Th className="text-left">Financiamiento</Th>{cols.map(([n]) => <Th key={n}>{n}</Th>)}<Th>Total</Th></tr></thead>
        <tbody>
          {m.filas.map((f) => (
            <tr key={f.tipo}>
              <Td className="text-left font-medium text-[#13234A]"><Punto tipo={f.tipo} />{f.tipo}</Td>
              {cols.map(([n, g]) => <Td key={n} className={n === "Atrasado" && g(f) > 0.5 ? "text-rose-600" : ""}>{uf(g(f))}</Td>)}
              <Td className="font-semibold">{uf(f.total)}</Td>
            </tr>
          ))}
          <tr className="bg-[#F6F8FC]">
            <Td className="text-left font-bold text-[#13234A]">TOTAL</Td>
            {cols.map(([n, g]) => <Td key={n} className="font-bold">{uf(g(m.total))}</Td>)}
            <Td className="font-bold">{uf(m.total.total)}</Td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function RecaudacionView() {
  const hoy = hoyChile();
  const mesHoy = mesDe(hoy);
  const [semilla, setSemilla] = useState(2024);
  const [conRiesgo, setConRiesgo] = useState(true);
  const [etapa, setEtapa] = useState(0); // 0 = total proyecto
  const [deuda, setDeuda] = useState(leerDeuda);
  const [q, setQ] = useState("");
  const [fEstado, setFEstado] = useState("todos");
  const [fCartera, setFCartera] = useState("todas");
  const [abierto, setAbierto] = useState(null);

  const lineas = useMemo(() => simular({ hoy, semilla }), [hoy, semilla]);
  const clientes = useMemo(() => clientesDe(lineas), [lineas]);
  const det = useMemo(() => detalleEstados(clientes), [clientes]);
  const fin = useMemo(() => financiamiento(lineas, mesHoy, { conRiesgo }), [lineas, mesHoy, conRiesgo]);
  const mat = useMemo(() => matrizRecaudacion(lineas, { etapa: etapa || null, mesInicio: mesHoy, conRiesgo }), [lineas, etapa, mesHoy, conRiesgo]);
  const matTotal = useMemo(() => matrizRecaudacion(lineas, { mesInicio: mesHoy, conRiesgo }), [lineas, mesHoy, conRiesgo]);
  const enlace = useMemo(() => resumenEnlace(lineas, { mesInicio: mesHoy }), [lineas, mesHoy]);
  const cartera = useMemo(() => resumenCartera(clientes), [clientes]);
  const serie = useMemo(() => serieMensual(mat), [mat]);

  function cambiarDeuda(id, campo, v) {
    const n = Number(String(v).replace(/\./g, "").replace(",", ".")) || 0;
    const nuevo = deuda.map((d) => (d.id === id ? { ...d, [campo]: n } : d));
    setDeuda(nuevo);
    try { localStorage.setItem(CLAVE_DEUDA, JSON.stringify(nuevo)); } catch { /* sin storage */ }
  }
  const deudaTotal = deuda.reduce((s, d) => s + d.total, 0);
  const deudaPend = deuda.reduce((s, d) => s + Math.max(0, d.total - d.mes - d.ant), 0);
  const proyect6m = matTotal.total.total - matTotal.total.despues - matTotal.total.atrasado;
  const cobertura = deudaPend > 0 ? (proyect6m + matTotal.total.atrasado) / deudaPend : 0;

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return clientes
      .filter((c) => (fEstado === "todos" ? true : c.estado === fEstado))
      .filter((c) => (fCartera === "todas" ? true : c.cartera === fCartera))
      .filter((c) => !t || c.cliente.toLowerCase().includes(t) || c.unidad.toLowerCase().includes(t) || String(c.opp).includes(t));
  }, [clientes, q, fEstado, fCartera]);

  const chip = (act) => `h-8 px-3 text-xs rounded-full border ${act ? "bg-[#13234A] text-white border-[#13234A]" : "bg-white text-stone-600 border-[#D5DDEE] hover:bg-[#F6F8FC]"}`;
  const selCls = "h-8 px-2 text-xs rounded-lg border border-[#D5DDEE] bg-white";

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="PROYECCIÓN DE RECAUDACIÓN" subtitle={`${PROYECTO_SIM.nombre} · recaudación en UF según el plan de pago de cada cliente`}>
        <button onClick={() => setSemilla((s) => s + 1)} className="h-11 px-4 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] inline-flex items-center gap-2 text-sm"><RefreshCw size={15} /> Nueva simulación</button>
      </PageHeader>

      <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-[13px] px-4 py-2.5 flex items-center gap-2">
        <FlaskConical size={16} className="shrink-0" />
        <span><b>Modo simulación.</b> Los clientes y sus planes de pago son datos de ejemplo con el tamaño de Puerto Horizonte (409 unidades, 2 etapas). Cuando se conecten los planes reales, esta misma pantalla los usará.</span>
      </div>

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Pactado total" value={`${uf(fin.total.pactado)} UF`} sub={`${det.totales.unidades} unidades`} />
          <Kpi label="Recaudado" value={`${uf(fin.total.recaudado)} UF`} sub={`${pct(fin.total.pactado ? fin.total.recaudado / fin.total.pactado : 0)} de lo pactado`} />
          <Kpi label={`Proyección ${etiquetaMes(mesHoy)}`} value={`${uf(fin.total.mes)} UF`} sub="por recaudar este mes" />
          <Kpi label="Cobertura de la deuda" value={`${cobertura.toLocaleString("es-CL", { maximumFractionDigits: 2 })}×`} sub={`proyección 6 meses ÷ deuda pendiente (${uf(deudaPend)} UF)`} />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
          <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={conRiesgo} onChange={(e) => setConRiesgo(e.target.checked)} /> Incluir cartera en riesgo en la proyección</label>
          <span className="text-xs text-stone-400">(la cartera no escriturable nunca se proyecta)</span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel title="DETALLE PROYECTO">
            <div className="overflow-x-auto"><table className="w-full text-right">
              <thead><tr><Th className="text-left">Estado</Th><Th>Unidades</Th><Th>E1</Th><Th>E2</Th><Th>Total UF</Th><Th>%</Th></tr></thead>
              <tbody>
                {[...det.filas, det.totales].map((f, i, a) => (
                  <tr key={f.estado} className={i === a.length - 1 ? "bg-[#F6F8FC] font-bold" : ""}>
                    <Td className="text-left">{f.estado}</Td><Td>{f.unidades}</Td><Td>{f.porEtapa[1]}</Td><Td>{f.porEtapa[2]}</Td><Td>{uf(f.uf)}</Td><Td>{pct(f.pct)}</Td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Panel>

          <Panel title="FINANCIAMIENTO">
            <div className="overflow-x-auto"><table className="w-full text-right">
              <thead><tr><Th className="text-left">Tipo</Th><Th>Pactado</Th><Th>Recaudado</Th><Th>Dif. x cobrar</Th><Th>Proy. del mes</Th></tr></thead>
              <tbody>
                {[...fin.filas, fin.total].map((f, i, a) => (
                  <tr key={f.tipo} className={i === a.length - 1 ? "bg-[#F6F8FC] font-bold" : ""}>
                    <Td className="text-left">{i < a.length - 1 && <Punto tipo={f.tipo} />}{f.tipo}</Td><Td>{uf(f.pactado)}</Td><Td>{uf(f.recaudado)}</Td><Td>{uf(f.dif)}</Td><Td>{uf(f.mes)}</Td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Panel>
        </div>

        <Panel title="UNIDADES ESCRITURADAS POR RECAUDAR EN UF">
          <div className="flex flex-wrap gap-2 mb-3">
            <button className={chip(etapa === 0)} onClick={() => setEtapa(0)}>Total proyecto</button>
            {ETAPAS.map((e) => <button key={e} className={chip(etapa === e)} onClick={() => setEtapa(e)}>Etapa {e}</button>)}
          </div>
          <TablaMatriz m={mat} />
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serie} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF1F8" />
                <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
                <Tooltip formatter={(v, n) => [`${Math.round(v).toLocaleString("es-CL")} UF`, n]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {TIPOS.map((t) => <Bar key={t} dataKey={t} stackId="a" fill={COLOR[t]} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel title="DEUDA DEL PROYECTO (editable)">
            <table className="w-full table-fixed text-right">
              <colgroup><col /><col className="w-[88px]" /><col className="w-[78px]" /><col className="w-[78px]" /><col className="w-[78px]" /></colgroup>
              <thead><tr>
                <th className="text-left text-[11px] font-semibold text-stone-500 uppercase tracking-wide px-2 py-2 border-b border-[#EEF1F8]">Concepto</th>
                {["Total UF", "Pagado mes", "Pagado ant.", "Pendiente"].map((h) => <th key={h} className="text-right text-[11px] font-semibold text-stone-500 uppercase tracking-wide leading-tight px-1.5 py-2 border-b border-[#EEF1F8]">{h}</th>)}
              </tr></thead>
              <tbody>
                {deuda.map((d) => (
                  <tr key={d.id}>
                    <td className="text-left px-2 py-1.5 text-[13px] leading-snug border-b border-[#F6F8FC] break-words">{d.nom}</td>
                    {["total", "mes", "ant"].map((c) => (
                      <td key={c} className="px-1 py-1.5 border-b border-[#F6F8FC]"><input className="w-full min-w-0 h-7 px-1.5 text-right text-[13px] rounded-md border border-[#E3E9F5] focus:border-[#1E5AA8] outline-none" defaultValue={d[c] ? Math.round(d[c]).toLocaleString("es-CL") : ""} placeholder="0" onBlur={(e) => cambiarDeuda(d.id, c, e.target.value)} /></td>
                    ))}
                    <td className="px-1.5 py-1.5 text-[13px] border-b border-[#F6F8FC]">{uf(Math.max(0, d.total - d.mes - d.ant))}</td>
                  </tr>
                ))}
                <tr className="bg-[#F6F8FC] font-bold text-[13px]"><td className="text-left px-2 py-1.5">TOTAL DEUDA</td><td className="px-1.5 py-1.5">{uf(deudaTotal)}</td><td className="px-1.5 py-1.5">{uf(deuda.reduce((s, d) => s + d.mes, 0))}</td><td className="px-1.5 py-1.5">{uf(deuda.reduce((s, d) => s + d.ant, 0))}</td><td className="px-1.5 py-1.5">{uf(deudaPend)}</td></tr>
              </tbody>
            </table>
            <div className="text-xs text-stone-400 mt-2">Valores de ejemplo tomados del informe; los cambios quedan guardados en este navegador.</div>
          </Panel>

          <div className="flex flex-col gap-4">
            <Panel title="RESUMEN CRÉDITO ENLACE">
              <div className="overflow-x-auto"><table className="w-full text-right">
                <thead><tr><Th className="text-left">Situación</Th><Th>Unid.</Th><Th>UF</Th></tr></thead>
                <tbody>
                  <tr><Td className="text-left">Recuperado</Td><Td>{enlace.recuperado.unidades}</Td><Td>{uf(enlace.recuperado.uf)}</Td></tr>
                  <tr><Td className="text-left">Por recuperar</Td><Td>{enlace.porRecuperar.unidades}</Td><Td>{uf(enlace.porRecuperar.uf)}</Td></tr>
                  {enlace.porMes.map((x) => <tr key={x.mes}><Td className="text-left text-stone-500 pl-5">{etiquetaMes(x.mes)}</Td><Td>{x.unidades || "–"}</Td><Td>{uf(x.uf)}</Td></tr>)}
                </tbody>
              </table></div>
            </Panel>
            <Panel title="CARTERA DE PROMESADAS">
              <div className="overflow-x-auto"><table className="w-full text-right">
                <thead><tr><Th className="text-left">Situación</Th><Th>Unid.</Th><Th>UF por cobrar</Th></tr></thead>
                <tbody>
                  <tr><Td className="text-left">Cartera sana</Td><Td>{cartera.sana.unidades}</Td><Td>{uf(cartera.sana.uf)}</Td></tr>
                  <tr><Td className="text-left">Cartera en riesgo</Td><Td>{cartera.riesgo.unidades}</Td><Td>{uf(cartera.riesgo.uf)}</Td></tr>
                  <tr><Td className="text-left">No escriturable</Td><Td>{cartera.noEscriturable.unidades}</Td><Td>{uf(cartera.noEscriturable.uf)}</Td></tr>
                </tbody>
              </table></div>
            </Panel>
          </div>
        </div>

        <Panel title="PLAN DE PAGO POR CLIENTE">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente, unidad u Opp" className="h-8 pl-8 pr-2 text-xs rounded-lg border border-[#D5DDEE] w-60" />
            </div>
            <select className={selCls} value={fEstado} onChange={(e) => setFEstado(e.target.value)}>
              <option value="todos">Todos los estados</option><option value="Escriturada">Escrituradas</option><option value="Promesada">Promesadas</option><option value="Disponible">Disponibles</option>
            </select>
            <select className={selCls} value={fCartera} onChange={(e) => setFCartera(e.target.value)}>
              <option value="todas">Toda la cartera</option><option value="sana">Sana</option><option value="riesgo">En riesgo</option><option value="noEscriturable">No escriturable</option>
            </select>
            <span className="text-xs text-stone-400 ml-auto">{lista.length} unidades</span>
          </div>
          <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
            <table className="w-full text-right">
              <thead className="sticky top-0 bg-white z-[1]"><tr><Th className="w-6" /><Th className="text-left">Unidad</Th><Th className="text-left">Cliente</Th><Th>Estado</Th><Th>Escritura</Th>{TIPOS.map((t) => <Th key={t}>{t}</Th>)}<Th>Total UF</Th><Th>Pagado</Th></tr></thead>
              <tbody>
                {lista.slice(0, 300).map((c) => {
                  const ab = abierto === c.opp;
                  const por = Object.fromEntries(c.lineas.map((l) => [l.tipo, l]));
                  return [
                    <tr key={c.opp} className="cursor-pointer hover:bg-[#F6F8FC]" onClick={() => setAbierto(ab ? null : c.opp)}>
                      <Td>{ab ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</Td>
                      <Td className="text-left font-medium text-[#13234A]">{c.unidad}</Td>
                      <Td className="text-left">{c.cliente}{c.cartera !== "sana" && <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded-full ${c.cartera === "riesgo" ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"}`}>{c.cartera === "riesgo" ? "riesgo" : "no escriturable"}</span>}</Td>
                      <Td>{c.estado}</Td><Td>{fecha(c.escritura)}</Td>
                      {TIPOS.map((t) => <Td key={t}>{por[t] ? uf(por[t].monto) : ""}</Td>)}
                      <Td className="font-semibold">{uf(c.total)}</Td><Td>{uf(c.pagado)}</Td>
                    </tr>,
                    ab && (
                      <tr key={`${c.opp}-d`}><td colSpan={7 + TIPOS.length} className="bg-[#F9FAFD] px-6 py-3 text-left">
                        <div className="text-xs font-semibold text-stone-500 mb-1">Plan de pago · Opp {c.opp}</div>
                        <table className="text-[12px]"><tbody>
                          {c.lineas.map((l) => (
                            <tr key={l.tipo}>
                              <td className="pr-6 py-0.5"><Punto tipo={l.tipo} />{TIPO_NOMBRE[l.tipo]}</td>
                              <td className="pr-6 text-right">{uf(l.monto)} UF</td>
                              <td className="pr-6">vence {fecha(l.fecha)}</td>
                              <td className={l.pagado >= l.monto - 0.0005 ? "text-emerald-600" : l.fecha < hoy && l.estado !== "Disponible" ? "text-rose-600" : "text-stone-500"}>{l.pagado >= l.monto - 0.0005 ? "pagado" : l.pagado > 0 ? `pagado ${uf(l.pagado)} UF` : l.fecha < hoy && l.estado !== "Disponible" ? "atrasado" : "por recaudar"}</td>
                            </tr>
                          ))}
                        </tbody></table>
                      </td></tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
            {lista.length > 300 && <div className="text-xs text-stone-400 py-2 text-center">Mostrando 300 de {lista.length}; usa los filtros para acotar.</div>}
          </div>
        </Panel>
      </div>
    </div>
  );
}
