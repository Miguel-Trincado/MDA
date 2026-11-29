import { useMemo, useState } from "react";
import { Search, ChevronDown, ChevronRight } from "lucide-react";
import { DOCS, resumen, buscarClientes, enAlcanceNom } from "../lib/nominacion";

const PILL = { nominado: ["Nominado", "bg-emerald-50 text-emerald-700"], por_nominar: ["Por nominar", "bg-amber-50 text-amber-700"], renuncia: ["Renuncia", "bg-rose-50 text-rose-600"] };
const IC = { ok: ["✓", "bg-emerald-50 text-emerald-700"], na: ["–", "bg-stone-100 text-stone-400"], pend: ["●", "bg-amber-50 text-amber-700"], venc: ["✕", "bg-rose-50 text-rose-600"], obs: ["!", "bg-orange-50 text-orange-600"] };
const TXT = { ok: "Cargado", na: "No aplica", pend: "Pendiente", venc: "Vencido", obs: "Con observación" };

export default function NominacionAgente({ nomin, hoy, ejecutivo }) {
  const base = useMemo(() => enAlcanceNom(nomin || [], ejecutivo), [nomin, ejecutivo]);
  const S = useMemo(() => resumen(base, hoy), [base, hoy]);
  const [q, setQ] = useState("");
  const [f, setF] = useState("por_nominar");
  const [docF, setDocF] = useState("");
  const [abierto, setAbierto] = useState(null);

  const porDoc = useMemo(() => {
    const m = {};
    S.ev.filter((o) => o.e.estado === "por_nominar").forEach((o) => o.e.faltan.forEach((x) => { m[x.corto] = (m[x.corto] || 0) + 1; }));
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [S]);

  const filtros = [
    ["por_nominar", "Por nominar", S.porNominar.length],
    ["faltantes", "Con documentos faltantes", S.porNominar.filter((o) => o.e.faltan.length).length],
    ["listos", "Listos para nominar", S.listos.length],
    ["nominado", "Nominados", S.nominados.length],
    ["renuncia", "Renuncias", S.renuncias.length],
    ["todos", "Todos", S.ev.length],
  ];
  const proyectos = useMemo(() => [...new Set(base.map((r) => r.proyecto).filter(Boolean))].sort(), [base]);
  const [proy, setProy] = useState("");
  const busqueda = useMemo(() => (q.trim() ? buscarClientes(base, q) : null), [q, base]);
  const lista = useMemo(() => {
    let L;
    if (busqueda) {
      const ruts = new Set(busqueda.lista.map((r) => r.rut));
      L = S.ev.filter((o) => ruts.has(o.r.rut) && (!proy || o.r.proyecto === proy));
    } else {
      L = f === "por_nominar" ? S.porNominar : f === "faltantes" ? S.porNominar.filter((o) => o.e.faltan.length) : f === "listos" ? S.listos : f === "nominado" ? S.nominados : f === "renuncia" ? S.renuncias : S.ev;
      if (docF) L = L.filter((o) => o.e.faltan.some((x) => x.corto === docF));
      if (proy) L = L.filter((o) => o.r.proyecto === proy);
    }
    return L;
  }, [busqueda, f, docF, S, proy]);

  if (!base.length) return <p className="text-sm text-stone-500 py-4">No hay clientes de Nominación para mostrar (o tu usuario no tiene acceso a ese menú). Carga la planilla en Nominación o promesa unidades de Sendero en el Aval.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative"><Search size={15} className="absolute left-3 top-3.5 text-stone-400" /><input className="w-full h-11 pl-9 pr-3 rounded-xl border border-[#D5DDEE] text-sm" placeholder="Busca por nombre, apellido o parte del RUT (ej.: juana, 1705430)" value={q} onChange={(e) => { setQ(e.target.value); setAbierto(null); }} /></div>
      {proyectos.length > 1 && <select className="h-10 px-3 rounded-xl border border-[#D5DDEE] text-sm bg-white" value={proy} onChange={(e) => setProy(e.target.value)}><option value="">Todos los proyectos</option>{proyectos.map((p) => <option key={p}>{p}</option>)}</select>}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-[#F4F7FD] py-2"><div className="font-display text-xl text-[#13234A]">{S.total}</div><div className="text-[10px] tracking-wider text-stone-500">ACTIVOS</div></div>
        <div className="rounded-xl bg-emerald-50 py-2"><div className="font-display text-xl text-emerald-700">{S.nominados.length}</div><div className="text-[10px] tracking-wider text-stone-500">NOMINADOS</div></div>
        <div className="rounded-xl bg-amber-50 py-2"><div className="font-display text-xl text-amber-700">{S.porNominar.length}</div><div className="text-[10px] tracking-wider text-stone-500">POR NOMINAR</div></div>
      </div>
      {!q.trim() && (
        <>
          <div className="flex flex-wrap gap-1.5">{filtros.map(([k, t, n]) => <button key={k} onClick={() => { setF(k); setDocF(""); setAbierto(null); }} className={`text-xs px-3 py-1.5 rounded-full border ${f === k ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "border-[#1E5AA8] text-[#1E5AA8] hover:bg-[#EAF1FF]"}`}>{t} ({n})</button>)}</div>
          {porDoc.length > 0 && (
            <div>
              <div className="text-[10.5px] font-extrabold tracking-wider text-[#13234A] mb-1">QUIÉNES NO TIENEN CADA DOCUMENTO (por nominar)</div>
              <div className="flex flex-wrap gap-1.5">{porDoc.map(([d, n]) => <button key={d} onClick={() => { setDocF(docF === d ? "" : d); setF("por_nominar"); setAbierto(null); }} className={`text-[11.5px] px-2.5 py-1 rounded-full border ${docF === d ? "bg-rose-600 text-white border-rose-600" : "border-[#D5DDEE] text-stone-600 bg-white hover:bg-[#F4F7FD]"}`}>{d} · {n}</button>)}</div>
            </div>
          )}
        </>
      )}
      {busqueda?.parcial && lista.length > 0 && <div className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">No hay coincidencia exacta con todo lo que escribiste. Estas son las más parecidas (por nombre aproximado o parte del RUT).</div>}
      <div className="text-xs text-stone-400">{lista.length} cliente{lista.length === 1 ? "" : "s"}{docF && !q.trim() ? ` sin “${docF}”` : ""} · búsqueda sin IA, gratis</div>
      <div className="flex flex-col gap-2 max-h-[520px] overflow-auto pr-1">
        {!lista.length && <p className="text-sm text-stone-500 py-4">{q.trim() ? "No encontré nada parecido. Prueba con otra parte del nombre o con 3 o más dígitos del RUT." : "No hay clientes en este grupo."}</p>}
        {lista.slice(0, 150).map(({ r, e }) => {
          const abre = abierto === r.rut || (q.trim() && lista.length <= 2);
          const [pt, pc] = PILL[e.estado];
          return (
            <div key={r.rut} className="border border-[#EEF1F8] rounded-xl bg-white">
              <button onClick={() => setAbierto(abre ? null : r.rut)} className="w-full text-left p-3 flex items-start gap-2">
                {abre ? <ChevronDown size={15} className="mt-0.5 shrink-0 text-stone-400" /> : <ChevronRight size={15} className="mt-0.5 shrink-0 text-stone-400" />}
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-2"><span className="font-semibold text-[13px] text-[#13234A]">{r.nombre}</span><span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap h-fit ${pc}`}>{pt}</span></div>
                  <div className="text-[11.5px] text-stone-400">{r.rut}{r.proyecto ? ` · ${r.proyecto}` : ""}{r.programa ? ` · ${r.programa}` : ""}{r.ejecutivo ? ` · ej. ${r.ejecutivo}` : ""}</div>
                  <div className={`text-[12.5px] mt-1 ${e.faltan.length && e.estado !== "renuncia" ? "text-amber-800" : "text-emerald-700"}`}>{e.estado === "renuncia" ? "Renunció" : e.faltan.length ? `Falta: ${e.faltan.map((x) => `${x.corto} (${x.motivo})`).join(", ")}` : e.estado === "nominado" ? "Nominado y con todo al día" : "Carpeta completa: lista para nominar"}</div>
                </div>
              </button>
              {abre && (
                <div className="px-3 pb-3 border-t border-[#F0F3FA] text-[12.5px]">
                  <div className="text-[10.5px] font-extrabold tracking-wider text-[#13234A] mt-2 mb-1">DOCUMENTOS DE LA POSTULACIÓN</div>
                  {DOCS.map((d, i) => { const x = e.x.ds[i]; const [ic, cl] = IC[x.t]; return <div key={i} className="flex gap-2 items-start py-1 border-t border-[#F6F8FC] first:border-0"><span className={`w-5 h-5 shrink-0 rounded-full inline-flex items-center justify-center text-[11px] font-bold ${cl}`}>{ic}</span><span className="flex-1">{d.nom}<span className="text-stone-400"> · {TXT[x.t]}{x.note && x.note !== "Sin cargar" ? `: ${x.note}` : ""}</span></span></div>; })}
                  <div className="flex gap-2 items-start py-1 border-t border-[#F6F8FC]"><span className={`w-5 h-5 shrink-0 rounded-full inline-flex items-center justify-center text-[11px] font-bold ${e.credOk ? IC.ok[1] : IC.pend[1]}`}>{e.credOk ? "✓" : "●"}</span><span className="flex-1">Aprobación de crédito<span className="text-stone-400"> · {e.credito}</span></span></div>
                  <div className="text-stone-500 mt-2 leading-6">
                    Ingresado a SERVIU: {r.serv || "no"} · Carpeta: {r.carpeta || "—"} {r.obs2 || ""} · Cartón físico: {r.carton || "—"}<br />
                    Programa: {r.programa || "—"} · Marca: {r.marca || "—"} · Modelo: {r.modelo || "—"}{r.telefono ? ` · Tel.: ${r.telefono}` : ""}{r.email ? ` · ${r.email}` : ""}
                    {r.observacion ? <><br />Obs.: {r.observacion}</> : null}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {lista.length > 150 && <p className="text-xs text-stone-400 text-center py-2">Se muestran 150 de {lista.length}. Usa la búsqueda para acotar.</p>}
      </div>
    </div>
  );
}
