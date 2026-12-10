import { SkylineBanner } from "./Decor";
import UfChip from "./UfChip";
import { T } from "../lib/layout";
import { useState, useMemo } from "react";
import { EJECUTIVOS, ALERT_PRIORITY, ALERT_STYLE, MESES_ES } from "../lib/constants";
import { computeAlert, todayISO, parseFechaCompleta, formatFechaCorta, normalizarBusqueda, fmtDate } from "../lib/helpers";
import { getTareas } from "../lib/reminders";
import { Panel, PageHeader, PAGE_CLASS } from "./Shared";
import ClientEditForm from "./ClientEditForm";
import NotificationBell from "./NotificationBell";
import CalendarioTareas from "./CalendarioTareas";
import { CalendarDays } from "lucide-react";

const PRIORIDAD = EJECUTIVOS.slice(0, 5);
const OTROS = EJECUTIVOS.slice(5);

function mesKey(d) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function mesLabel(key) {
  const [y, m] = key.split("-");
  return `${MESES_ES[Number(m) - 1]} ${y}`;
}

// ejecutivoFijo: cuando entra una ejecutiva con su propia cuenta, su cartera
// queda fija (no ve selector ni puede abrir la de otras).
export default function EjecutivoView({ db, onSave, onRevisado, embedded, ejecutivoFijo }) {
  const [nombre, setNombre] = useState(ejecutivoFijo || "");
  const [filtro, setFiltro] = useState("Activo");
  const [busqueda, setBusqueda] = useState("");
  const [expandido, setExpandido] = useState(null);
  const [periodo, setPeriodo] = useState(""); // "" = Todo, o "YYYY-MM"
  const [verCalendario, setVerCalendario] = useState(false);

  const wrapperClass = embedded ? "" : PAGE_CLASS;

  const fechasPorRut = useMemo(() => {
    const map = {};
    const mapOpp = {};
    const estadoMasReciente = {}; // rut -> { d, estado }
    Object.values(db.cotizaciones || {}).forEach((c) => {
      if (!map[c.rut]) map[c.rut] = [];
      const d = parseFechaCompleta(c.fecha);
      if (d) map[c.rut].push(d);

      if (!mapOpp[c.rut]) mapOpp[c.rut] = [];
      const dOpp = parseFechaCompleta(c.fechaOpp);
      if (dOpp) mapOpp[c.rut].push(dOpp);

      const dReferencia = dOpp || d;
      if (c.estado && dReferencia) {
        const actual = estadoMasReciente[c.rut];
        if (!actual || dReferencia > actual.d) {
          estadoMasReciente[c.rut] = { d: dReferencia, estado: c.estado };
        }
      }
    });
    Object.values(map).forEach((arr) => arr.sort((a, b) => a - b));
    Object.values(mapOpp).forEach((arr) => arr.sort((a, b) => a - b));
    const estado = {};
    Object.keys(estadoMasReciente).forEach((rut) => {
      estado[rut] = estadoMasReciente[rut].estado;
    });
    return { map, mapOpp, estado };
  }, [db.cotizaciones]);

  const opcionesPeriodo = useMemo(() => {
    const set = new Set();
    Object.values(fechasPorRut.map).forEach((fechas) => fechas.forEach((d) => set.add(mesKey(d))));
    return [...set].sort((a, b) => (a < b ? 1 : -1)).map((key) => ({ value: key, label: mesLabel(key) }));
  }, [fechasPorRut]);

  const [buscarTodos, setBuscarTodos] = useState("");
  const todasLasOpp = useMemo(() => {
    return Object.values(db.cotizaciones || {})
      .map((c) => {
        const g = db.gestion[c.rut] || {};
        return { ...c, cliente: g.cliente || "", ejecutivo: g.ejecutivo || "", estadoCliente: g.estado || "" };
      })
      // Ordenado por fecha real (la más reciente primero), no por el texto
      // "DD-MM-AAAA" tal cual viene: comparar ese texto como string daba un
      // orden incorrecto (ej. "05-10-2026" quedaba "antes" que
      // "31-08-2026" porque "0" < "3"). Las que no tienen fecha
      // interpretable quedan al final, en vez de desordenar el resto.
      .sort((a, b) => {
        const da = parseFechaCompleta(a.fecha);
        const db_ = parseFechaCompleta(b.fecha);
        if (!da && !db_) return 0;
        if (!da) return 1;
        if (!db_) return -1;
        return db_ - da;
      });
  }, [db.cotizaciones, db.gestion]);
  const oppFiltradas = useMemo(() => {
    if (!buscarTodos) return todasLasOpp;
    const q = normalizarBusqueda(buscarTodos);
    return todasLasOpp.filter(
      (c) =>
        normalizarBusqueda(c.cliente).includes(q) ||
        (c.rut || "").includes(q) ||
        normalizarBusqueda(c.ejecutivo).includes(q) ||
        (c.opp || "").includes(q)
    );
  }, [todasLasOpp, buscarTodos]);

  if (!nombre) {
    return (
      <div className={embedded ? "" : PAGE_CLASS}>
        {!embedded && <PageHeader title="Ejecutivo" subtitle="Gestión de cartera" />}
        <Panel>
          <div className="text-xs text-stone-400 uppercase tracking-wide mb-3">Gestión de cartera</div>
          <div className="flex flex-wrap items-center gap-2">
            {PRIORIDAD.map((e) => (
              <button
                key={e}
                onClick={() => setNombre(e)}
                className="rounded-full border border-stone-300 bg-white hover:bg-[#1E5AA8] hover:border-[#1E5AA8] hover:text-white px-4 py-2 text-sm font-medium transition-colors"
              >
                {e}
              </button>
            ))}
            <select
              defaultValue=""
              onChange={(e) => e.target.value && setNombre(e.target.value)}
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm text-stone-600 focus:outline-none focus:border-[#0F3D66]"
            >
              <option value="" disabled>Otros ejecutivos…</option>
              {OTROS.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </div>
        </Panel>

        <div className="mt-5">
          <div className="text-xs text-stone-400 uppercase tracking-wide mb-2">Todas las cotizaciones ({todasLasOpp.length})</div>
          <div className="flex items-center gap-2 mb-3">
            <input
              value={buscarTodos}
              onChange={(e) => setBuscarTodos(e.target.value)}
              placeholder="Buscar por nombre, RUT, Opp o ejecutivo…"
              className="text-xs border border-stone-300 rounded-full px-4 py-1.5 w-72 focus:outline-none focus:border-[#1E5AA8]"
            />
          </div>
          <div className="border border-[#E3EAF7] rounded-[18px] bg-white shadow-sm overflow-hidden max-h-[420px] overflow-y-auto">
            <div className="hidden md:grid grid-cols-[0.8fr_1.4fr_1fr_1.1fr_0.9fr_0.9fr_0.9fr] gap-2 px-4 py-2 text-[10px] text-white uppercase tracking-wide font-semibold bg-[#0F2F5C] sticky top-0">
              <span>Opp</span>
              <span>Cliente</span>
              <span>RUT</span>
              <span>Ejecutivo</span>
              <span>Tipología</span>
              <span>Fecha</span>
              <span>Estado</span>
            </div>
            <div className="divide-y divide-stone-100">
              {oppFiltradas.slice(0, 300).map((c) => (
                <div key={c.opp} className="grid grid-cols-1 md:grid-cols-[0.8fr_1.4fr_1fr_1.1fr_0.9fr_0.9fr_0.9fr] gap-1 md:gap-2 px-4 py-2 text-sm">
                  <span className="text-xs text-stone-400">{c.opp}</span>
                  <span className="font-medium truncate">{c.cliente || "(sin nombre)"}</span>
                  <span className="text-xs text-stone-500">RUT {c.rut}</span>
                  <span className="text-xs text-stone-500">{c.ejecutivo || "—"}</span>
                  <span className="text-xs text-stone-500">{c.tipologia || "—"}</span>
                  <span className="text-xs text-stone-500">{c.fecha || "—"}</span>
                  <span className="text-xs text-stone-500">{c.estado || "—"}</span>
                </div>
              ))}
              {oppFiltradas.length === 0 && (
                <div className="px-4 py-6 text-center text-stone-400 text-sm">Sin resultados.</div>
              )}
            </div>
          </div>
          {oppFiltradas.length > 300 && (
            <p className="text-xs text-stone-400 mt-2">Mostrando las primeras 300 de {oppFiltradas.length} cotizaciones. Usa el buscador para acotar.</p>
          )}
        </div>
      </div>
    );
  }

  const clientes = Object.values(db.gestion).filter((g) => normalizarBusqueda(g.ejecutivo) === normalizarBusqueda(nombre));
  const tareas = getTareas(clientes);

  const filtrados = clientes
    .filter((g) => {
      if (filtro === "Todos") return true;
      if (filtro === "Pendientes") return !!g.fechaProximaAccion && g.fechaProximaAccion < todayISO();
      return g.estado === filtro;
    })
    .filter((g) => !busqueda || normalizarBusqueda(g.cliente).includes(normalizarBusqueda(busqueda)) || (g.rut || "").includes(busqueda))
    .filter((g) => {
      if (!periodo) return true;
      const fechas = fechasPorRut.map[g.rut] || [];
      return fechas.some((d) => mesKey(d) === periodo);
    })
    .map((g) => ({ ...g, _alerta: computeAlert(g) }))
    .sort((a, b) => ALERT_PRIORITY[a._alerta] - ALERT_PRIORITY[b._alerta] || (a.cliente || "").localeCompare(b.cliente || ""));

  return (
    <div className={wrapperClass}>
      <div className="pg-banner flex items-start justify-between flex-wrap gap-4">
        <SkylineBanner />
        <div className="flex-1 min-w-[200px] pg-title">
          <div className="pg-eyebrow">MDA GESTIÓN COMERCIAL</div>
          <h1 className="font-display text-3xl text-[#13234A]"><T>Ejecutivo</T></h1>
          <p className="text-sm text-stone-500 mt-1">
            Cartera de {nombre} · {filtrados.length} {filtro === "Todos" ? "clientes en total" : `en "${filtro}"`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <NotificationBell
            tareas={tareas}
            onClickTarea={(t) => {
              setFiltro("Todos");
              setBusqueda("");
              setExpandido(t.rut);
            }}
          />
          <button
            onClick={() => setVerCalendario((v) => !v)}
            className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border transition-colors ${
              verCalendario ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "border-stone-300 text-stone-600 hover:border-[#1E5AA8]"
            }`}
          >
            <CalendarDays size={14} /> Calendario
          </button>
          {!ejecutivoFijo && (
            <button onClick={() => setNombre("")} className="text-xs text-stone-500 hover:text-[#0F3D66] underline">
              No soy {nombre}
            </button>
          )}
        </div>
        <UfChip />
      </div>

      {verCalendario && (
        <div className="mb-5">
          <CalendarioTareas tareas={tareas} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {["Activo", "En espera", "Perdido", "Promesado", "Pendientes", "Todos"].map((f) => (
          <button
            key={f}
            onClick={() => setFiltro(f)}
            className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
              filtro === f ? "bg-[#0F3D66] text-white border-[#0F3D66]" : "border-stone-300 text-stone-600 hover:border-[#1E5AA8]"
            }`}
          >
            {f}
          </button>
        ))}

        <div className="flex items-center gap-1.5 border border-stone-300 rounded-full px-3 py-1.5">
          <span className="text-[10px] text-stone-400 uppercase">Período</span>
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className="text-xs bg-transparent focus:outline-none">
            <option value="">Todo</option>
            {opcionesPeriodo.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        <input
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar por nombre o RUT…"
          className="ml-auto text-xs border border-stone-300 rounded-full px-4 py-1.5 focus:outline-none focus:border-[#1E5AA8] w-52"
        />
      </div>

      {filtrados.length > 0 && (
        <div className="hidden md:grid grid-cols-[1.4fr_0.9fr_0.7fr_0.9fr_0.9fr_0.9fr_1.3fr] gap-2 px-5 py-3 text-[11px] text-white uppercase tracking-wide font-semibold bg-[#0F2F5C] border border-b-0 border-[#0F2F5C] rounded-t-xl">
          <span>Cliente</span>
          <span>RUT</span>
          <span>Estado</span>
          <span>F. cotización</span>
          <span>Fecha Opp</span>
          <span>Estado Opp</span>
          <span>Alerta</span>
        </div>
      )}

      {filtrados.length === 0 ? (
        <div className="border border-stone-200 rounded-xl bg-white p-8 text-center text-stone-400 text-sm">
          No hay clientes en este filtro.
        </div>
      ) : (
        <div className="border border-stone-200 rounded-b-xl divide-y divide-stone-200 overflow-hidden bg-white shadow-sm">
          {filtrados.map((g, i) => (
            <ClientRow
              key={g.rut}
              g={g}
              i={i}
              fechas={fechasPorRut.map[g.rut] || []}
              fechasOpp={fechasPorRut.mapOpp[g.rut] || []}
              estadoOpp={fechasPorRut.estado[g.rut] || ""}
              expanded={expandido === g.rut}
              onToggle={() => setExpandido(expandido === g.rut ? null : g.rut)}
              onSave={async (updates) => {
                await onSave(g.rut, updates);
                setExpandido(null);
              }}
              onRevisado={() => onRevisado(g.rut)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ClientRow({ g, i, fechas, fechasOpp, estadoOpp, expanded, onToggle, onSave, onRevisado }) {
  const alerta = g._alerta;
  const ultimaFecha = fechas.length ? fechas[fechas.length - 1] : null;
  const ultimaFechaOpp = fechasOpp.length ? fechasOpp[fechasOpp.length - 1] : null;

  return (
    <div className={i % 2 === 1 ? "bg-stone-50/50" : "bg-white"}>
      <button onClick={onToggle} className="w-full text-left hover:bg-sky-50/60 transition-colors px-4 py-2.5">
        <div className="grid grid-cols-1 md:grid-cols-[1.4fr_0.9fr_0.7fr_0.9fr_0.9fr_0.9fr_1.3fr] gap-x-2 gap-y-1 items-center">
          <span className="font-medium text-stone-900 truncate">{g.cliente || "(sin nombre)"}</span>
          <span className="text-xs text-stone-500">RUT {g.rut}</span>
          <span className="text-xs text-stone-500">{g.estado}</span>
          <span className="text-xs text-stone-500">{formatFechaCorta(ultimaFecha)}</span>
          <span className="text-xs text-stone-500">{formatFechaCorta(ultimaFechaOpp)}</span>
          <span className="text-xs text-stone-500">{estadoOpp || "—"}</span>
          <span className={`text-xs px-2.5 py-1 rounded-full border justify-self-start md:justify-self-end ${ALERT_STYLE[alerta]}`}>{alerta || "Sin alertas"}</span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-stone-200 px-4 py-4 bg-stone-50/60">
          <div className="grid sm:grid-cols-2 gap-3 mb-3 text-sm">
            <div><span className="text-stone-400">Teléfono:</span> {g.telefono || "—"}</div>
            <div><span className="text-stone-400">Renta:</span> {g.renta || "—"}</div>
            <div><span className="text-stone-400">Fecha de ingreso:</span> {g.createdAt ? fmtDate(String(g.createdAt).slice(0, 10)) : "—"}</div>
            <div className="sm:col-span-2">
              <span className="text-stone-400">Historial de cotizaciones ({fechas.length}):</span>{" "}
              {fechas.length === 0 ? (
                "—"
              ) : (
                <span className="flex flex-wrap gap-1.5 mt-1.5">
                  {fechas.map((d, i) => (
                    <span key={i} className="text-xs bg-white border border-stone-200 rounded-full px-2.5 py-0.5">
                      {formatFechaCorta(d)}
                    </span>
                  ))}
                </span>
              )}
            </div>
          </div>

          <ClientEditForm g={g} onSave={onSave} onRevisado={onRevisado} resetKey={expanded} />
        </div>
      )}
    </div>
  );
}
