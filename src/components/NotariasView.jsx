import { useEffect, useMemo, useState } from "react";
import { Search, Download, ArrowUp, ArrowDown, X } from "lucide-react";
import { cargarNotarias, filtrarNotarias, norm } from "../lib/notarias";
import { descargarBlob } from "../lib/zip";

const TIPOS = [["Notaría", "Notarías"], ["Conservador", "Conservadores"], ["Archivero", "Archiveros"], ["todos", "Todos"]];
const COLS = [
  { k: "reg", t: "Región", w: "w-[70px]", v: (x) => x.reg },
  { k: "titulo", t: "Notaría / Oficio", w: "min-w-[210px]", v: (x) => x.titulo },
  { k: "titular", t: "Titular", w: "min-w-[190px]", v: (x) => x.titular },
  { k: "dir", t: "Dirección", w: "min-w-[210px]", v: (x) => x.dir },
  { k: "comuna", t: "Comuna", w: "min-w-[110px]", v: (x) => x.comuna },
  { k: "tel", t: "Teléfonos", w: "min-w-[150px]", v: (x) => x.tel.join(" / ") },
  { k: "mail", t: "Correos", w: "min-w-[210px]", v: (x) => x.mail.join(", ") },
  { k: "jur", t: "Jurisdicción", w: "min-w-[220px]", v: (x) => x.jur },
];
const inp = "h-9 px-2.5 text-sm rounded-lg border border-[#D5DDEE] bg-white outline-none focus:border-[#0F3D66]";

