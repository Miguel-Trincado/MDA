import { useEffect, useState } from "react";
import { Plus, Save, Trash2, FileText } from "lucide-react";
import { supabase } from "../supabaseClient";
import { fetchConocimientoAgente, guardarConocimientoAgente, eliminarConocimientoAgente, fetchPropuestasAgente, actualizarPropuestaAgente, fetchBitacoraAgente } from "../lib/db";

const LIMITE = 40000;
const CATEGORIAS = ["General", "Legal", "Banco", "Notaría", "CBR", "Municipal y otros", "Modalidades"];
const BANCOS = ["BancoEstado", "Banco de Chile", "Santander", "BCI", "Scotiabank", "Itaú", "Banco Falabella", "Mutuarias"];
const PLANTILLA_BANCO = (b) => `Requisitos documentales de ${b}:\n\nFormato y revisión del borrador de escritura:\n\nCondiciones de aprobación del crédito y su vigencia:\n\nInstrucciones de firma y desembolso:\n\nAlzamiento de hipotecas (cuando corresponda):\n\nContacto / ejecutivo del banco y plazos habituales:\n\nFuente y fecha de actualización de esta información:\n`;
export default function EnsenarAgente({ avisar }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function cargar() {
    try { setItems(await fetchConocimientoAgente()); setError(""); } catch (e) { setError(e.message || "Error"); setItems([]); }
  }
  const [props, setProps] = useState([]);
  const [filtro, setFiltro] = useState("");
  const [bitacora, setBitacora] = useState(null);
  async function verBitacora() { try { setBitacora(await fetchBitacoraAgente()); } catch (e) { avisar(`No se pudo leer la bitácora: ${e.message}`); } }
  async function crearBancos() {
    const existentes = new Set((items || []).map((x) => x.titulo.toLowerCase()));
    const nuevos = BANCOS.filter((b) => !existentes.has(`banco: ${b}`.toLowerCase()));
    if (!nuevos.length) { avisar("Las fichas de bancos ya existen"); return; }
    setOcupado(true);
    try { for (const b of nuevos) await guardarConocimientoAgente({ titulo: `Banco: ${b}`, categoria: "Banco", contenido: PLANTILLA_BANCO(b), activo: false, orden: 500 }); await cargar(); avisar(`${nuevos.length} fichas creadas (inactivas hasta que las completes y actives)`); } catch (e) { avisar(`No se pudo: ${e.message}`); }
    setOcupado(false);
  }
  async function cargarProps() { try { setProps(await fetchPropuestasAgente()); } catch { setProps([]); } }
  useEffect(() => { cargar(); cargarProps(); }, []);
  const pend = props.filter((p) => p.estado === "pendiente");
  const propuestas = pend.filter((p) => p.tipo === "conocimiento");
  const negativas = pend.filter((p) => p.tipo === "valoracion" && p.valor === -1);
  const positivas = props.filter((p) => p.tipo === "valoracion" && p.valor === 1).length;
  async function aprobar(p) {
    try { await guardarConocimientoAgente({ titulo: p.titulo, contenido: p.contenido, activo: true, orden: 999 }); await actualizarPropuestaAgente(p.id, "aprobada"); await cargar(); await cargarProps(); avisar("Aprobada: el agente ya la usa"); } catch (e) { avisar(`No se pudo: ${e.message}`); }
  }
  async function resolver(p, estado) { try { await actualizarPropuestaAgente(p.id, estado); await cargarProps(); } catch (e) { avisar(`No se pudo: ${e.message}`); } }
  function corregir(p) {
    setItems((l) => [...(l || []), { titulo: `Corrección: ${(p.pregunta || "").slice(0, 60)}`, contenido: `Pregunta: ${p.pregunta || ""}\nQué estuvo mal: ${p.comentario || "(sin comentario)"}\nRespuesta correcta: `, activo: true, _sucio: true }]);
    resolver(p, "revisada");
    avisar("Se agregó una ficha abajo para que escribas la respuesta correcta");
  }
  const set = (i, patch) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...patch, _sucio: true } : x)));
  const usados = (items || []).filter((x) => x.activo).reduce((a, x) => a + (x.contenido?.length || 0) + (x.titulo?.length || 0), 0);

  async function guardar(i) {
    const k = items[i];
    if (!k.titulo?.trim()) { avisar("Ponle un título"); return; }
    setOcupado(true);
    try { await guardarConocimientoAgente({ ...k, orden: i }); avisar("Guardado. El agente ya lo usa."); await cargar(); } catch (e) { avisar(`No se pudo guardar: ${e.message}`); }
    setOcupado(false);
  }
  async function borrar(i) {
    const k = items[i];
    if (!k.id) { setItems((l) => l.filter((_, j) => j !== i)); return; }
    if (!window.confirm(`¿Eliminar “${k.titulo}”?`)) return;
    try { await eliminarConocimientoAgente(k.id); await cargar(); avisar("Eliminado"); } catch (e) { avisar(`No se pudo eliminar: ${e.message}`); }
  }
  async function desdeArchivo(i, file) {
    if (!file) return;
    const titulo = items[i].titulo || file.name.replace(/\.[^.]+$/, "");
    if (/\.pdf$/i.test(file.name)) {
      if (file.size > 3_000_000) { avisar("El PDF pesa más de 3 MB: divídelo en partes"); return; }
      setOcupado(true); avisar("Leyendo el PDF… puede tardar hasta un minuto");
      try {
        const datos = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(file); });
        const { data: s } = await supabase.auth.getSession();
        const r = await fetch("/api/agente-escrituracion", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` }, body: JSON.stringify({ modo: "extraer", adjuntos: [{ nombre: file.name, tipo: "application/pdf", datos }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "No se pudo leer el PDF");
        set(i, { contenido: j.texto, titulo });
        avisar(j.truncado ? "PDF leído solo en parte (muy extenso): divídelo en partes. Revisa el texto y guarda." : "PDF leído. Revisa el texto y guarda.");
      } catch (e) { avisar(`No se pudo leer el PDF: ${e.message}`); }
      setOcupado(false);
      return;
    }
    set(i, { contenido: await file.text(), titulo });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">No se pudo leer ({error}). Si es la primera vez, falta ejecutar la migración v207 en Supabase.</p>}
      <div className="bg-white border border-[#EEF1F8] rounded-2xl p-4 shadow-card flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm text-stone-600 max-w-3xl">Aquí le enseñas al agente: procedimientos internos, reglas, aclaraciones, preguntas frecuentes. Lo que dejes <b>activo</b> lo usa en la siguiente consulta; si contradice el procedimiento base, prevalece lo tuyo. No escribas claves ni datos sensibles.<div className="text-xs text-stone-400 mt-1">Conocimiento activo: {usados.toLocaleString("es-CL")} caracteres. {usados <= LIMITE ? "El agente lo lee completo en cada consulta." : "Es extenso: el agente usa la búsqueda inteligente y lee solo los fragmentos más relevantes a cada pregunta (más el índice de fichas)."} Sin tope práctico: cada ficha se parte en fragmentos automáticamente.</div></div>
        <button onClick={crearBancos} disabled={ocupado} className="h-11 px-4 inline-flex items-center gap-2 text-sm rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] disabled:opacity-40">Crear fichas por banco</button>
        <button onClick={() => setItems((l) => [...(l || []), { titulo: "", contenido: "", categoria: filtro || "General", activo: true, _sucio: true }])} className="h-11 px-4 inline-flex items-center gap-2 text-sm rounded-xl bg-[#0F3D66] hover:bg-[#1E5AA8] text-white"><Plus size={15} /> Agregar conocimiento</button>
      </div>
      {(propuestas.length > 0 || negativas.length > 0) && (
        <div className="bg-white border border-[#1E5AA8]/40 rounded-2xl p-4 shadow-card">
          <div className="text-[11px] font-extrabold tracking-wider text-[#13234A] mb-2">RETROALIMENTACIÓN POR REVISAR ({propuestas.length + negativas.length}) · 👍 recibidos: {positivas}</div>
          {propuestas.map((p) => (
            <div key={p.id} className="border border-[#EEF1F8] rounded-xl p-3 mb-2 text-sm">
              <div className="font-semibold text-[#13234A]">Propuesta: {p.titulo} <span className="text-xs font-normal text-stone-400">de {p.autor_email || "usuario"}</span></div>
              <div className="text-stone-600 whitespace-pre-wrap mt-1">{p.contenido}</div>
              <div className="flex gap-2 mt-2"><button onClick={() => aprobar(p)} className="h-8 px-3 rounded-xl bg-[#0F3D66] text-white text-xs">Aprobar y enseñar</button><button onClick={() => resolver(p, "rechazada")} className="h-8 px-3 rounded-xl border border-[#D5DDEE] text-xs text-stone-600">Rechazar</button></div>
            </div>))}
          {negativas.map((p) => (
            <div key={p.id} className="border border-rose-100 rounded-xl p-3 mb-2 text-sm">
              <div className="font-semibold text-rose-600">👎 {p.autor_email || "usuario"}: {p.comentario || "sin comentario"}</div>
              <div className="text-xs text-stone-500 mt-1"><b>Pregunta:</b> {p.pregunta}</div>
              <div className="text-xs text-stone-500 mt-1 whitespace-pre-wrap"><b>Respuesta:</b> {(p.respuesta || "").slice(0, 600)}</div>
              <div className="flex gap-2 mt-2"><button onClick={() => corregir(p)} className="h-8 px-3 rounded-xl bg-[#0F3D66] text-white text-xs">Enseñar corrección</button><button onClick={() => resolver(p, "revisada")} className="h-8 px-3 rounded-xl border border-[#D5DDEE] text-xs text-stone-600">Marcar revisada</button></div>
            </div>))}
        </div>)}
      <div className="flex gap-1.5 flex-wrap">{["", ...CATEGORIAS].map((c) => <button key={c} onClick={() => setFiltro(c)} className={`h-8 px-3 rounded-full text-xs border ${filtro === c ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "bg-white text-stone-500 border-[#D5DDEE]"}`}>{c || "Todas"}{c ? ` (${(items || []).filter((x) => (x.categoria || "General") === c).length})` : ""}</button>)}</div>
      {items === null && <p className="text-sm text-stone-500 py-6 text-center">Cargando…</p>}
      {items?.map((k, i) => (filtro && (k.categoria || "General") !== filtro) ? null : (
        <div key={k.id ?? `n${i}`} className="bg-white border border-[#EEF1F8] rounded-2xl p-4 shadow-card">
          <div className="flex gap-2 items-center flex-wrap mb-2">
            <input className="h-9 flex-1 min-w-[220px] px-2.5 rounded-lg border border-[#D5DDEE] text-sm font-semibold" placeholder="Título (ej.: Reglas de reparos del CBR)" value={k.titulo} onChange={(e) => set(i, { titulo: e.target.value })} />
            <select className="h-9 px-2 rounded-lg border border-[#D5DDEE] text-xs bg-white" value={k.categoria || "General"} onChange={(e) => set(i, { categoria: e.target.value })}>{CATEGORIAS.map((c) => <option key={c}>{c}</option>)}</select>
            <label className="text-xs text-stone-600 flex items-center gap-1.5"><input type="checkbox" checked={k.activo} onChange={(e) => set(i, { activo: e.target.checked })} /> Activo</label>
            <label className="h-9 px-3 text-xs rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] inline-flex items-center gap-1.5 cursor-pointer"><FileText size={13} /> Cargar .txt / .md / .pdf<input type="file" accept=".txt,.md,.pdf,text/plain,application/pdf" hidden onChange={(e) => desdeArchivo(i, e.target.files[0])} /></label>
          </div>
          <textarea className="w-full min-h-[140px] rounded-xl border border-[#D5DDEE] p-2.5 text-sm" placeholder="Escribe o pega aquí lo que el agente debe saber…" value={k.contenido} onChange={(e) => set(i, { contenido: e.target.value })} />
          <div className="flex justify-between items-center mt-2">
            <span className="text-xs text-stone-400">{(k.contenido || "").length.toLocaleString("es-CL")} caracteres{k._sucio ? " · sin guardar" : ""}</span>
            <div className="flex gap-2">
              <button onClick={() => borrar(i)} className="h-9 px-3 text-xs rounded-xl border border-rose-300 text-rose-600 bg-white inline-flex items-center gap-1.5"><Trash2 size={13} /> Eliminar</button>
              <button disabled={ocupado || !k._sucio} onClick={() => guardar(i)} className="h-9 px-3 text-xs rounded-xl bg-[#0F3D66] text-white disabled:opacity-40 inline-flex items-center gap-1.5"><Save size={13} /> Guardar</button>
            </div>
          </div>
        </div>
      ))}
      {items?.length === 0 && !error && <p className="text-sm text-stone-400 text-center py-6">Aún no hay conocimiento adicional. Agrega el primero.</p>}
      <div className="bg-white border border-[#EEF1F8] rounded-2xl p-4 shadow-card">
        <div className="flex items-center justify-between"><div className="text-[11px] font-extrabold tracking-wider text-[#13234A]">BITÁCORA DEL AGENTE (últimas 200)</div><button onClick={verBitacora} className="h-8 px-3 text-xs rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white">{bitacora ? "Actualizar" : "Ver bitácora"}</button></div>
        {bitacora && <div className="mt-2 max-h-[420px] overflow-auto">{bitacora.map((b) => <div key={b.id} className="border-b border-[#F0F3FA] py-2 text-xs"><span className="font-bold text-[#1E5AA8]">{b.tipo}</span> · {b.autor_email || "—"} · {new Date(b.created_at).toLocaleString("es-CL")}<div className="text-[#13234A] font-medium mt-0.5">{b.pregunta}</div><div className="text-stone-500 whitespace-pre-wrap">{(b.respuesta || "").slice(0, 400)}</div>{b.detalle && <div className="text-stone-400">{b.detalle}</div>}</div>)}{!bitacora.length && <p className="text-stone-400 py-3">Sin registros.</p>}</div>}
      </div>
    </div>
  );
}
