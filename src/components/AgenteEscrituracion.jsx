import { useMemo, useRef, useState, useEffect } from "react";
import { Send, Sparkles, ThumbsUp, ThumbsDown, Paperclip, X } from "lucide-react";
import { guardarConocimientoAgente, crearPropuestaAgente, fetchConocimientoAgente, crearBitacoraAgente, descargarDocumentoRemote } from "../lib/db";
import { supabase } from "../supabaseClient";
import { pendientes, contextoAgente, crearAnonimizador } from "../lib/agenteEscrituracion";
import AgenteLibre from "./AgenteLibre";
import { clientesDeCrm } from "../lib/contextoSistema";
import { cargarNotarias, contextoNotarias, preguntaEsDeNotarias } from "../lib/notarias";
import { MODO_DEMO } from "../demo/modo";
import { buscarDifuso } from "../lib/nominacion";

const COL = { bad: "bg-rose-50 text-rose-600", warn: "bg-amber-50 text-amber-700", pend: "bg-stone-100 text-stone-500", ok: "bg-emerald-50 text-emerald-700" };
const TXT = { bad: "Vencido", warn: "Por vencer", pend: "Pendiente", ok: "En plazo" };
const SUGERIDAS = ["¿Qué tengo pendiente hoy?", "¿Qué unidades están vencidas?", "¿Qué debo revisar antes de enviar el borrador a notaría?", "¿Qué hago si el CBR emite reparos?", "¿Cómo funciona el alzamiento de hipoteca?", "Compara el borrador adjunto con la promesa", "Genera el informe de cierre de una unidad", "¿Qué clientes tiene Ana con acción vencida?", "Dame el resumen de leads por ejecutivo", "¿Qué unidades quedan disponibles?", "¿Quiénes están pendientes de nominar?", "¿Qué documentos faltan por cliente en Nominación?", "¿Qué le falta al RUT 12.345.678-9 para nominar?"];

function Item({ x }) {
  return (
    <div className="flex items-start justify-between gap-2 py-2 border-b border-[#F0F3FA] last:border-0 text-[13px]">
      <div className="min-w-0">
        <div className="font-semibold text-[#13234A]">{x.unidad ? `${x.unidad} · ${x.cliente}` : x.texto}</div>
        <div className="text-stone-600">{x.unidad ? x.texto : x.detalle}</div>
        <div className="text-[11px] text-stone-400">{x.unidad ? `${x.detalle}${x.quien ? ` · ${x.quien}` : ""}` : ""}</div>
      </div>
      <span className={`text-[10.5px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${COL[x.sev]}`}>{TXT[x.sev]}</span>
    </div>
  );
}

