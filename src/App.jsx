import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import { Menu } from "lucide-react";
import { normalizarBusqueda } from "./lib/helpers";
import { EJECUTIVOS } from "./lib/constants";
import Sidebar from "./components/Sidebar";
import { ComercialCtx } from "./components/ComercialTabs";
import SiteGate from "./components/SiteGate";
import { puedeVer } from "./lib/permisos";
import ErrorBoundary from "./components/ErrorBoundary";
// Si el archivo de un módulo no carga (red lenta o sitio recién actualizado) se reintenta antes de fallar.
const reintentar = (f, n = 2) => f().catch((e) => (n > 0 ? new Promise((ok) => setTimeout(ok, 600)).then(() => reintentar(f, n - 1)) : Promise.reject(e)));
const EjecutivoView = lazy(() => reintentar(() => import("./components/EjecutivoView")));
const JefaView = lazy(() => reintentar(() => import("./components/JefaView")));
const ReporteEjecutivoView = lazy(() => reintentar(() => import("./components/ReporteEjecutivoView")));
const CargaPage = lazy(() => reintentar(() => import("./components/CargaPage")));
const Cotizador = lazy(() => reintentar(() => import("./components/Cotizador")));
const Comisiones = lazy(() => reintentar(() => import("./components/Comisiones")));
const MisComisiones = lazy(() => reintentar(() => import("./components/MisComisiones")));
const NominacionView = lazy(() => reintentar(() => import("./components/NominacionView")));
const EscrituracionView = lazy(() => reintentar(() => import("./components/EscrituracionView")));
const AgenteFlotante = lazy(() => reintentar(() => import("./components/AgenteFlotante")));
const RecaudacionView = lazy(() => reintentar(() => import("./components/RecaudacionView")));
const AgendaSalaView = lazy(() => reintentar(() => import("./components/AgendaSalaView")));
const MetasView = lazy(() => reintentar(() => import("./components/MetasView")));
const UsuariosPanel = lazy(() => reintentar(() => import("./components/UsuariosPanel")));
const CuotasPagos = lazy(() => reintentar(() => import("./components/CuotasPagos")));
import { useMiPerfil } from "./lib/useMiPerfil";
import { useAuthSession } from "./lib/useAuthSession";
import { UfProvider } from "./lib/uf";
import { LayoutProvider, EditorDiseno } from "./lib/layout";
import { iniciarPresencia } from "./lib/presencia";
import { cacheLeer, cacheGuardar, cacheBorrar } from "./lib/cacheLocal";
import {
  fetchDatosBase, fetchDatosAval, saveGestionRemote, markRevisadoRemote,
  uploadMaestroRemote, resolveCambioRemote, setMetaMensualRemote,
  uploadListaPreciosRemote, guardarDescuentosUnidades, registrarCargaRemote, guardarTiposUnidadRemote, guardarCuotasPagoRemote, registrarConexionRemote,
} from "./lib/db";
import { parseListaPrecios } from "./lib/parseListaPrecios";

// El sitio está público en el link de Vercel, así que no se muestra nada
// sin una sesión real de usuario (correo y contraseña creados en la
// pestaña Usuarios). Ya no existe una clave compartida.

