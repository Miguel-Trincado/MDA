import { useEffect, useState, lazy, Suspense } from "react";
import { Menu, RotateCcw } from "lucide-react";
import Sidebar from "./components/SidebarDemo";
import { UfProvider } from "./lib/uf";
import { LayoutProvider } from "./lib/layout";
import { fetchAvalDemo } from "./lib/db";
import { reiniciarDemo } from "./demo/store";
import { NOMBRE_APP } from "./demo/modo";

const NominacionView = lazy(() => import("./components/NominacionView"));
const EscrituracionView = lazy(() => import("./components/EscrituracionView"));

const MENUS = { nominacion: true, escrituracion: true };
const LABELS = { nominacion: "Nominación", escrituracion: "Escrituración" };

function Inner() {
  const [view, setView] = useState(() => { const v = new URLSearchParams(location.search).get("vista"); return LABELS[v] ? v : "nominacion"; });
  const [menuMovil, setMenuMovil] = useState(false);
  const [db, setDb] = useState(null);
  const [abrirClave, setAbrirClave] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => { let v = true; fetchAvalDemo().then((a) => v && setDb({ avalCompleto: a, cargas: {}, tiposUnidad: {}, gestion: {}, control: {} })); return () => { v = false; }; }, [version]);
  const restablecer = async () => {
    if (!window.confirm("¿Restablecer la demo? Se pierden los cambios hechos en este navegador.")) return;
    await reiniciarDemo(); setDb(null); setVersion((x) => x + 1);
  };
  return (
    <div className="min-h-screen app-bg app-surface font-body text-stone-900 flex">
      <div className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 bg-[#0B2547] text-white flex items-center gap-3 px-3 shadow">
        <button onClick={() => setMenuMovil(true)} className="p-2 -ml-1 rounded-md hover:bg-white/10" aria-label="Abrir menú"><Menu size={22} /></button>
        <span className="font-display text-lg tracking-tight">{NOMBRE_APP}</span>
        <span className="text-sm text-white/70 truncate">· {LABELS[view]}</span>
      </div>
      {menuMovil && <div className="lg:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMenuMovil(false)} />}
      <Sidebar movilAbierto={menuMovil} onCerrarMovil={() => setMenuMovil(false)} active={view} onChange={(v) => { setView(v); setMenuMovil(false); }}
        menus={MENUS} esAdmin={false} email="Demo abierta" perfilLabel="Datos de ejemplo" cargas={{}} onLogout={() => {}} />
      <div className="flex-1 min-w-0 pt-14 lg:pt-0 app-main">
        <Suspense fallback={<div className="p-10 text-sm text-stone-500">Cargando…</div>}>
          {!db ? <div className="p-10 text-sm text-stone-500">Cargando…</div> : <>
            {view === "nominacion" && <NominacionView key={version} db={db} esAdmin={false} onIrEscrituracion={() => setView("escrituracion")} />}
            {view === "escrituracion" && <EscrituracionView key={version} db={db} dbCrm={db} menus={MENUS} esAdmin={true} esGestor={true} miEjecutivo="" usuario="demo" abrirClave={abrirClave} onAbierto={() => setAbrirClave(null)} />}
          </>}
        </Suspense>
      </div>
      <button onClick={restablecer} className="fixed bottom-3 right-3 z-30 flex items-center gap-1.5 rounded-full bg-white/90 border border-stone-300 shadow px-3 py-1.5 text-[11px] text-stone-600 hover:bg-white"><RotateCcw size={12} /> Restablecer demo</button>
    </div>
  );
}
export default function AppDemo() { return <UfProvider><LayoutProvider><Inner /></LayoutProvider></UfProvider>; }
