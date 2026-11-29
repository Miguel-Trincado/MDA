import { useEffect, useMemo, useState } from "react";
import { Search, CheckCircle2, Circle } from "lucide-react";
import { fetchConocimientoAgente } from "../lib/db";
import { fragmentosProcedimiento } from "../lib/procedimiento";
import { buscar, fragmentar, tokens, norm } from "../lib/buscador";
import { revisarUnidad } from "../lib/agenteEscrituracion";
import { fmtLarga } from "../lib/escrituracion";
import NominacionAgente from "./NominacionAgente";

const SUG = ["requisitos del banco", "reparos del CBR", "alzamiento de hipoteca", "control antes de la notaría", "tasación", "firma del cliente"];
const COL = { ok: "bg-emerald-50 text-emerald-700", warn: "bg-amber-50 text-amber-700", bad: "bg-rose-50 text-rose-600", pend: "bg-stone-100 text-stone-500" };

function Resaltado({ texto, q }) {
  const ts = tokens(q);
  if (!ts.length) return texto;
  const re = new RegExp(`(${ts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "i");
  return texto.split(/(\s+)/).map((w, i) => (re.test(norm(w)) ? <mark key={i} className="bg-yellow-100 rounded px-0.5">{w}</mark> : w));
}

export default function AgenteLibre({ filas, cfg, hoy, proyecto, onAbrir, unidadInicial, nomin = [], ejecutivo = "" }) {
  const [modo, setModo] = useState("buscar");
  const [q, setQ] = useState("");
  const [fichas, setFichas] = useState([]);
  const [clave, setClave] = useState(unidadInicial || "");
  useEffect(() => { fetchConocimientoAgente().then((l) => setFichas(l.filter((x) => x.activo))).catch(() => setFichas([])); }, []);
  const fuentes = useMemo(() => [
    ...fragmentosProcedimiento(),
    ...fichas.flatMap((f) => fragmentar(f.contenido).map((t) => ({ fuente: `Conocimiento · ${f.categoria || "General"}`, titulo: f.titulo, texto: t }))),
  ], [fichas]);
  const res = useMemo(() => buscar(q, fuentes), [q, fuentes]);
  const f = filas.find((x) => x.c.clave === clave);
  const rev = useMemo(() => (f ? revisarUnidad({ c: f.c, k: f.k, cfg, hoy, proyecto }) : null), [f, cfg, hoy, proyecto]);
  const Tab = ({ k, t }) => <button onClick={() => setModo(k)} className={`h-9 px-4 text-sm rounded-xl border ${modo === k ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "bg-white text-stone-600 border-[#D5DDEE]"}`}>{t}</button>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2"><Tab k="buscar" t="Buscar en el conocimiento" /><Tab k="unidad" t="Revisar una unidad" /><Tab k="nom" t="Nominación" /></div>
      {modo === "buscar" ? (
        <>
          <div className="relative"><Search size={15} className="absolute left-3 top-3.5 text-stone-400" /><input className="w-full h-11 pl-9 pr-3 rounded-xl border border-[#D5DDEE] text-sm" placeholder="Busca en el procedimiento y en lo que le enseñaste (ej.: reparos del CBR)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!q && <div className="flex flex-wrap gap-2">{SUG.map((s) => <button key={s} onClick={() => setQ(s)} className="text-xs px-3 py-1.5 rounded-full border border-[#1E5AA8] text-[#1E5AA8] hover:bg-[#EAF1FF]">{s}</button>)}</div>}
          <div className="text-xs text-stone-400">{fuentes.length} fragmentos disponibles · búsqueda sin IA, gratis</div>
          <div className="flex flex-col gap-2 max-h-[520px] overflow-auto pr-1">
            {q && !res.length && <p className="text-sm text-stone-500 py-4">No encontré nada. Prueba con otras palabras, o agrega ese conocimiento en “Enseñar al agente”.</p>}
            {res.map((r, i) => (
              <div key={i} className="border border-[#EEF1F8] rounded-xl p-3 bg-white">
                <div className="flex justify-between gap-2 text-[11px]"><span className="font-bold text-[#1E5AA8]">{r.fuente}</span><span className="text-stone-400">coincide {Math.round(r.cubre * 100)}% de tus palabras</span></div>
                <div className="font-semibold text-[#13234A] text-[13px] mt-0.5">{r.titulo}</div>
                <div className="text-[13px] text-stone-700 whitespace-pre-wrap mt-1 leading-relaxed"><Resaltado texto={r.texto} q={q} /></div>
              </div>))}
          </div>
        </>
      ) : modo === "nom" ? (
        <NominacionAgente nomin={nomin} hoy={hoy} ejecutivo={ejecutivo} />
      ) : (
        <>
          <select className="h-11 px-3 rounded-xl border border-[#D5DDEE] text-sm bg-white" value={clave} onChange={(e) => setClave(e.target.value)}><option value="">Elige una unidad…</option>{filas.map(({ c }) => <option key={c.clave} value={c.clave}>{c.unidad || c.clave} · {c.cliente}</option>)}</select>
          {rev && f && (
            <div className="flex flex-col gap-3 max-h-[520px] overflow-auto pr-1 text-[13px]">
              <div className="border border-[#EEF1F8] rounded-xl p-3 bg-white">
                <div className="font-semibold text-[#13234A]">{f.k.estado === "done" ? "Proceso terminado" : `Paso actual: ${f.k.actual.n}. ${f.k.actual.nom}`}</div>
                <div className="text-stone-500 mt-0.5">{f.k.estado === "done" ? "" : `Etapa ${f.k.actual.e + 1} · ${f.k.dias}/${f.k.sla} d · vence ${fmtLarga(f.k.venc)} · avance ${f.k.hechos}/${f.k.total}`}</div>
                <button onClick={() => onAbrir(c_(f))} className="mt-2 text-xs text-[#1E5AA8] underline">Abrir ficha de la unidad</button>
              </div>
              <div className="border border-[#EEF1F8] rounded-xl p-3 bg-white">
                <div className="flex justify-between"><b className="text-[#13234A] text-[11px] tracking-wider">CONTROL PREVIO A NOTARÍA</b><span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${rev.listoNotaria ? COL.ok : COL.warn}`}>{rev.listoNotaria ? "Listo para enviar" : "Aún no"}</span></div>
                {rev.controlPrevio.map((x) => <div key={x.t} className="flex gap-2 py-1.5 border-t border-[#F0F3FA] first:border-0 mt-1">{x.ok ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : <Circle size={16} className="text-amber-500 shrink-0 mt-0.5" />}<div><div className={x.ok ? "" : "text-[#13234A] font-medium"}>{x.t}</div><div className="text-xs text-stone-400">{x.det}</div></div></div>)}
              </div>
              <div className="border border-[#EEF1F8] rounded-xl p-3 bg-white">
                <b className="text-[#13234A] text-[11px] tracking-wider">FALTA / POR REVISAR</b>
                {rev.faltantes.length ? rev.faltantes.map((x) => <div key={x} className="py-1 text-stone-700">• {x}</div>) : <div className="py-1 text-emerald-700">Nada pendiente en documentos ni datos de la unidad.</div>}
              </div>
              <div className="border border-[#EEF1F8] rounded-xl p-3 bg-white">
                <b className="text-[#13234A] text-[11px] tracking-wider">ETAPA 5 · NOTARÍA Y CBR</b>
                {rev.e5.map((p) => <div key={p.n} className="flex gap-2 py-1 border-t border-[#F0F3FA] first:border-0 mt-0.5">{p.fin ? <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" /> : <Circle size={15} className="text-stone-300 shrink-0 mt-0.5" />}<span>{p.n}. {p.nom} <span className="text-xs text-stone-400">· {p.resp}{p.fin ? ` · ${fmtLarga(p.fin)}` : ""}</span></span></div>)}
                <p className="text-[11px] text-stone-400 mt-2">Recuerda: la fecha de salida del CBR no confirma por sí sola la inscripción; verifica el resultado y la copia de inscripción.</p>
              </div>
              {rev.fechas.length > 0 && <div className="border border-[#EEF1F8] rounded-xl p-3 bg-white"><b className="text-[#13234A] text-[11px] tracking-wider">FECHAS LÍMITE</b>{rev.fechas.map((x) => <div key={x.nom} className="flex justify-between py-1"><span>{x.nom}<span className="text-xs text-stone-400"> {x.d ? fmtLarga(x.d) : "sin fecha"}{x.holgura !== null ? ` · holgura proyectada ${x.holgura} d` : ""}</span></span><span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${COL[x.est]}`}>{x.d ? (x.rest < 0 ? "Venció" : `${x.rest} d`) : "—"}</span></div>)}</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
const c_ = (f) => f.c.clave;