// Pantallas del menú: la actual se guarda en la URL (#cuotas) y en el
// navegador para que al recargar la página vuelva exactamente a la misma.
const VISTAS = ["dashboard", "ejecutivo", "carga", "cotizador", "comisiones", "cuotas", "usuarios", "miscomisiones", "jefa", "metas", "nominacion", "escrituracion", "recaudacion", "agenda"];
function vistaInicial() {
  try {
    const h = window.location.hash.replace(/^#\/?/, "");
    if (VISTAS.includes(h)) return h;
    const l = localStorage.getItem("crm_view");
    if (VISTAS.includes(l)) return l;
  } catch { /* sin almacenamiento */ }
  return "dashboard";
}
const LABELS_VISTA = { dashboard: "Dashboard", ejecutivo: "Ejecutivo", carga: "Cargar archivo", cotizador: "Simulador", comisiones: "Comisiones", cuotas: "Cuotas y Pagos", usuarios: "Usuarios", miscomisiones: "Mis comisiones", jefa: "Jefa de Ventas", metas: "Metas", nominacion: "Nominación", escrituracion: "Escrituración", recaudacion: "Proyección de recaudación", agenda: "Agenda sala piloto" };

function AppInner() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState(vistaInicial);
  const [menuMovil, setMenuMovil] = useState(false);
  const scrollRestaurado = useRef(false);
  const [db, setDb] = useState({ gestion: {}, control: {}, cambios: [], historial: [], metas: {}, cotizaciones: {}, listaPrecios: {}, cambiosEstadoOpp: [], avalCompleto: [], tiposUnidad: {}, cargandoAval: true });
  // Solo se usa para decidir si la pestaña "Comisiones" se muestra en el
  // menú (es privada: solo el administrador debe verla). El contenido de
  // esa pestaña vuelve a validar la sesión por su cuenta.
  const { session: authSession, handleLogout } = useAuthSession();
  const desbloqueado = !!authSession;
  // Rol: "admin" ve todo; "ejecutiva" solo ve sus comisiones (y no Jefa ni
  // Carga); "sinperfil" (usuario creado pero sin vincular) queda limitado.
  const [abrirClave, setAbrirClave] = useState("");
  const { rol, ejecutivo: miEjecutivo, permisos: misPermisos, cargando: cargandoPerfil } = useMiPerfil(authSession);

  // Latido de actividad: al entrar y cada 2 minutos mientras la pestaña esté a la vista.
  const miUserIdLatido = authSession?.user?.id;
  useEffect(() => {
    if (!miUserIdLatido) return undefined;
    const latir = () => { if (document.visibilityState === "visible") registrarConexionRemote(); };
    latir();
    const t = setInterval(latir, 2 * 60 * 1000);
    document.addEventListener("visibilitychange", latir);
    const detener = iniciarPresencia(miUserIdLatido, authSession?.user?.email);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", latir); detener(); };
  }, [miUserIdLatido]);
  const esAdmin = rol === "admin";
  const esEjecutiva = rol === "ejecutiva" || rol === "solo_ejecutivo";
  const esJefe = rol === "jefe";
  // Comisiones (editar, aceptar/validar): solo administrador y jefe de ventas.
  // Menús: lo que dice la ficha del usuario (Usuarios → Ficha); sin ficha, lo del perfil.
  // Mientras carga el perfil solo se muestran los menús básicos.
  const ver = (k) => (cargandoPerfil ? ["dashboard", "ejecutivo", "cotizador"].includes(k) : puedeVer(rol, misPermisos, k));
  const puedeComisiones = ver("comisiones");
  const puedeCuotas = ver("cuotas");
  const verMisComisiones = ver("miscomisiones") && !!miEjecutivo;
  const menus = {
    dashboard: ver("dashboard"), ejecutivo: ver("ejecutivo"), cotizador: ver("cotizador"), jefa: ver("jefa"),
    cuotas: puedeCuotas, comisiones: puedeComisiones, miscomisiones: verMisComisiones, carga: ver("carga"), usuarios: ver("usuarios"), metas: ver("metas"), nominacion: ver("nominacion"), escrituracion: ver("escrituracion"), recaudacion: ver("recaudacion"), agenda: ver("agenda"),
  };
  const vistaPermitida = (v) => (v === "miscomisiones" ? verMisComisiones : !!menus[v]);
  const primeraVista = ["dashboard", "ejecutivo", "cotizador", "jefa", "cuotas", "comisiones", "miscomisiones", "metas", "nominacion", "escrituracion", "recaudacion", "agenda", "carga"].find((v) => vistaPermitida(v)) || "dashboard";
  // Con sesión iniciada pero sin ser admin: no carga archivos. Jefa de
  // Ventas la ven admin y jefe; la ejecutiva (y quien no tiene perfil) no.
  const logueadoSinAdmin = !!authSession && !cargandoPerfil && !esAdmin;
  // Carga de Aval y listado de precios: administrador y jefe de ventas.
  const sinCarga = !ver("carga");
  const sinJefa = !ver("jefa");

  // Recordar la pantalla: URL + navegador, y botón "atrás" entre menús.
  useEffect(() => {
    try {
      localStorage.setItem("crm_view", view);
      if (window.location.hash.replace(/^#\/?/, "") !== view) window.location.hash = view;
    } catch { /* ignorar */ }
  }, [view]);
  useEffect(() => {
    const f = () => {
      const h = window.location.hash.replace(/^#\/?/, "");
      if (VISTAS.includes(h)) setView(h);
    };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  // Si la pantalla guardada no corresponde al perfil, volver al Dashboard.
  useEffect(() => {
    if (!authSession || cargandoPerfil) return;
    if (!vistaPermitida(view)) setView(primeraVista);
  }, [view, authSession, cargandoPerfil, rol, misPermisos, miEjecutivo]);
  // Guardar la posición de scroll y recuperarla tras recargar.
  useEffect(() => {
    let t;
    const f = () => {
      clearTimeout(t);
      t = setTimeout(() => { try { sessionStorage.setItem("crm_scroll_" + view, String(window.scrollY)); } catch { /* ignorar */ } }, 150);
    };
    window.addEventListener("scroll", f, { passive: true });
    return () => { clearTimeout(t); window.removeEventListener("scroll", f); };
  }, [view]);
  useEffect(() => {
    if (loading || scrollRestaurado.current) return undefined;
    scrollRestaurado.current = true;
    let y = 0;
    try { y = Number(sessionStorage.getItem("crm_scroll_" + view)) || 0; } catch { /* ignorar */ }
    if (!y) return undefined;
    let n = 0;
    const id = setInterval(() => {
      window.scrollTo(0, y);
      if (Math.abs(window.scrollY - y) < 4 || ++n > 15) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const cambiarVista = (v) => { setView(v); setMenuMovil(false); window.scrollTo(0, 0); };

  // Una ejecutiva con su propia cuenta solo ve SUS leads y clientes: se
  // recorta la base en memoria por el nombre de ejecutivo de su perfil
  // (el mismo que trae el Maestro Aval). Admin y jefe ven todo.
  // Nombres de ejecutivo disponibles para vincular usuarios: los que ya
  // aparecen en la columna Ejecutivo del Aval + la lista fija del sistema,
  // sin duplicar por tildes/mayúsculas (se prefiere la grafía del Aval).
  // Tipologías de departamentos del proyecto (las mismas que usa el Simulador).
  const tipologiasProyecto = useMemo(() => [...new Set(Object.values(db.listaPrecios || {}).filter((u) => u.tipo === "Departamento" && u.tipologia).map((u) => u.tipologia))].sort((a, b) => a.localeCompare(b, "es", { numeric: true })), [db.listaPrecios]);

  const nombresEjecutivos = useMemo(() => {
    const mapa = new Map();
    Object.values(db.gestion || {}).forEach((g) => {
      if (g.ejecutivo) mapa.set(normalizarBusqueda(g.ejecutivo), g.ejecutivo);
    });
    EJECUTIVOS.forEach((n) => {
      if (!mapa.has(normalizarBusqueda(n))) mapa.set(normalizarBusqueda(n), n);
    });
    return [...mapa.values()].sort((a, b) => a.localeCompare(b));
  }, [db.gestion]);

  const dbVista = useMemo(() => {
    if (!esEjecutiva || !miEjecutivo) return db;
    const mio = normalizarBusqueda(miEjecutivo);
    const gestion = {};
    Object.entries(db.gestion || {}).forEach(([rut, g]) => {
      if (normalizarBusqueda(g.ejecutivo) === mio) gestion[rut] = g;
    });
    const filtrarPorRut = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([rut]) => gestion[rut]));
    const cotizaciones = Object.fromEntries(
      Object.entries(db.cotizaciones || {}).filter(([, c]) => gestion[c.rut])
    );
    return {
      ...db,
      gestion,
      control: filtrarPorRut(db.control),
      cotizaciones,
      avalCompleto: (db.avalCompleto || []).filter((r) => normalizarBusqueda(r.ejecutivo) === mio),
      cambios: (db.cambios || []).filter((c) => gestion[c.rut]),
      historial: (db.historial || []).filter((h) => gestion[h.rut]),
      cambiosEstadoOpp: (db.cambiosEstadoOpp || []).filter((c) => gestion[c.rut]),
    };
  }, [db, esEjecutiva, miEjecutivo]);
  // Ejecutiva sin ejecutiva asignada en su perfil: no se le muestra nada
  // en vez de mostrarle todo.
  const dbParaVista = esEjecutiva && !miEjecutivo
    ? { ...db, gestion: {}, control: {}, cotizaciones: {}, avalCompleto: [], cambios: [], historial: [], cambiosEstadoOpp: [] }
    : dbVista;

  // "Cerrar sesión" debe expulsar de verdad, no solo ocultar Comisiones:
  // además de cerrar la sesión de Supabase, se borra el candado general
  // (pilpilen_gate_unlocked) para que la próxima vez vuelva a pedir
  // usuario y contraseña en vez de dejar pasar directo al Dashboard.
  async function handleLogoutCompleto() {
    cacheBorrar("avalCompleto");
    cacheBorrar("tiposUnidad");
    await handleLogout();
  }

  // Aval completo y listado Tipo Unidad (pesados, solo para el Dashboard):
  // se muestran primero desde la caché del navegador y se actualizan por detrás.
  const cargarAval = useCallback(async () => {
    const aval = await fetchDatosAval();
    setDb((d) => ({
      ...d,
      ...(aval.avalCompleto ? { avalCompleto: aval.avalCompleto } : {}),
      ...(aval.tiposUnidad ? { tiposUnidad: aval.tiposUnidad } : {}),
      cargandoAval: false,
    }));
    if (aval.avalCompleto) cacheGuardar("avalCompleto", aval.avalCompleto);
    if (aval.tiposUnidad) cacheGuardar("tiposUnidad", aval.tiposUnidad);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    // Lo pesado parte en paralelo, sin retrasar la pantalla inicial.
    (async () => {
      const [av, tu] = await Promise.all([cacheLeer("avalCompleto"), cacheLeer("tiposUnidad")]);
      if (av && av.length) setDb((d) => (d.cargandoAval ? { ...d, avalCompleto: av, tiposUnidad: tu || d.tiposUnidad, cargandoAval: false } : d));
      try { await cargarAval(); } catch (e) {
        console.warn("No se pudo cargar el Aval", e);
        setDb((d) => ({ ...d, cargandoAval: false }));
      }
    })();
    try {
      const data = await fetchDatosBase();
      setDb((d) => ({ ...d, ...data }));
    } catch (e) {
      console.error(e);
      setError(
        e.message ||
          "No se pudo conectar con Supabase. Verifica VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY y que el esquema esté creado."
      );
    } finally {
      setLoading(false);
    }
  }, [cargarAval]);

  useEffect(() => {
    if (desbloqueado) reload();
  }, [desbloqueado, reload]);

  // Los datos son compartidos (viven en la base), pero cada navegador los
  // lee al abrir: si otra persona carga un archivo después, esta pantalla
  // quedaba desactualizada hasta recargar. Se refresca sola, sin pantalla
  // de carga, al volver a la pestaña (si pasó más de 1 min) y cada 5 min.
  const ultimaLectura = useRef(Date.now());
  const ultimoAval = useRef(Date.now());
  useEffect(() => {
    if (!desbloqueado) return undefined;
    ultimaLectura.current = Date.now();
    async function refrescar() {
      try {
        const pesado = Date.now() - ultimoAval.current > 15 * 60 * 1000;
        const [data] = await Promise.all([fetchDatosBase(), pesado ? cargarAval() : null]);
        if (pesado) ultimoAval.current = Date.now();
        ultimaLectura.current = Date.now();
        setDb((d) => ({ ...d, ...data }));
      } catch (e) {
        console.warn("No se pudo actualizar en segundo plano", e);
      }
    }
    function alVolver() {
      if (document.visibilityState === "visible" && Date.now() - ultimaLectura.current > 60000) refrescar();
    }
    document.addEventListener("visibilitychange", alVolver);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") refrescar();
    }, 300000);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      clearInterval(t);
    };
  }, [desbloqueado, cargarAval]);

  // Si la sesión de administrador se cierra (o nunca existió) mientras se
  // está en la pestaña privada, se vuelve al Dashboard en vez de dejar la
  // pantalla en blanco.
  useEffect(() => {
    if (authSession === null && ["cuotas", "comisiones", "miscomisiones", "usuarios", "carga", "jefa", "metas", "nominacion", "escrituracion", "recaudacion", "agenda"].includes(view)) setView("dashboard");
  }, [view, authSession]);

  async function saveGestion(rut, updates) {
    const prev = db.gestion[rut];
    const { gestion: gUpdated, historialEntry } = await saveGestionRemote(prev, rut, updates);
    setDb((d) => ({
      ...d,
      gestion: { ...d.gestion, [rut]: gUpdated },
      historial: [historialEntry, ...d.historial].slice(0, 1500),
    }));
  }

  async function markRevisado(rut) {
    const prev = db.gestion[rut];
    const { gestion: gUpdated, historialEntry } = await markRevisadoRemote(prev, rut);
    setDb((d) => ({
      ...d,
      gestion: { ...d.gestion, [rut]: gUpdated },
      historial: [historialEntry, ...d.historial].slice(0, 1500),
    }));
  }

  // Deja constancia (para todos los usuarios) de quién cargó qué y cuándo.
  async function anotarCarga(tipo, archivo, resumen) {
    try {
      const reg = await registrarCargaRemote({ tipo, archivo, usuario: authSession?.user?.email, resumen });
      setDb((d) => ({ ...d, cargas: { ...(d.cargas || {}), [tipo]: reg } }));
    } catch (e) {
      console.warn("No se pudo registrar la carga (¿migración v128?):", e.message);
    }
  }

  async function uploadMaestro(text, archivo) {
    const { gestion, control, cotizaciones, cambiosNuevos, avalCompleto, summary } = await uploadMaestroRemote(
      text, db.gestion, db.control, db.cotizaciones
    );
    setDb((d) => ({
      ...d,
      gestion,
      control,
      cotizaciones,
      avalCompleto: avalCompleto || d.avalCompleto,
      cambios: [...cambiosNuevos, ...d.cambios],
    }));
    anotarCarga("aval", archivo, null);
    return summary;
  }

  async function uploadListaPrecios(text, archivo) {
    const { unidades, filasOtrosProyectos } = parseListaPrecios(text);
    const listaPrecios = await uploadListaPreciosRemote(unidades);
    const tu = await guardarTiposUnidadRemote(text);
    setDb((d) => ({ ...d, listaPrecios, tiposUnidad: tu.tipos ? { ...d.tiposUnidad, ...tu.tipos } : d.tiposUnidad }));
    anotarCarga("lista_precios", archivo, `${Object.keys(listaPrecios).length} unidades`);
    return { unidades: Object.values(listaPrecios), filasOtrosProyectos, tiposUnidad: { filas: tu.filas, error: tu.error } };
  }

  async function uploadCuotas(parsed, archivo) {
    const { guardadas, borradas } = await guardarCuotasPagoRemote(parsed.filas, parsed.proyectosEnArchivo);
    anotarCarga("cuotas_pago", archivo, `${parsed.clientes} clientes · ${guardadas} cuotas`);
    return { clientes: parsed.clientes, guardadas, borradas };
  }

  async function uploadDescuentosUnidades(filas) {
    await guardarDescuentosUnidades(filas);
  }

  async function resolveCambio(cambio, decision) {
    const prevGestion = db.gestion[cambio.rut];
    const prevControl = db.control[cambio.rut];
    const { gestion, control, resolucion, fechaResolucion } = await resolveCambioRemote(cambio, decision, prevGestion, prevControl);
    setDb((d) => ({
      ...d,
      gestion: { ...d.gestion, [cambio.rut]: gestion },
      control: control ? { ...d.control, [cambio.rut]: control } : d.control,
      cambios: d.cambios.map((c) => (c.id === cambio.id ? { ...c, resolucion, fechaResolucion } : c)),
    }));
  }

  async function setMetaMensual(mes, valor) {
    await setMetaMensualRemote(mes, valor);
    setDb((d) => ({ ...d, metas: { ...d.metas, [mes]: valor } }));
  }

  if (authSession === undefined) {
    return (
      <div className="min-h-screen bg-white font-body flex items-center justify-center">
        <div className="text-stone-500">Cargando…</div>
      </div>
    );
  }

  if (!desbloqueado) {
    return <SiteGate />;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white font-body text-stone-900 flex items-center justify-center h-screen">
        <div className="text-stone-500 font-body">Cargando datos del sistema…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-white font-body text-stone-900 flex items-center justify-center h-screen px-5">
        <div className="max-w-md border border-rose-300 bg-rose-50 text-rose-800 text-sm px-4 py-4 rounded-xl">
          <div className="font-medium mb-1">No se pudo cargar el sistema</div>
          <div>{error}</div>
          <button onClick={reload} className="mt-3 bg-rose-700 hover:bg-rose-800 text-white text-xs px-3 py-1.5 rounded-lg">
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen app-bg app-surface font-body text-stone-900 flex">
      <div className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 bg-[#0B2547] text-white flex items-center gap-3 px-3 shadow">
        <button onClick={() => setMenuMovil(true)} className="p-2 -ml-1 rounded-md hover:bg-white/10" aria-label="Abrir menú"><Menu size={22} /></button>
        <span className="font-display text-lg tracking-tight">MDA</span>
        <span className="text-sm text-white/70 truncate">· {LABELS_VISTA[view] || ""}</span>
      </div>
      {menuMovil && <div className="lg:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMenuMovil(false)} />}
      <Sidebar
        movilAbierto={menuMovil}
        onCerrarMovil={() => setMenuMovil(false)}
        active={view}
        onChange={cambiarVista}
        menus={menus}
        esAdmin={esAdmin}
        email={authSession?.user?.email}
        perfilLabel={esAdmin ? "Administrador" : esJefe ? "Jefe de ventas" : esEjecutiva ? `${rol === "solo_ejecutivo" ? "Administrativo" : "Ejecutivo"}${miEjecutivo ? " · " + miEjecutivo : ""}` : ""}
        onLogout={handleLogoutCompleto}
        cargas={db.cargas}
      />
      <div className="flex-1 min-w-0 pt-14 lg:pt-0 app-main">
        <ComercialCtx.Provider value={{ view, menus, onChange: cambiarVista }}>
        <ErrorBoundary resetKey={view}>
        <Suspense fallback={<div className="p-10 text-sm text-stone-500">Cargando…</div>}>
        {view === "dashboard" && menus.dashboard && <ReporteEjecutivoView db={dbParaVista} onUpload={uploadMaestro} />}
        {view === "ejecutivo" && menus.ejecutivo && <EjecutivoView db={dbParaVista} onSave={saveGestion} onRevisado={markRevisado} ejecutivoFijo={esEjecutiva ? miEjecutivo : undefined} />}
        {view === "carga" && menus.carga && (
          <CargaPage
            onUploadMaestro={uploadMaestro}
            onUploadListaPrecios={uploadListaPrecios}
            onUploadDescuentosUnidades={uploadDescuentosUnidades}
            onUploadCuotas={uploadCuotas}
          />
        )}
        {view === "cotizador" && menus.cotizador && <Cotizador db={dbParaVista} puedeEliminar={!esEjecutiva} />}
        {view === "comisiones" && authSession && menus.comisiones && <Comisiones db={db} />}
        {view === "cuotas" && authSession && menus.cuotas && <CuotasPagos cargas={db.cargas} usuario={authSession?.user?.email} />}
        {view === "usuarios" && menus.usuarios && (
          <UsuariosPanel
            miUserId={authSession?.user?.id}
            esAdmin={esAdmin}
            db={db}
            ejecutivos={nombresEjecutivos}
          />
        )}
        {view === "miscomisiones" && menus.miscomisiones && <MisComisiones ejecutivo={miEjecutivo} />}
        {view === "metas" && menus.metas && <MetasView db={db} esAdmin={esAdmin} />}
        {view === "nominacion" && menus.nominacion && <NominacionView db={db} esAdmin={esAdmin} onIrEscrituracion={() => setView("escrituracion")} />}
        {view === "escrituracion" && menus.escrituracion && <EscrituracionView db={db} dbCrm={dbParaVista} menus={menus} esAdmin={esAdmin} esGestor={esAdmin || esJefe} miEjecutivo={miEjecutivo} usuario={authSession?.user?.email || ""} abrirClave={abrirClave} onAbierto={() => setAbrirClave("")} />}
        {view === "recaudacion" && menus.recaudacion && <RecaudacionView />}
        {view === "agenda" && menus.agenda && <AgendaSalaView email={authSession?.user?.email} esAdmin={esAdmin} esJefe={esJefe} ejecutivas={nombresEjecutivos} miEjecutivo={miEjecutivo} tipologiasProyecto={tipologiasProyecto} />}
        {view === "jefa" && menus.jefa && (
          <JefaView
            db={db}
            onResolveCambio={resolveCambio}
            onSetMeta={setMetaMensual}
            onSaveGestion={saveGestion}
            onRevisado={markRevisado}
          />
        )}
        </Suspense>
        </ErrorBoundary>
        </ComercialCtx.Provider>
        <ErrorBoundary silencioso><Suspense fallback={null}>
        {authSession && menus.escrituracion && <AgenteFlotante db={db} dbCrm={dbParaVista} menus={menus} esAdmin={esAdmin} esGestor={esAdmin || esJefe} miEjecutivo={miEjecutivo} usuario={authSession?.user?.email || ""} onAbrir={(k) => { setAbrirClave(k); setView("escrituracion"); }} />}
        </Suspense></ErrorBoundary>
      </div>
      <EditorDiseno puedeEditar={esAdmin} />
    </div>
  );
}

// El valor de la UF se carga una sola vez al abrir la app (aun antes del
// login) y queda disponible para todas las pantallas.
export default function App() {
  return (
    <UfProvider>
      <LayoutProvider>
        <AppInner />
      </LayoutProvider>
    </UfProvider>
  );
}
