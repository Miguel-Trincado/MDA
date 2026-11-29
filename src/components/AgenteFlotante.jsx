import { useEffect, useMemo, useState } from "react";
import { Sparkles, ChevronDown } from "lucide-react";
import { fetchEscrituracion, fetchNominacion } from "../lib/db";
import { cfgEfectiva, calcularCaso, unidadesSendero, CLAVE_PROYECTO, hoyLocal } from "../lib/escrituracion";
import { armarLista } from "../lib/nominacion";
import { fetchMetasCumplimiento } from "../lib/db";
import { calcularMes, promesasPorMes, informeTexto, mesActual, mesMas, serieMeses } from "../lib/metas";
import AgenteEscrituracion from "./AgenteEscrituracion";

// Agente flotante disponible en todas las pestañas. Carga sus datos al abrirse
// (y los refresca cada vez que se vuelve a abrir).
export default function AgenteFlotante({ db, dbCrm, menus, esAdmin, esGestor, miEjecutivo, usuario, onAbrir }) {
  const [abierto, setAbierto] = useState(false);
  const [usado, setUsado] = useState(false);
  const [data, setData] = useState(null);
  const [nomFilas, setNomFilas] = useState([]);
  const [metas, setMetas] = useState(null);
  const [aviso, setAviso] = useState("");
  const hoy = useMemo(() => hoyLocal(), []);
  const avisar = (m) => { setAviso(m); clearTimeout(window.__agT); window.__agT = setTimeout(() => setAviso(""), 4000); };

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    fetchEscrituracion().then((d) => vivo && setData(d)).catch(() => vivo && setData({ config: {}, casos: [] }));
    if (menus?.nominacion) fetchNominacion().then((d) => vivo && setNomFilas(d)).catch(() => vivo && setNomFilas([])); else setNomFilas([]);
    if (menus?.metas) fetchMetasCumplimiento().then((d) => vivo && setMetas(d)).catch(() => vivo && setMetas(null));
    return () => { vivo = false; };
  }, [abierto]);

  const cfg = useMemo(() => cfgEfectiva(data?.config), [data]);
  const unidades = useMemo(() => unidadesSendero(db?.avalCompleto), [db?.avalCompleto]);
  const todos = useMemo(() => (data?.casos || []).map((c) => ({ ...c, datos: c.datos || {} })), [data]);
  const proyecto = useMemo(() => todos.find((c) => c.clave === CLAVE_PROYECTO) || { clave: CLAVE_PROYECTO, proyecto: "SENDERO DEL MONTE", datos: {} }, [todos]);
  const filas = useMemo(() => todos.filter((c) => c.clave !== CLAVE_PROYECTO).map((c) => ({ c, k: calcularCaso(c.datos, cfg, hoy) })), [todos, cfg, hoy]);
  const nomin = useMemo(() => armarLista(nomFilas, unidades), [nomFilas, unidades]);

  const metasTxt = useMemo(() => {
    if (!menus?.metas || !metas) return "";
    const prom = promesasPorMes(db?.avalCompleto, db?.tiposUnidad);
    const meses = [mesActual(), mesMas(mesActual(), -1)];
    return meses.map((mes) => {
      const r = calcularMes({ mes, asignaciones: metas.asignaciones, config: metas.config, ventasMes: prom[mes] });
      return r.hayMeta ? informeTexto(r, serieMeses({ meses: [mes], asignaciones: metas.asignaciones, config: metas.config, promesas: prom })) : `Sin metas asignadas para ${mes}.`;
    }).join("\n\n");
  }, [menus?.metas, metas, db?.avalCompleto, db?.tiposUnidad]);
  const crm = useMemo(() => ({ db: dbCrm || db, menus: menus || {}, metasTxt }), [dbCrm, db, menus, metasTxt]);

  return (
    <>
      {aviso && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[95] bg-[#0B1F4A] text-white text-sm px-4 py-3 rounded-xl shadow-lg">{aviso}</div>}
      {usado && (
        <div className={`fixed right-5 bottom-20 z-[85] w-[min(430px,calc(100vw-2.5rem))] max-h-[calc(100vh-8rem)] overflow-auto bg-white border border-[#D5DDEE] rounded-2xl shadow-2xl ${abierto ? "" : "hidden"}`}>
          <div className="sticky top-0 z-10 bg-[#0F3D66] text-white px-4 py-2.5 flex items-center justify-between rounded-t-2xl"><span className="text-sm font-semibold inline-flex items-center gap-2"><Sparkles size={15} /> Agente de Escrituración</span><button onClick={() => setAbierto(false)} title="Minimizar"><ChevronDown size={18} /></button></div>
          {data === null ? <p className="p-4 text-sm text-stone-500">Cargando datos…</p> : (
            <AgenteEscrituracion soloPanel esAdmin={!!esAdmin} avisar={avisar} filas={filas} cfg={cfg} hoy={hoy} proyecto={proyecto} esGestor={!!esGestor} miEjecutivo={miEjecutivo} usuario={usuario || ""} nomin={nomin} crm={crm} onAbrir={(k) => { setAbierto(false); onAbrir(k); }} />
          )}
        </div>
      )}
      <button onClick={() => { setUsado(true); setAbierto((v) => !v); }} title="Agente de Escrituración" className="fixed right-5 bottom-5 z-[85] h-12 pl-4 pr-5 rounded-full bg-[#0F3D66] hover:bg-[#1E5AA8] text-white shadow-xl inline-flex items-center gap-2 text-sm font-medium"><Sparkles size={17} /> Agente</button>
    </>
  );
}