export default function AgenteEscrituracion({ esAdmin, avisar, filas, cfg, hoy, proyecto, esGestor, miEjecutivo, usuario, onAbrir, nomin = [], crm = null, soloPanel = false }) {
  const ejecutivos = useMemo(() => [...new Set(filas.map((f) => f.c.ejecutivo).filter(Boolean))].sort(), [filas]);
  const [ej, setEj] = useState(esGestor ? "" : miEjecutivo || "");
  const alcance = esGestor ? ej : miEjecutivo || "";
  const p = useMemo(() => pendientes({ filas, cfg, hoy, proyecto, ejecutivo: alcance, nomin }), [filas, cfg, hoy, proyecto, alcance, nomin]);
  const [msgs, setMsgs] = useState([]);
  const [txt, setTxt] = useState("");
  const [cargando, setCargando] = useState(false);
  const [adjuntos, setAdjuntos] = useState([]);
  const anonimo = useMemo(() => crearAnonimizador(filas, [...nomin, ...(crm ? clientesDeCrm(crm.db) : [])]), [filas, nomin, crm?.db]);
  const poolClientes = useMemo(() => { const v = new Set(); return [...nomin, ...(crm ? clientesDeCrm(crm.db).map((c) => ({ nombre: c.nombre, rut: "" })) : [])].filter((r) => { const k = String(r.nombre).toLowerCase(); if (v.has(k)) return false; v.add(k); return true; }); }, [nomin, crm?.db]);
  const [verIA, setVerIA] = useState(!!cfg.ia);
  useEffect(() => { setVerIA(!!cfg.ia); }, [cfg.ia]);
  const unidadesDoc = useMemo(() => filas.filter(({ c }) => [...Object.values(c.datos.docs || {})].some((x) => x?.path)), [filas]);
  async function adjuntarGuardados(clave) {
    if (!clave) return;
    const f = filas.find((x) => x.c.clave === clave);
    const recs = [...Object.entries(f.c.datos.docs || {}).map(([id, r]) => [cfg.docs[+id]?.nom || `Documento ${id}`, r]), ...Object.entries(proyecto.datos.docs || {}).map(([id, r]) => [`${cfg.docs[+id]?.nom || id} (proyecto)`, r])].filter(([, r]) => r?.path);
    const nuevos = [];
    for (const [nom, r] of recs) {
      try {
        const blob = await descargarDocumentoRemote(r.path);
        const tipo = /\.pdf$/i.test(r.name) ? "application/pdf" : /\.png$/i.test(r.name) ? "image/png" : /\.jpe?g$/i.test(r.name) ? "image/jpeg" : /\.webp$/i.test(r.name) ? "image/webp" : "";
        if (!tipo) continue;
        const b64 = await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(",")[1]); rd.onerror = no; rd.readAsDataURL(blob); });
        nuevos.push({ nombre: `${f.c.unidad || f.c.clave} · ${nom}`, tipo, datos: b64 });
      } catch { /* se omite el que no se pueda leer */ }
    }
    const todos = [...adjuntos, ...nuevos].slice(0, 3);
    if (todos.reduce((t, a) => t + a.datos.length, 0) > 3_900_000) { avisar?.("Pesan demasiado: se admiten hasta 3 archivos (~3 MB). Adjunta menos documentos."); return; }
    setAdjuntos(todos);
    avisar?.(nuevos.length ? `${nuevos.length} documentos guardados adjuntados (máx. 3)` : "Esa unidad no tiene PDF o imágenes legibles");
  }
  async function adjuntar(files) {
    const nuevos = [];
    for (const f of Array.from(files || [])) {
      if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(f.type)) { avisar?.(`“${f.name}”: solo PDF o imágenes (png, jpg, webp)`); continue; }
      const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(f); });
      nuevos.push({ nombre: f.name, tipo: f.type, datos: b64 });
    }
    const todos = [...adjuntos, ...nuevos].slice(0, 3);
    if (todos.reduce((t, a) => t + a.datos.length, 0) > 3_900_000) { avisar?.("Los adjuntos pesan demasiado (máx. ~3 MB en total)"); return; }
    setAdjuntos(todos);
  }
  const fin = useRef(null);
  useEffect(() => { fin.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, cargando]);

  async function enviar(pregunta) {
    const q = (pregunta ?? txt).trim();
    if (!q || cargando) return;
    // Cortesías y saludos: se responden aquí, sin llamar a la IA (gratis).
    const t = q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zñ0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const corto = !adjuntos.length && t.length <= 40;
    const local = !corto ? null
      : /^(hola|holi|buenas|buen dia|buenos dias|buenas tardes|buenas noches|hey|que tal)( .*)?$/.test(t) && !/(pendient|unidad|banco|cbr|notar|firma|plazo|vencid)/.test(t) ? "¡Hola! Soy el agente de Escrituración. Puedo decirte qué tienes pendiente, revisar una unidad, explicarte cualquier paso del procedimiento o analizar un documento que adjuntes. ¿Qué necesitas?"
      : /^(gracias|muchas gracias|mil gracias|ok gracias|vale gracias|perfecto gracias|genial gracias)( .*)?$/.test(t) ? "¡De nada! Si necesitas algo más, aquí estoy."
      : /^(ok|okey|vale|listo|perfecto|entendido|dale|genial|bien|buenisimo|excelente)$/.test(t) ? "Perfecto 👍"
      : /^(chao|adios|hasta luego|nos vemos|bye)( .*)?$/.test(t) ? "¡Hasta luego!"
      : /^(como estas|como te va|como andas|que tal estas)( .*)?$/.test(t) ? "Muy bien, listo para ayudarte con tus escrituraciones. ¿Qué revisamos?"
      : null;
    if (local) { setMsgs([...msgs, { role: "user", content: q }, { role: "assistant", content: local, local: true }]); setTxt(""); return; }
    // Demo pública: sin IA (protege la clave y el cupo). Las notarías sí se responden con el directorio.
    if (MODO_DEMO) {
      let r = "En esta demo pública el asistente de IA está desactivado. Puedes revisar los pendientes, plazos y documentos en las otras pestañas, y buscar notarías preguntándome por ellas (por ejemplo: «teléfono de la 4ta notaría de Iquique»).";
      if (preguntaEsDeNotarias(q)) { try { r = contextoNotarias(await cargarNotarias(), q).replace(/^DIRECTORIO[^\n]*\n/, ""); } catch { /* sin directorio */ } }
      setMsgs([...msgs, { role: "user", content: q }, { role: "assistant", content: r, local: true }]); setTxt(""); return;
    }
    // Pista para la IA: el usuario escribe "alejandra araya" pero a Google solo viaja el código del cliente.
    const textoBusq = [...msgs.filter((m) => m.role === "user").slice(-2).map((m) => m.content), q].filter((x, i, a) => i === a.length - 1 || q.split(/\s+/).length <= 6).join(" ");
    const cand = buscarDifuso(poolClientes, textoBusq, "alguna");
    const pista = () => (cand.length ? `\n[Referencia interna del sistema: el usuario se refiere a ${cand.slice(0, 8).map((r) => anonimo.anon(r.nombre)).join(" / ")}${cand.length > 8 ? ` y ${cand.length - 8} más` : ""}.${cand.length > 1 ? " Hay varias coincidencias: preséntalas como opciones y pregunta cuál." : ""}]` : "");
    const adj = adjuntos;
    const hist = [...msgs, { role: "user", content: q, adj: adj.map((a) => a.nombre) }];
    setMsgs(hist); setTxt(""); setAdjuntos([]); setCargando(true);
    try {
      // Directorio de notarías: solo si la pregunta es del tema; va sin anonimizar (datos públicos de oficinas) para no tapar correos y teléfonos.
      let notCtx = "";
      if (preguntaEsDeNotarias(textoBusq)) { try { notCtx = "\n\n" + contextoNotarias(await cargarNotarias(), textoBusq); } catch { /* sin directorio */ } }
      const { data: s } = await supabase.auth.getSession();
      const r = await fetch("/api/agente-escrituracion", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${s?.session?.access_token || ""}` },
        body: JSON.stringify({ adjuntos: adj, mensajes: hist.map((m, i) => ({ role: m.role, content: anonimo.anon(m.content) + (i === hist.length - 1 ? pista(m.content) : "") })), contexto: anonimo.anon(contextoAgente({ filas, cfg, hoy, proyecto, ejecutivo: alcance, usuario, pregunta: [...hist.filter((m) => m.role === "user").slice(-3, -1).map((m) => m.content), q].filter((x, i, a) => i === a.length - 1 || q.split(/\s+/).length <= 6).join(" "), nomin, crm })) + notCtx }),
      });
      const ct = r.headers.get("content-type") || "";
      if (r.ok && ct.includes("ndjson")) {
        // Respuesta en vivo: el texto aparece mientras la IA lo escribe.
        const idx = hist.length;
        setMsgs([...hist, { role: "assistant", content: "", streaming: true, pregunta: q }]);
        let acum = "", fin = null, err = "";
        const mostrar = () => setMsgs((l) => l.map((m, k) => (k === idx ? { ...m, content: anonimo.real(acum.split("[[APRENDER]]")[0]).trimStart() } : m)));
        const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = "";
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const linea = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!linea) continue;
            try { const ev = JSON.parse(linea); if (ev.t === "d") { acum += ev.x; mostrar(); } else if (ev.t === "fin") fin = ev; else if (ev.t === "err") err = ev.error; } catch { /* línea incompleta */ }
          }
        }
        if (fin) {
          crearBitacoraAgente({ tipo: "consulta", pregunta: q, respuesta: fin.respuesta, detalle: [fin.uso ? `Modelo ${fin.uso.modelo}: ${fin.uso.entrada ?? "?"} tokens entrada, ${fin.uso.salida ?? "?"} salida` : "", adj.length ? `Adjuntos: ${adj.map((a) => a.nombre).join(", ")}` : "", fin.aprender ? `Propone aprender: ${fin.aprender.titulo}` : ""].filter(Boolean).join(" | ") || null }).catch(() => {});
          setMsgs((l) => l.map((m, k) => (k === idx ? { ...m, content: anonimo.real(fin.respuesta), streaming: false, aprender: fin.aprender, fuentes: fin.fuentes } : m)));
        } else {
          setMsgs((l) => l.map((m, k) => (k === idx ? { ...m, content: `${m.content ? m.content + "\n\n" : ""}⚠️ ${err || "La respuesta se cortó. Intenta de nuevo."}`, error: true, streaming: false } : m)));
        }
      } else {
        const j = await r.json().catch(() => ({}));
        if (r.ok) crearBitacoraAgente({ tipo: "consulta", pregunta: q, respuesta: j.respuesta, detalle: [j.uso ? `Modelo ${j.uso.modelo}: ${j.uso.entrada ?? "?"} tokens entrada (${j.uso.cacheLeida} de caché), ${j.uso.salida ?? "?"} salida` : "", adj.length ? `Adjuntos: ${adj.map((a) => a.nombre).join(", ")}` : "", j.fuentes?.length ? `Fuentes web: ${j.fuentes.map((f) => f.url).join(" ")}` : "", j.aprender ? `Propone aprender: ${j.aprender.titulo}` : ""].filter(Boolean).join(" | ") || null }).catch(() => {});
        setMsgs([...hist, { role: "assistant", content: r.ok ? anonimo.real(j.respuesta) : `⚠️ ${j.error || "No se pudo consultar al agente."}`, error: !r.ok, aprender: r.ok ? j.aprender : null, fuentes: r.ok ? j.fuentes : null, pregunta: q }]);
      }
    } catch (e) {
      setMsgs([...hist, { role: "assistant", content: `⚠️ ${e.message}`, error: true }]);
    }
    setCargando(false);
  }

  const marcar = (i, patch) => setMsgs((l) => l.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  async function valorar(i, valor, comentario = "") {
    const m = msgs[i];
    try { await crearPropuestaAgente({ tipo: "valoracion", pregunta: m.pregunta || "", respuesta: m.content.slice(0, 3000), valor, comentario: comentario || null }); marcar(i, { valor, pidiendo: false, enviado: true }); avisar?.("Gracias, quedó registrado"); } catch (e) { avisar?.(`No se pudo registrar: ${e.message}`); }
  }
  async function resolverAprender(i, ok, reemplazar = false) {
    const m = msgs[i];
    if (!ok) { marcar(i, { aprender: null }); return; }
    try {
      if (esAdmin) {
        const previa = reemplazar ? (await fetchConocimientoAgente()).find((x) => x.titulo.trim().toLowerCase() === (m.aprender.reemplaza || "").toLowerCase()) : null;
        await guardarConocimientoAgente({ ...(previa ? { id: previa.id, orden: previa.orden } : { orden: 999 }), titulo: m.aprender.titulo, contenido: m.aprender.contenido, activo: true }); avisar?.("Aprendido. Ya lo usa en las próximas consultas."); }
      else { await crearPropuestaAgente({ tipo: "conocimiento", titulo: m.aprender.titulo, contenido: m.aprender.contenido }); avisar?.("Enviado al administrador para su aprobación"); }
      crearBitacoraAgente({ tipo: "aprendizaje", pregunta: m.aprender.titulo, respuesta: m.aprender.contenido, detalle: esAdmin ? (reemplazar ? "Reemplazó ficha existente" : "Guardado") : "Propuesto al administrador" }).catch(() => {});
      marcar(i, { aprender: null, aprendido: esAdmin ? "Guardado en el conocimiento del agente ✓" : "Propuesta enviada al administrador ✓" });
    } catch (e) { avisar?.(`No se pudo guardar: ${e.message}`); }
  }
  const lista = (arr, vacio, max = 40) => (arr.length ? arr.slice(0, max).map((x, i) => <div key={i} onClick={() => x.clave && onAbrir(x.clave)} className={x.clave ? "cursor-pointer hover:bg-[#F8FAFF]" : ""}><Item x={x} /></div>) : <p className="text-sm text-stone-400 py-3">{vacio}</p>);
  const T = ({ children }) => <div className="text-[11px] font-extrabold tracking-wider text-[#13234A] mb-1 mt-3 first:mt-0">{children}</div>;

  return (
    <div className={soloPanel ? "" : "grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"}>
      {!soloPanel && <div className="bg-white border border-[#EEF1F8] rounded-2xl p-4 shadow-card">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="text-[11px] font-extrabold tracking-wider text-[#13234A]">PENDIENTES {alcance ? `DE ${alcance.toUpperCase()}` : "DE TODOS"}</div>
          {esGestor && <select className="h-9 px-2 rounded-lg border border-[#D5DDEE] text-sm bg-white" value={ej} onChange={(e) => setEj(e.target.value)}><option value="">Todos los ejecutivos</option>{ejecutivos.map((e) => <option key={e}>{e}</option>)}</select>}
        </div>
        <div className="max-h-[560px] overflow-auto pr-1">
          <T>LE TOCA AL EJECUTIVO ({p.suyos.length})</T>{lista(p.suyos, "Sin pendientes por ahora 🎉")}
          <T>EN ESPERA DE TERCEROS ({p.terceros.length})</T>{lista(p.terceros, "Nada en espera de terceros.")}
          <T>PROYECTO ({p.proyecto.length})</T>{lista(p.proyecto, "Sin alertas del proyecto.")}
          {nomin.length > 0 && <><T>NOMINACIÓN · DOCUMENTOS FALTANTES ({p.nominacion.length})</T>
            <div className="text-[11.5px] text-stone-500 mb-1">{p.nomResumen.nominados} nominados · {p.nomResumen.porNominar} por nominar ({p.nomResumen.listos} listos, {p.nomResumen.porNominar - p.nomResumen.listos} con algo pendiente)</div>
            {lista(p.nominacion, "Todos los clientes por nominar tienen su carpeta completa.", 500)}</>}
        </div>
      </div>}
      <div className={soloPanel ? "p-3" : "bg-white border border-[#EEF1F8] rounded-2xl p-4 shadow-card"}>
        <div className="flex items-center justify-between mb-3"><div className="flex items-center gap-2 text-[11px] font-extrabold tracking-wider text-[#13234A]"><Sparkles size={14} className="text-[#1E5AA8]" /> {verIA && cfg.ia ? "CHAT CON IA" : "AGENTE · MODO SIN IA (GRATIS)"}</div>
          {cfg.ia && <button onClick={() => setVerIA(!verIA)} className="text-xs px-3 h-8 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF]">{verIA ? "Buscar sin IA (gratis)" : "Conversar con la IA"}</button>}</div>
        {!(verIA && cfg.ia) && <AgenteLibre filas={filas} cfg={cfg} hoy={hoy} proyecto={proyecto} onAbrir={onAbrir} nomin={nomin} ejecutivo={alcance} />}
        {verIA && cfg.ia && (
      <div className={`flex flex-col ${soloPanel ? "h-[430px]" : "h-[640px]"}`}>
        
        <div className="flex-1 overflow-auto pr-1 flex flex-col gap-2.5">
          {!msgs.length && (
            <div className="text-sm text-stone-500">
              Pregúntame por tus pendientes o por cualquier paso del procedimiento de escrituración (DS19).
              <div className="flex flex-wrap gap-2 mt-3">{SUGERIDAS.map((s) => <button key={s} onClick={() => enviar(s)} className="text-xs px-3 py-1.5 rounded-full border border-[#1E5AA8] text-[#1E5AA8] hover:bg-[#EAF1FF]">{s}</button>)}</div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`max-w-[92%] ${m.role === "user" ? "self-end" : ""}`}>
              <div className={`px-3.5 py-2.5 rounded-2xl text-[13.5px] whitespace-pre-wrap leading-relaxed ${m.role === "user" ? "bg-[#0F3D66] text-white" : m.error ? "bg-amber-50 text-amber-800" : "bg-[#F4F7FD] text-[#13234A]"}`}>{m.content}{m.adj?.length > 0 && <div className="text-[11px] opacity-80 mt-1">📎 {m.adj.join(", ")}</div>}</div>
              {m.aprender && (
                <div className="mt-2 border border-[#1E5AA8]/40 rounded-xl p-3 bg-white text-[12.5px]">
                  <div className="font-bold text-[#13234A]">{esAdmin ? "Guardar en el conocimiento del agente" : "Proponer al administrador"}: {m.aprender.titulo}</div>
                  <div className="text-stone-600 mt-1 whitespace-pre-wrap">{m.aprender.contenido}</div>
                  {m.aprender.reemplaza && <div className="text-[11.5px] text-amber-700 mt-1">Se parece o contradice la ficha existente “{m.aprender.reemplaza}”.</div>}
                  <div className="flex gap-2 mt-2 flex-wrap">{esAdmin && m.aprender.reemplaza && <button onClick={() => resolverAprender(i, true, true)} className="h-8 px-3 rounded-xl bg-[#0F3D66] text-white text-xs">Reemplazar la existente</button>}<button onClick={() => resolverAprender(i, true)} className={`h-8 px-3 rounded-xl text-xs ${esAdmin && m.aprender.reemplaza ? "border border-[#1E5AA8] text-[#1E5AA8] bg-white" : "bg-[#0F3D66] text-white"}`}>{esAdmin ? (m.aprender.reemplaza ? "Guardar como nueva" : "Guardar") : "Enviar"}</button><button onClick={() => resolverAprender(i, false)} className="h-8 px-3 rounded-xl border border-[#D5DDEE] text-xs text-stone-600">Descartar</button></div>
                </div>)}
              {m.fuentes?.length > 0 && <div className="mt-1 text-[11px] text-stone-500">Fuentes web: {m.fuentes.map((f, k) => <a key={k} href={f.url} target="_blank" rel="noreferrer" className="underline mr-2">{f.titulo}</a>)}</div>}
              {m.aprendido && <div className="mt-1 text-[11.5px] text-emerald-700">{m.aprendido}</div>}
              {m.role === "assistant" && !m.error && !m.local && !m.streaming && (
                <div className="mt-1 flex items-center gap-1.5 text-stone-400">
                  {m.enviado ? <span className="text-[11px]">{m.valor === 1 ? "👍 Gracias" : "👎 Gracias por avisar"}</span> : (<>
                    <button title="Útil" onClick={() => valorar(i, 1)} className="p-1 hover:text-emerald-600"><ThumbsUp size={14} /></button>
                    <button title="No me sirvió / está mal" onClick={() => marcar(i, { pidiendo: true })} className="p-1 hover:text-rose-600"><ThumbsDown size={14} /></button></>)}
                  {m.pidiendo && !m.enviado && (
                    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); valorar(i, -1, m.coment || ""); }}>
                      <input autoFocus className="h-7 w-60 px-2 rounded-lg border border-[#D5DDEE] text-xs text-[#13234A]" placeholder="¿Qué estuvo mal? (opcional)" value={m.coment || ""} onChange={(e) => marcar(i, { coment: e.target.value })} />
                      <button className="h-7 px-2.5 rounded-lg bg-[#0F3D66] text-white text-xs">Enviar</button></form>)}
                </div>)}
            </div>
          ))}
          {cargando && !msgs.some((m) => m.streaming) && <div className="self-start bg-[#F4F7FD] text-stone-500 text-sm px-3.5 py-2.5 rounded-2xl">Pensando…</div>}
          <div ref={fin} />
        </div>
        {adjuntos.length > 0 && <div className="flex gap-1.5 flex-wrap mt-2">{adjuntos.map((a, i) => <span key={i} className="text-xs px-2.5 py-1 rounded-full bg-[#EAF1FF] text-[#1E5AA8] inline-flex items-center gap-1">📎 {a.nombre}<button type="button" onClick={() => setAdjuntos(adjuntos.filter((_, j) => j !== i))}><X size={12} /></button></span>)}</div>}
        {unidadesDoc.length > 0 && <select className="mt-2 h-8 px-2 rounded-lg border border-[#D5DDEE] text-xs bg-white text-stone-600" value="" onChange={(e) => adjuntarGuardados(e.target.value)}><option value="">Adjuntar documentos guardados de una unidad…</option>{unidadesDoc.map(({ c }) => <option key={c.clave} value={c.clave}>{c.unidad || c.clave} · {c.cliente}</option>)}</select>}
        <form onSubmit={(e) => { e.preventDefault(); enviar(); }} className="flex gap-2 mt-3">
          <label title="Adjuntar PDF o imagen (borrador, promesa, título, GP…)" className="h-11 w-11 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white hover:bg-[#EAF1FF] inline-flex items-center justify-center cursor-pointer shrink-0"><Paperclip size={16} /><input type="file" multiple hidden accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => { adjuntar(e.target.files); e.target.value = ""; }} /></label>
          <input className="flex-1 h-11 px-3 rounded-xl border border-[#D5DDEE] text-sm" placeholder="Escribe tu consulta…" value={txt} onChange={(e) => setTxt(e.target.value)} maxLength={1500} />
          <button disabled={cargando || !txt.trim()} className="h-11 px-4 rounded-xl bg-[#0F3D66] hover:bg-[#1E5AA8] text-white disabled:opacity-40 inline-flex items-center gap-2 text-sm"><Send size={15} /> Enviar</button>
        </form>
      </div>)}
      </div>
    </div>
  );
}