export default function NotariasView({ avisar }) {
  const [datos, setDatos] = useState(null);
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState("Notaría");
  const [region, setRegion] = useState("");
  const [comuna, setComuna] = useState("");
  const [orden, setOrden] = useState({ k: null, dir: 1 });

  useEffect(() => { cargarNotarias().then(setDatos).catch(() => avisar?.("No se pudo cargar el directorio de notarías")); }, []);

  const lista = useMemo(() => {
    if (!datos) return [];
    const l = filtrarNotarias(datos.items, q, { tipo, region, comuna });
    if (!orden.k) return l;
    const col = COLS.find((c) => c.k === orden.k);
    return [...l].sort((a, b) => String(col.v(a)).localeCompare(String(col.v(b)), "es", { numeric: true, sensitivity: "base" }) * orden.dir);
  }, [datos, q, tipo, region, comuna, orden]);

  const comunas = useMemo(() => {
    if (!datos) return [];
    const base = datos.items.filter((x) => (!region || x.region === region) && (tipo === "todos" || x.tipos.includes(tipo)));
    return [...new Set(base.map((x) => x.comuna).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  }, [datos, region, tipo]);
  const cuenta = (t) => (datos ? datos.items.filter((x) => t === "todos" || x.tipos.includes(t)).length : 0);

  function ordenarPor(k) { setOrden((o) => (o.k === k ? (o.dir === 1 ? { k, dir: -1 } : { k: null, dir: 1 }) : { k, dir: 1 })); }
  const limpiar = () => { setQ(""); setRegion(""); setComuna(""); setTipo("Notaría"); setOrden({ k: null, dir: 1 }); };
  const hayFiltros = q || region || comuna || tipo !== "Notaría" || orden.k;

  async function descargar() {
    try {
      const XLSX = await import("xlsx");
      const filas = lista.map((x) => ({ Región: x.region, "Notaría / Oficio": x.titulo, Titular: x.titular + (x.interino && !/interin/i.test(x.titular) ? " (interino)" : ""), Dirección: x.dir, Comuna: x.comuna, Teléfonos: x.tel.join(" / "), Correos: x.mail.join(", "), Jurisdicción: x.jur, Observación: x.nota }));
      const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ Región: "Sin resultados" }]);
      ws["!cols"] = [28, 40, 34, 44, 18, 32, 38, 50, 30].map((w) => ({ wch: w }));
      ws["!autofilter"] = { ref: `A1:I${Math.max(filas.length, 1) + 1}` };
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Notarías");
      const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      descargarBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `Notarias_${norm(tipo === "todos" ? "directorio" : tipo)}${region ? "_" + norm(region).replace(/\s+/g, "_").slice(0, 20) : ""}.xlsx`);
      avisar?.(`Excel descargado (${lista.length} fichas)`);
    } catch (e) { avisar?.(`No se pudo generar el Excel: ${e.message}`); }
  }

  return (
    <div className="bg-white border border-[#EEF1F8] rounded-2xl shadow-card p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className={`${inp} pl-8 w-[340px] max-w-full`} placeholder="Buscar notaría, titular, comuna, dirección, teléfono o correo" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={inp} value={region} onChange={(e) => { setRegion(e.target.value); setComuna(""); }}>
          <option value="">Todas las regiones</option>
          {datos?.regiones.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select className={inp} value={comuna} onChange={(e) => setComuna(e.target.value)}>
          <option value="">Todas las comunas</option>
          {comunas.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {hayFiltros && <button onClick={limpiar} className="h-9 px-3 text-xs rounded-lg border border-[#D5DDEE] bg-white hover:bg-[#F6F8FC] inline-flex items-center gap-1"><X size={13} /> Limpiar</button>}
        <button onClick={descargar} disabled={!lista.length} className="ml-auto h-9 px-4 text-sm rounded-lg border border-[#0F3D66] text-[#0F3D66] bg-white hover:bg-[#EEF4FA] disabled:opacity-40 inline-flex items-center gap-2"><Download size={15} /> Descargar Excel ({lista.length})</button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {TIPOS.map(([k, n]) => (
          <button key={k} onClick={() => { setTipo(k); setComuna(""); }} className={`h-8 px-3 text-xs rounded-full border ${tipo === k ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "bg-white text-stone-600 border-[#D5DDEE] hover:bg-[#F6F8FC]"}`}>
            {n} <span className={tipo === k ? "text-[#b8cde3]" : "text-stone-400"}>{cuenta(k)}</span>
          </button>
        ))}
        <span className="text-xs text-stone-400 ml-auto">{datos ? `${lista.length} de ${datos.items.length} fichas del directorio` : "Cargando…"}</span>
      </div>

      <div className="overflow-auto max-h-[62vh] border border-[#E3E9F5] rounded-lg">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-[1]">
            <tr>
              {COLS.map((c) => (
                <th key={c.k} onClick={() => ordenarPor(c.k)} className={`${c.w} bg-[#0F3D66] text-white text-left text-[11px] font-semibold uppercase tracking-wide px-2 py-2 border border-[#2a5886] cursor-pointer select-none whitespace-nowrap`}>
                  <span className="inline-flex items-center gap-1">{c.t}{orden.k === c.k && (orden.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!datos ? <tr><td colSpan={COLS.length} className="text-center text-stone-400 py-10">Cargando directorio…</td></tr>
              : lista.length === 0 ? <tr><td colSpan={COLS.length} className="text-center text-stone-400 py-10">No hay fichas con esos filtros.</td></tr>
              : lista.map((x, i) => (
                <tr key={x.id} className={`${i % 2 ? "bg-[#F6F8FC]" : "bg-white"} hover:bg-[#EAF1FF]`}>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top font-semibold text-[#0F3D66]" title={x.region}>{x.reg}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top font-medium text-[#13234A]">
                    {x.titulo}
                    {x.nota && <div className="text-[11px] font-normal text-amber-700 mt-0.5">{x.nota}</div>}
                  </td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top">{x.titular}{x.interino && !/interin/i.test(x.titular) && <span className="ml-1 text-[10px] bg-amber-50 text-amber-700 rounded-full px-1.5">interino</span>}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top">{x.dir}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top">{x.comuna}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top whitespace-nowrap">{x.tel.map((t, j) => <div key={j}>{t}</div>)}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top">{x.mail.map((m, j) => <div key={j}><a className="text-[#1E5AA8] hover:underline break-all" href={`mailto:${m}`}>{m}</a></div>)}</td>
                  <td className="px-2 py-1.5 border border-[#E3E9F5] align-top text-stone-500 text-xs">{x.jur}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-stone-400 mt-2">Directorio entregado en el Excel «Notarias»; algunos datos pueden estar desactualizados. Clic en un encabezado para ordenar. El agente también responde estos datos.</div>
    </div>
  );
}
