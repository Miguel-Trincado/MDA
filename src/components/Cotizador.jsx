import { SkylineBanner } from "./Decor";
import { ComercialBar } from "./ComercialTabs";
import UfChip from "./UfChip";
import { T } from "../lib/layout";
import { useState, useEffect, useMemo, useRef } from "react";
import { Search, FileText, Loader2, Check, ChevronLeft, Trash2, Calculator, CalendarDays, CalendarCheck, Users } from "lucide-react";
import { buildQuotePdfDoc, currency, currencyDecimal, quoteNumber } from "../lib/quotePdf";
import {
  fetchCotizacionesDeCliente,
  fetchTodasCotizacionesGeneradas,
  guardarCotizacionGenerada,
  eliminarCotizacionGenerada,
} from "../lib/db";
import { normalizarBusqueda, normalizeRut, calcularPlanCuotas } from "../lib/helpers";
import { useValorUFHoy } from "../lib/uf";
import { Panel, Field, KpiCard, PAGE_CLASS } from "./Shared";

const FINANCIAMIENTO_ROWS_DEFAULT = {
  reserva: { modo: "UF", valor: 5 },
  pie: { modo: "%", valor: 0 },
  contraEscritura: { modo: "UF", valor: 0 },
  hipotecario: { modo: "%", valor: 80 },
};
// Columnas de la tabla "Distribución del pie" (encabezado y filas deben
// usar la misma): Concepto, %, UF, $ (CLP), Cuotas.
const GRID_DISTRIBUCION = "grid-cols-[1.1fr_1fr_1fr_1.2fr_0.7fr]";
const ROW_LABEL = { reserva: "Reserva", pie: "Pie", contraEscritura: "Contra escritura", hipotecario: "Crédito hipotecario" };

// Valores por defecto de la distribución cuando se elige una unidad o
// cambia el % de descuento: Reserva siempre 5 UF, Hipotecario siempre
// 80%, el Pie parte igualado al % de descuento (el descuento casi
// siempre se cubre como bono dentro del pie, no restándolo directo del
// precio — no es una fila aparte, es el valor por defecto del Pie), y
// lo que sobra se carga a Contra escritura. Siguen siendo editables
// después: esto solo precarga el punto de partida más común.
function calcularDefaults(precioBaseUF, descuentoPctVal) {
  const reservaUF = 5;
  const hipotecarioUF = precioBaseUF * 0.8;
  const pieUF = (precioBaseUF * (Number(descuentoPctVal) || 0)) / 100;
  // La reserva NO se resta: es un fondo de administración que se cobra
  // aparte y no forma parte del precio de la unidad.
  const contraEscrituraUF = Math.round(Math.max(0, precioBaseUF - hipotecarioUF - pieUF) * 100) / 100;
  return {
    reserva: { modo: "UF", valor: reservaUF },
    pie: { modo: "%", valor: Number(descuentoPctVal) || 0 },
    contraEscritura: { modo: "UF", valor: contraEscrituraUF },
    hipotecario: { modo: "%", valor: 80 },
  };
}

// Pesos con puntos de miles automáticos: se guarda solo los dígitos y se
// muestra con puntos (2000000 -> "2.000.000") mientras se escribe.
const soloDigitos = (v) => String(v ?? "").replace(/\D/g, "");
const miles = (digits) => (digits === "" ? "" : new Intl.NumberFormat("es-CL").format(Number(digits)));

// Monto de una cuota que se puede escribir en UF o en pesos dentro del
// mismo recuadro: un campo numérico con su selector de moneda pegado. Al
// cambiar de moneda se convierte el valor ya escrito (con la UF de hoy)
// para que el monto no cambie, solo cómo se expresa. Los dos recuadros
// (primera y última) usan este mismo componente, así quedan idénticos.
function MontoCuotaInput({ value, moneda, onValue, onMoneda, valorUF }) {
  const num = Number(value) || 0;
  const equivalente =
    num > 0 && valorUF
      ? moneda === "UF"
        ? `≈ $${currency(num * valorUF)}`
        : `≈ ${currencyDecimal(num / valorUF)} UF`
      : "";

  function cambiarMoneda(nueva) {
    if (nueva === moneda) return;
    if (num > 0 && valorUF) {
      onValue(nueva === "CLP" ? String(Math.round(num * valorUF)) : String(Math.round((num / valorUF) * 100) / 100));
    }
    onMoneda(nueva);
  }

  return (
    <div>
      <div className="flex items-stretch">
        {moneda === "CLP" ? (
          <input
            type="text"
            inputMode="numeric"
            value={miles(soloDigitos(value))}
            onChange={(e) => onValue(soloDigitos(e.target.value))}
            placeholder="Monto $"
            className="ipt text-xs"
            style={{ width: "112px", borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
          />
        ) : (
          <input
            type="number"
            value={value}
            onChange={(e) => onValue(e.target.value)}
            placeholder="Monto UF"
            className="ipt text-xs"
            style={{ width: "112px", borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
          />
        )}
        <select
          value={moneda}
          onChange={(e) => cambiarMoneda(e.target.value)}
          className="ipt text-xs"
          style={{ width: "64px", marginLeft: "-1px", borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
        >
          <option value="UF">UF</option>
          <option value="CLP" disabled={!valorUF}>$</option>
        </select>
      </div>
      <div className="text-[10px] text-stone-400 mt-0.5 h-3">{equivalente}</div>
    </div>
  );
}

export default function Cotizador({ db, puedeEliminar = true }) {
  const [rutCliente, setRutCliente] = useState("");
  const [buscarCliente, setBuscarCliente] = useState("");
  // Cliente "manual": prospecto que todavía no está en la cartera (gestion),
  // o sea que no aparece en ningún Aval cargado. Se guarda aparte porque
  // db.gestion no lo tiene — mismas tres propiedades que usa el resto del
  // Simulador de un cliente de gestion (cliente, rut, telefono, ejecutivo).
  const [clienteManual, setClienteManual] = useState(null);
  const [mostrarClienteManual, setMostrarClienteManual] = useState(false);
  const [nombreManual, setNombreManual] = useState("");
  const [rutManualInput, setRutManualInput] = useState("");
  const [errorManual, setErrorManual] = useState("");
  const [unidadId, setUnidadId] = useState("");
  const [buscarUnidad, setBuscarUnidad] = useState("");
  const [filtroTipologia, setFiltroTipologia] = useState("");
  const [estacionamientoId, setEstacionamientoId] = useState("");
  const [descuentoPct, setDescuentoPct] = useState("0");
  const [rows, setRows] = useState(FINANCIAMIENTO_ROWS_DEFAULT);
  // Las cuotas son del PIE (no de la Contra escritura, que se paga de una vez).
  const [cuotasPie, setCuotasPie] = useState(1);
  // Permite que la primera y/o la última cuota del Pie
  // tengan un monto propio (normalmente mayor), repartiendo el resto en
  // partes iguales entre las cuotas del medio — ver calcularPlanCuotas().
  const [primeraCuotaDistinta, setPrimeraCuotaDistinta] = useState(false);
  const [primeraCuotaMonto, setPrimeraCuotaMonto] = useState("");
  const [ultimaCuotaDistinta, setUltimaCuotaDistinta] = useState(false);
  const [ultimaCuotaMonto, setUltimaCuotaMonto] = useState("");
  const [primeraCuotaMoneda, setPrimeraCuotaMoneda] = useState("UF");
  const [ultimaCuotaMoneda, setUltimaCuotaMoneda] = useState("UF");
  const [observaciones, setObservaciones] = useState("");
  const [savedCotizacion, setSavedCotizacion] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const previewRef = useRef(null);
  const [generatingPreview, setGeneratingPreview] = useState(false);
  const [historial, setHistorial] = useState([]);
  const [todasSimulaciones, setTodasSimulaciones] = useState([]);
  const [buscarTodas, setBuscarTodas] = useState("");
  const [eliminandoId, setEliminandoId] = useState(null);

  const { valorUF, loading: loadingUF } = useValorUFHoy();

  // El cliente puede venir de la cartera (gestion) o haber sido ingresado
  // a mano porque todavía no cotiza por el Aval — en ambos casos queda
  // con la misma forma (cliente, rut, telefono, ejecutivo) para que el
  // resto del Simulador no tenga que distinguir el origen.
  const clienteGestion = rutCliente ? db.gestion[rutCliente] : null;
  const cliente = clienteGestion || clienteManual;
  const unidad = unidadId ? db.listaPrecios[unidadId] : null;
  const estacionamiento = estacionamientoId ? db.listaPrecios[estacionamientoId] : null;

  useEffect(() => {
    if (!rutCliente) {
      setHistorial([]);
      return;
    }
    fetchCotizacionesDeCliente(rutCliente)
      .then((list) => setHistorial([...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))))
      .catch(() => setHistorial([]));
  }, [rutCliente]);

  // La vista previa puede abrirse desde "Ver PDF" del historial o del
  // listado general, bien abajo de la pantalla — sin esto quedaría fuera
  // de la vista y parecería que el botón no hizo nada.
  useEffect(() => {
    if (previewUrl) previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [previewUrl]);

  // Listado general de todas las simulaciones (de cualquier cliente), se
  // carga una sola vez al entrar al Simulador y se actualiza localmente
  // cada vez que se guarda una simulación nueva (sin tener que recargar).
  useEffect(() => {
    fetchTodasCotizacionesGeneradas()
      .then(setTodasSimulaciones)
      .catch(() => setTodasSimulaciones([]));
  }, []);

  const clientesFiltrados = useMemo(() => {
    if (!buscarCliente) return [];
    const q = normalizarBusqueda(buscarCliente);
    return Object.values(db.gestion)
      .filter((g) => normalizarBusqueda(g.cliente).includes(q) || (g.rut || "").includes(q))
      .slice(0, 12);
  }, [db.gestion, buscarCliente]);

  const tipologiasDisponibles = useMemo(() => {
    const set = new Set();
    Object.values(db.listaPrecios).forEach((u) => {
      if (u.tipo === "Departamento" && u.tipologia) set.add(u.tipologia);
    });
    return [...set].sort();
  }, [db.listaPrecios]);

  const unidadesFiltradas = useMemo(() => {
    const q = buscarUnidad.toLowerCase();
    return Object.values(db.listaPrecios)
      .filter((u) => u.tipo === "Departamento")
      .filter((u) => !filtroTipologia || u.tipologia === filtroTipologia)
      .filter((u) => !q || u.unidad.toLowerCase().includes(q) || (u.tipologia || "").toLowerCase().includes(q))
      .sort((a, b) => (Number(a.precio) || 0) - (Number(b.precio) || 0));
  }, [db.listaPrecios, buscarUnidad, filtroTipologia]);

  const estacionamientosFiltrados = useMemo(() => {
    return Object.values(db.listaPrecios)
      .filter((u) => u.tipo === "Estacionamiento" && u.estado === "Disponible" && Number(u.precio) > 0)
      .sort((a, b) => (Number(a.precio) || 0) - (Number(b.precio) || 0));
  }, [db.listaPrecios]);

  function elegirUnidad(u) {
    if (u.estado !== "Disponible") return; // no se puede cotizar una unidad no disponible
    setUnidadId(u.id);
    setEstacionamientoId("");
    setSavedCotizacion(null);
    closePreview();
    setDescuentoPct(u.descuentoMax != null ? String(u.descuentoMax) : "0");
    setCuotasPie(1);
    setPrimeraCuotaDistinta(false);
    setPrimeraCuotaMonto("");
    setUltimaCuotaDistinta(false);
    setUltimaCuotaMonto("");
    setPrimeraCuotaMoneda("UF");
    setUltimaCuotaMoneda("UF");
  }

  function elegirEstacionamiento(id) {
    setEstacionamientoId(id);
    setSavedCotizacion(null);
    closePreview();
  }

  const setRow = (key, patch) => setRows((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const precioListaUF = (unidad ? Number(unidad.precio) || 0 : 0) + (estacionamiento ? Number(estacionamiento.precio) || 0 : 0);

  // Recalcula los valores por defecto de la distribución cada vez que
  // cambia la unidad, el estacionamiento o el % de descuento — así el
  // Bono Pie siempre parte igualado al descuento actual, sin tener que
  // tocarlo a mano salvo que ese 1% de los casos lo requiera.
  useEffect(() => {
    if (!unidad) return;
    setRows((prev) => ({ ...calcularDefaults(precioListaUF, descuentoPct), reserva: prev.reserva }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unidadId, estacionamientoId, descuentoPct]);

  const descuentoUF = (precioListaUF * (Number(descuentoPct) || 0)) / 100;
  // El descuento ya no se resta directo del precio: ahora se refleja
  // como Bono Pie dentro de la distribución. El precio final (lo que se
  // reparte entre Reserva/Pie/Bono/Contra escritura/Hipotecario) es el
  // precio de lista completo.
  const precioFinalUF = precioListaUF;

  const rowValueUF = (row, baseUF) =>
    row.modo === "%"
      ? (baseUF * (Number(row.valor) || 0)) / 100
      : row.modo === "CLP"
      ? (valorUF ? (Number(row.valor) || 0) / valorUF : 0)
      : Number(row.valor) || 0;
  const reservaUF = rowValueUF(rows.reserva, precioFinalUF);
  const pieUF = rowValueUF(rows.pie, precioFinalUF);
  const contraEscrituraUF = rowValueUF(rows.contraEscritura, precioFinalUF);
  const hipotecarioUF = rowValueUF(rows.hipotecario, precioFinalUF);
  // La reserva queda fuera: lo que debe sumar el precio es Pie + Contra
  // escritura + Crédito hipotecario.
  const totalDistribuidoUF = pieUF + contraEscrituraUF + hipotecarioUF;
  const faltanteUF = precioFinalUF - totalDistribuidoUF;
  const distribucionValidada = Math.abs(faltanteUF) < 0.01;
  const toCLP = (uf) => (valorUF ? uf * valorUF : 0);

  // Monto escrito en UF o en pesos -> UF (con la UF de hoy si viene en $).
  const aUF = (monto, moneda) => {
    const n = Number(monto) || 0;
    if (moneda === "CLP") return valorUF ? n / valorUF : 0;
    return n;
  };

  const cuotasPlan = useMemo(
    () =>
      calcularPlanCuotas(
        pieUF,
        cuotasPie,
        { activa: primeraCuotaDistinta, monto: aUF(primeraCuotaMonto, primeraCuotaMoneda) },
        { activa: ultimaCuotaDistinta, monto: aUF(ultimaCuotaMonto, ultimaCuotaMoneda) }
      ),
    [pieUF, cuotasPie, primeraCuotaDistinta, primeraCuotaMonto, primeraCuotaMoneda, ultimaCuotaDistinta, ultimaCuotaMonto, ultimaCuotaMoneda, valorUF]
  );

  const quoteSnapshot = () => ({
    clientName: cliente?.cliente || null,
    clientRut: cliente?.rut || null,
    clientPhone: cliente?.telefono || null,
    agentName: cliente?.ejecutivo || null,
    units: unidad
      ? [
          { label: `Unidad ${unidad.unidad}`, tipologia: unidad.tipologia, area: unidad.area, priceUF: Number(unidad.precio) || 0 },
          ...(estacionamiento
            ? [{ label: `Estacionamiento ${estacionamiento.unidad}`, tipologia: "Estacionamiento", area: estacionamiento.area, priceUF: Number(estacionamiento.precio) || 0 }]
            : []),
        ]
      : [],
    subtotal: precioListaUF,
    discount: descuentoUF,
    descuentoPct,
    precioFinalUF,
    valorUF,
    reservaUF,
    reservaFueraDelPrecio: true,
    pieUF,
    contraEscrituraUF,
    // Las cuotas son del Pie; el PDF distingue esto de las simulaciones
    // antiguas (cuotas en Contra escritura) por la marca cuotasEnPie.
    cuotasEnPie: true,
    cuotasPie,
    cuotasContraEscritura: 1,
    cuotasPlan,
    hipotecarioRowUF: hipotecarioUF,
    totalDistribuidoUF,
    faltanteUF,
    distribucionValidada,
    observaciones: observaciones?.trim() || null,
  });

  async function ensureCotizacion() {
    if (savedCotizacion) return savedCotizacion;
    if (!rutCliente || !unidadId) return null;
    setSaving(true);
    setError("");
    try {
      const saved = await guardarCotizacionGenerada({
        rutCliente,
        unidadId,
        secondaryIds: estacionamiento ? [estacionamiento.id] : [],
        subtotal: precioListaUF,
        descuento: descuentoUF,
        precioFinal: precioFinalUF,
        reserva: reservaUF,
        observaciones: observaciones?.trim() || "",
        snapshot: quoteSnapshot(),
      });
      setSavedCotizacion(saved);
      setHistorial((prev) => [saved, ...prev].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      setTodasSimulaciones((prev) => [saved, ...prev]);
      return saved;
    } catch (e) {
      setError(e.message || "No se pudo guardar la simulación.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  function closePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
  }

  async function abrirVistaPrevia() {
    if (!unidadId) {
      setError("Elige una unidad antes de generar la simulación.");
      return;
    }
    setError("");
    setGeneratingPreview(true);
    try {
      const saved = await ensureCotizacion();
      if (!saved) return;
      const doc = buildQuotePdfDoc({ ...saved.snapshot, displayId: saved.displayId });
      closePreview();
      setPreviewUrl(doc.output("bloburl"));
    } catch (e) {
      setError(e.message || "No se pudo generar la vista previa.");
    } finally {
      setGeneratingPreview(false);
    }
  }

  async function verCotizacionAnterior(cot) {
    const doc = buildQuotePdfDoc({ ...cot.snapshot, displayId: cot.displayId });
    closePreview();
    setPreviewUrl(doc.output("bloburl"));
  }

  async function eliminarSimulacion(cot) {
    if (!window.confirm(`¿Eliminar la simulación N°${quoteNumber(cot.displayId)}? Esta acción no se puede deshacer.`)) return;
    setEliminandoId(cot.id);
    try {
      await eliminarCotizacionGenerada(cot.id);
      setHistorial((prev) => prev.filter((c) => c.id !== cot.id));
      setTodasSimulaciones((prev) => prev.filter((c) => c.id !== cot.id));
      if (savedCotizacion?.id === cot.id) {
        setSavedCotizacion(null);
        closePreview();
      }
    } catch (e) {
      setError(e.message || "No se pudo eliminar la simulación.");
    } finally {
      setEliminandoId(null);
    }
  }

  const seleccionarCliente = (g) => {
    setRutCliente(g.rut);
    setBuscarCliente("");
    setClienteManual(null);
    setUnidadId("");
    setSavedCotizacion(null);
    closePreview();
  };

  function confirmarClienteManual() {
    const rut = normalizeRut(rutManualInput);
    const nombre = nombreManual.trim();
    if (!rut) {
      setErrorManual("Ingresa el RUT del cliente.");
      return;
    }
    if (!nombre) {
      setErrorManual("Ingresa el nombre del cliente.");
      return;
    }
    setErrorManual("");
    setClienteManual({ rut, cliente: nombre, telefono: "", ejecutivo: "" });
    setRutCliente(rut);
    setMostrarClienteManual(false);
    setNombreManual("");
    setRutManualInput("");
    setUnidadId("");
    setSavedCotizacion(null);
    closePreview();
  }

  function quitarCliente() {
    setRutCliente("");
    setClienteManual(null);
    setUnidadId("");
    setEstacionamientoId("");
    setSavedCotizacion(null);
    closePreview();
  }

  return (
    <div className={PAGE_CLASS}>
      <div className="pg-banner flex items-start justify-between flex-wrap gap-4">
        <SkylineBanner />
        <div className="flex-1 min-w-[200px] pg-title">
          <div className="pg-eyebrow">MDA GESTIÓN COMERCIAL</div>
          <h1 className="font-display text-3xl text-[#13234A]"><T>Simulador</T></h1>
          <p className="text-sm text-stone-500 mt-1">Cotiza y simula el financiamiento de una unidad</p>
        </div>
        <UfChip />
      </div>
      <ComercialBar />

      {(() => {
        const hoyIso = new Date().toISOString().slice(0, 10);
        const mesIso = hoyIso.slice(0, 7);
        const iso = (c) => String(c.createdAt || "").slice(0, 10);
        const meses = [];
        for (let i = 7; i >= 0; i--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); meses.push(d.toISOString().slice(0, 7)); }
        const serie = (arr) => meses.map((m) => ({ v: arr.filter((c) => iso(c).startsWith(m)).length }));
        const delMes = todasSimulaciones.filter((c) => iso(c).startsWith(mesIso));
        const hoyL = todasSimulaciones.filter((c) => iso(c) === hoyIso);
        const clientes = new Set(todasSimulaciones.map((c) => c.rutCliente).filter(Boolean));
        return (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <KpiCard label="Simulaciones" value={todasSimulaciones.length} icon={Calculator} tone="blue" serie={serie(todasSimulaciones)} />
            <KpiCard label="Hoy" value={hoyL.length} icon={CalendarCheck} tone="green" serie={serie(hoyL)} />
            <KpiCard label="Este mes" value={delMes.length} icon={CalendarDays} tone="amber" serie={serie(delMes)} />
            <KpiCard label="Clientes simulados" value={clientes.size} icon={Users} tone="purple" />
          </div>
        );
      })()}

      {error && <div className="mb-4 border border-rose-300 bg-rose-50 text-rose-800 text-sm px-3 py-2">{error}</div>}

      {/* Paso 1: cliente */}
      <Panel className="mb-4">
        <div className="flex items-center gap-2.5 mb-3"><span className="w-7 h-7 rounded-[10px] bg-gradient-to-br from-[#2F7BE0] to-[#1E5AA8] text-white text-sm font-semibold flex items-center justify-center shadow-sm">1</span><span className="text-xs text-[#1E5AA8] uppercase tracking-[0.1em] font-semibold">Elige el cliente</span></div>
        {cliente ? (
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <span className="font-medium">{cliente.cliente}</span>
              <span className="text-xs text-stone-400 ml-2">
                RUT {cliente.rut} · {cliente.ejecutivo || "sin ejecutivo"}
                {!clienteGestion && <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-700">Cliente nuevo (no está en la cartera)</span>}
              </span>
            </div>
            <button onClick={quitarCliente} className="text-xs text-stone-500 hover:text-[#0F3D66] underline">
              Elegir otro cliente
            </button>
          </div>
        ) : mostrarClienteManual ? (
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
              <Field label="Nombre del cliente">
                <input value={nombreManual} onChange={(e) => setNombreManual(e.target.value)} className="ipt" placeholder="Nombre completo" />
              </Field>
              <Field label="RUT">
                <input value={rutManualInput} onChange={(e) => setRutManualInput(e.target.value)} className="ipt" placeholder="12345678-9" />
              </Field>
            </div>
            {errorManual && <p className="text-xs text-rose-600 mb-2">{errorManual}</p>}
            <div className="flex items-center gap-3">
              <button
                onClick={confirmarClienteManual}
                className="bg-[#0F3D66] hover:bg-[#1E5AA8] text-white text-sm rounded-full px-4 py-1.5"
              >
                Usar este cliente
              </button>
              <button
                onClick={() => { setMostrarClienteManual(false); setErrorManual(""); }}
                className="text-xs text-stone-500 hover:text-[#0F3D66] underline"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <input
              value={buscarCliente}
              onChange={(e) => setBuscarCliente(e.target.value)}
              placeholder="Buscar por nombre o RUT…"
              className="w-full border border-stone-300 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-[#1E5AA8]"
            />
            {clientesFiltrados.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white border border-stone-200 rounded-xl shadow-lg max-h-64 overflow-y-auto">
                {clientesFiltrados.map((g) => (
                  <button
                    key={g.rut}
                    onClick={() => seleccionarCliente(g)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-stone-50 border-b border-stone-50 last:border-0"
                  >
                    <span className="font-medium">{g.cliente || "(sin nombre)"}</span>
                    <span className="text-xs text-stone-400 ml-2">RUT {g.rut}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-stone-400 mt-2">
              ¿El cliente todavía no está en tu cartera?{" "}
              <button onClick={() => setMostrarClienteManual(true)} className="text-[#0F3D66] underline">
                Ingresarlo manualmente
              </button>
            </p>
          </div>
        )}
      </Panel>

      {/* Paso 2: unidad */}
      {cliente && (
        <Panel className="mb-4">
          <div className="flex items-center gap-2.5 mb-3"><span className="w-7 h-7 rounded-[10px] bg-gradient-to-br from-[#2F7BE0] to-[#1E5AA8] text-white text-sm font-semibold flex items-center justify-center shadow-sm">2</span><span className="text-xs text-[#1E5AA8] uppercase tracking-[0.1em] font-semibold">Elige la unidad</span></div>
          {unidad ? (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-sm">
                <span className="font-medium">Unidad {unidad.unidad}{unidad.modelo ? ` (Modelo ${unidad.modelo})` : ""}</span>
                <span className="text-xs text-stone-400 ml-2">
                  {unidad.tipologia || "—"} · {unidad.area ? `${unidad.area} m²` : "—"} · {currency(unidad.precio)} UF
                </span>
              </div>
              <button onClick={() => { setUnidadId(""); setEstacionamientoId(""); setSavedCotizacion(null); closePreview(); }} className="text-xs text-stone-500 hover:text-[#0F3D66] underline">
                Elegir otra unidad
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <input
                  value={buscarUnidad}
                  onChange={(e) => setBuscarUnidad(e.target.value)}
                  placeholder="Buscar por unidad o tipología…"
                  className="flex-1 min-w-[180px] border border-stone-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#1E5AA8]"
                />
                <select
                  value={filtroTipologia}
                  onChange={(e) => setFiltroTipologia(e.target.value)}
                  className="border border-stone-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#1E5AA8]"
                >
                  <option value="">Todas las tipologías</option>
                  {tipologiasDisponibles.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              {unidadesFiltradas.length === 0 ? (
                <p className="text-sm text-stone-400">No hay unidades cargadas. Sube el listado de precios en la pestaña "Carga".</p>
              ) : (
                <div className="border border-stone-200 rounded-xl max-h-72 overflow-y-auto divide-y divide-stone-100">
                  {unidadesFiltradas.slice(0, 100).map((u) => {
                    const disponible = u.estado === "Disponible";
                    return (
                      <button
                        key={u.id}
                        onClick={() => elegirUnidad(u)}
                        disabled={!disponible}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm ${
                          disponible ? "hover:bg-stone-50" : "opacity-50 cursor-not-allowed bg-stone-50/50"
                        }`}
                      >
                        <span className="min-w-0">
                          Unidad {u.unidad}{u.modelo ? ` (Modelo ${u.modelo})` : ""}{" "}
                          <span className="text-xs text-stone-400">{u.tipologia || "—"} · {u.area ? `${u.area} m²` : "—"}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full border ${
                              disponible ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-stone-200 text-stone-500 border-stone-300"
                            }`}
                          >
                            {u.estado}
                          </span>
                          <span className="text-xs font-mono">{currency(u.precio)} UF</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Panel>
      )}

      {/* Paso 3: estacionamiento (opcional) */}
      {unidad && (
        <Panel className="mb-4">
          <div className="flex items-center gap-2.5 mb-3"><span className="w-7 h-7 rounded-[10px] bg-gradient-to-br from-[#2F7BE0] to-[#1E5AA8] text-white text-sm font-semibold flex items-center justify-center shadow-sm">3</span><span className="text-xs text-[#1E5AA8] uppercase tracking-[0.1em] font-semibold">Agrega un estacionamiento (opcional)</span></div>
          {estacionamiento ? (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-sm">
                <span className="font-medium">Estacionamiento {estacionamiento.unidad}</span>
                <span className="text-xs text-stone-400 ml-2">{currency(estacionamiento.precio)} UF</span>
              </div>
              <button onClick={() => elegirEstacionamiento("")} className="text-xs text-stone-500 hover:text-[#0F3D66] underline">
                Quitar estacionamiento
              </button>
            </div>
          ) : estacionamientosFiltrados.length === 0 ? (
            <p className="text-sm text-stone-400">No hay estacionamientos disponibles en el listado.</p>
          ) : (
            <div className="border border-stone-200 rounded-xl max-h-56 overflow-y-auto divide-y divide-stone-100">
              {estacionamientosFiltrados.slice(0, 100).map((e) => (
                <button
                  key={e.id}
                  onClick={() => elegirEstacionamiento(e.id)}
                  className="w-full flex items-center justify-between px-3 py-2 text-left text-sm hover:bg-stone-50"
                >
                  <span>Estacionamiento {e.unidad}</span>
                  <span className="text-xs font-mono">{currency(e.precio)} UF</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* Paso 3: financiamiento */}
      {unidad && (
        <>
          <Panel className="mb-4">
            <div className="flex items-center gap-2.5 mb-3"><span className="w-7 h-7 rounded-[10px] bg-gradient-to-br from-[#2F7BE0] to-[#1E5AA8] text-white text-sm font-semibold flex items-center justify-center shadow-sm">4</span><span className="text-xs text-[#1E5AA8] uppercase tracking-[0.1em] font-semibold">Financiamiento</span></div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <Field label="Precio lista (UF)">
                <div className="ipt bg-stone-50 font-semibold text-[#0F3D66]">{currency(precioListaUF)}</div>
              </Field>
              <Field label={`Descuento (%)${unidad.descuentoMax != null ? ` — máx. ${unidad.descuentoMax}%` : ""}`}>
                <input
                  type="number"
                  value={descuentoPct}
                  onChange={(e) => setDescuentoPct(e.target.value)}
                  className="ipt"
                />
              </Field>
              <Field label="Bono pie (UF)">
                <div className="ipt bg-emerald-50 text-emerald-700 font-medium">{currencyDecimal(descuentoUF)}</div>
              </Field>
              <Field label="Precio lista (CLP)">
                <div className="ipt bg-stone-50">{valorUF ? `$${currency(toCLP(precioListaUF))}` : "—"}</div>
              </Field>
            </div>

            <div className="text-xs text-stone-400 uppercase tracking-wide mb-2">Distribución del pie</div>
            <div className="border border-stone-200 rounded-xl overflow-hidden">
              <div className={`grid ${GRID_DISTRIBUCION} gap-2 px-3 py-2 text-[10px] text-stone-400 uppercase bg-stone-50`}>
                <span>Concepto</span>
                <span>%</span>
                <span>UF</span>
                <span>$ (CLP)</span>
                <span>Cuotas</span>
              </div>
              {Object.keys(rows).filter((key) => key !== "reserva").map((key) => {
                const row = rows[key];
                const ufValue = rowValueUF(row, precioFinalUF);
                const pctValue = precioFinalUF > 0 ? (ufValue / precioFinalUF) * 100 : 0;
                return (
                  <div key={key} className={`grid ${GRID_DISTRIBUCION} gap-2 px-3 py-2 items-center border-t border-stone-100 text-sm`}>
                    <span>{ROW_LABEL[key]}</span>
                    <input
                      type="number"
                      value={row.modo === "%" ? row.valor : Math.round(pctValue * 100) / 100}
                      onChange={(e) => setRow(key, { modo: "%", valor: e.target.value })}
                      className="ipt text-xs"
                      style={{ width: "104px" }}
                    />
                    <input
                      type="number"
                      value={row.modo === "UF" ? row.valor : Math.round(ufValue * 100) / 100}
                      onChange={(e) => setRow(key, { modo: "UF", valor: e.target.value })}
                      className="ipt text-xs"
                      style={{ width: "104px" }}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={
                        valorUF
                          ? miles(row.modo === "CLP" ? soloDigitos(row.valor) : String(Math.round(ufValue * valorUF)))
                          : ""
                      }
                      onChange={(e) => setRow(key, { modo: "CLP", valor: soloDigitos(e.target.value) })}
                      disabled={!valorUF}
                      placeholder={valorUF ? "" : "UF no disponible"}
                      className="ipt text-xs"
                      style={{ width: "128px" }}
                    />
                    {key === "pie" ? (
                      <select
                        value={cuotasPie}
                        onChange={(e) => setCuotasPie(Number(e.target.value))}
                        className="ipt text-xs"
                        style={{ width: "80px" }}
                      >
                        {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    ) : (
                      <span />
                    )}
                  </div>
                );
              })}
            </div>
            {/* La reserva va aparte de la distribución: es un fondo de
                administración que se cobra además del precio, no parte de él. */}
            <div className="mt-3 border border-stone-200 rounded-xl px-3 py-2 flex items-center gap-3 flex-wrap bg-stone-50/60">
              <div className="text-sm">
                Reserva <span className="text-xs text-stone-400">— fondo de administración, se cobra aparte (no forma parte del precio)</span>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <input
                  type="number"
                  value={rows.reserva.valor}
                  onChange={(e) => setRow("reserva", { modo: "UF", valor: e.target.value })}
                  className="ipt text-xs"
                  style={{ width: "104px" }}
                />
                <span className="text-xs text-stone-500">UF{valorUF ? ` · $${currency(toCLP(reservaUF))}` : ""}</span>
              </div>
            </div>
            {cuotasPie > 1 && (
              <div className="mt-3 border border-stone-200 rounded-xl p-3 bg-stone-50/60">
                <div className="text-xs text-stone-400 uppercase tracking-wide mb-2">
                  Primera y/o última cuota con monto distinto (opcional)
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={primeraCuotaDistinta}
                      onChange={(e) => setPrimeraCuotaDistinta(e.target.checked)}
                    />
                    Primera cuota
                  </label>
                  {primeraCuotaDistinta && (
                    <MontoCuotaInput
                      value={primeraCuotaMonto}
                      moneda={primeraCuotaMoneda}
                      onValue={setPrimeraCuotaMonto}
                      onMoneda={setPrimeraCuotaMoneda}
                      valorUF={valorUF}
                    />
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={ultimaCuotaDistinta}
                      onChange={(e) => setUltimaCuotaDistinta(e.target.checked)}
                    />
                    Última cuota
                  </label>
                  {ultimaCuotaDistinta && (
                    <MontoCuotaInput
                      value={ultimaCuotaMonto}
                      moneda={ultimaCuotaMoneda}
                      onValue={setUltimaCuotaMonto}
                      onMoneda={setUltimaCuotaMoneda}
                      valorUF={valorUF}
                    />
                  )}
                </div>
                <p className="text-xs text-stone-500 mt-3">
                  {cuotasPlan.length > 0 && (cuotasPlan[0].especial || cuotasPlan[cuotasPlan.length - 1].especial) ? (
                    <>
                      Cuota 1: {currencyDecimal(cuotasPlan[0].montoUF)} UF
                      {cuotasPlan.length > 1 && (
                        <>
                          {" "}· Cuotas del medio ({cuotasPlan.filter((c, i) => !c.especial && i !== 0 && i !== cuotasPlan.length - 1).length}):{" "}
                          {currencyDecimal(cuotasPlan.find((c) => !c.especial)?.montoUF || 0)} UF cada una
                        </>
                      )}
                      {" "}· Cuota {cuotasPlan.length}: {currencyDecimal(cuotasPlan[cuotasPlan.length - 1].montoUF)} UF
                    </>
                  ) : (
                    <>
                      Pie en {cuotasPie} cuotas de {currencyDecimal(pieUF / cuotasPie)} UF cada una
                    </>
                  )}{" "}
                  (el plan de pago va en la segunda hoja del PDF).
                </p>
              </div>
            )}
            <div className={`mt-3 text-xs font-medium ${distribucionValidada ? "text-emerald-700" : "text-amber-700"}`}>
              {distribucionValidada
                ? `✓ Distribución validada al 100% (${currency(totalDistribuidoUF)} UF ingresadas de ${currency(precioFinalUF)} UF)`
                : faltanteUF > 0
                ? `Llevas ${currencyDecimal(totalDistribuidoUF)} UF ingresadas de ${currency(precioFinalUF)} UF — faltan ${currencyDecimal(faltanteUF)} UF por distribuir`
                : `Llevas ${currencyDecimal(totalDistribuidoUF)} UF ingresadas de ${currency(precioFinalUF)} UF — sobran ${currencyDecimal(-faltanteUF)} UF distribuidas de más`}
            </div>

            <Field label="Observaciones" className="mt-4">
              <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2} className="ipt" />
            </Field>

            <div className="flex items-center gap-3 mt-4 flex-wrap">
              <button
                onClick={abrirVistaPrevia}
                disabled={generatingPreview || saving}
                className="bg-[#0F3D66] hover:bg-[#1E5AA8] disabled:opacity-50 text-white text-sm rounded-full px-5 py-2 flex items-center gap-2"
              >
                {generatingPreview || saving ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                {generatingPreview || saving ? "Generando…" : "Vista previa y guardar"}
              </button>
              {savedCotizacion && (
                <span className="text-xs text-emerald-700 flex items-center gap-1">
                  <Check size={13} /> Guardada como N°{quoteNumber(savedCotizacion.displayId)}
                </span>
              )}
            </div>
          </Panel>
        </>
      )}

      {/* Vista previa del PDF — fuera del paso 4 a propósito: también se
          usa para "Ver PDF" de una simulación del historial o del listado
          general de abajo, donde puede no haber ninguna unidad elegida en
          el paso 2 ahora mismo. */}
      {previewUrl && (
        <div ref={previewRef}>
          <Panel className="mb-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs text-stone-400 uppercase tracking-wide">Vista previa</div>
              <a href={previewUrl} download={`Simulacion-${cliente?.cliente || "cliente"}.pdf`} className="text-xs text-[#0F3D66] underline">
                Descargar PDF
              </a>
            </div>
            <iframe title="Vista previa simulación" src={previewUrl} className="w-full h-[600px] border border-stone-200 rounded-xl" />
          </Panel>
        </div>
      )}

      {/* Historial del cliente */}
      {cliente && historial.length > 0 && (
        <Panel title={`Simulaciones anteriores de ${cliente.cliente}`} className="mb-4">
          <div className="flex flex-col gap-1">
            {historial.map((c) => (
              <div key={c.id} className="flex items-center justify-between text-sm border-b border-stone-50 py-2 last:border-0">
                <span>
                  N°{quoteNumber(c.displayId)} · {new Date(c.createdAt).toLocaleDateString("es-CL")} ·{" "}
                  {c.snapshot?.units?.[0]?.label || "—"} · {c.snapshot?.units?.[0]?.tipologia || "—"} · {currency(c.precioFinal)} UF
                </span>
                <span className="flex items-center gap-3 shrink-0 ml-2">
                  <button onClick={() => verCotizacionAnterior(c)} className="text-xs text-[#0F3D66] underline flex items-center gap-1">
                    <ChevronLeft size={12} className="rotate-180" /> Ver PDF
                  </button>
                  {puedeEliminar && (
                    <button
                    onClick={() => eliminarSimulacion(c)}
                    disabled={eliminandoId === c.id}
                    className="text-xs text-rose-600 hover:text-rose-800 underline flex items-center gap-1 disabled:opacity-50"
                  >
                    {eliminandoId === c.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Eliminar
                  </button>
                    )}
                </span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Todas las simulaciones realizadas, de cualquier cliente */}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <span className="font-display text-lg text-[#13234A]">Todas las simulaciones</span>
          <div className="ml-auto flex items-center gap-2 border border-stone-300 rounded-full px-4 py-1.5 w-72 bg-white">
            <Search size={14} className="text-stone-400" />
            <input
              value={buscarTodas}
              onChange={(e) => setBuscarTodas(e.target.value)}
              placeholder="Buscar por cliente o RUT…"
              className="text-sm bg-transparent focus:outline-none w-full"
            />
          </div>
        </div>
        {(() => {
          const q = normalizarBusqueda(buscarTodas);
          const lista = !q
            ? todasSimulaciones
            : todasSimulaciones.filter(
                (c) =>
                  normalizarBusqueda(c.snapshot?.clientName || "").includes(q) ||
                  (c.rutCliente || "").toLowerCase().includes(q)
              );
          if (lista.length === 0) {
            return <p className="text-sm text-stone-400">Sin simulaciones{buscarTodas ? " para esa búsqueda" : " registradas todavía"}.</p>;
          }
          const COLS = "md:grid-cols-[0.5fr_0.8fr_2fr_1fr_0.8fr_0.9fr_1.4fr]";
          return (
            <div className="border border-[#E3EAF7] rounded-xl overflow-hidden">
              <div className={`hidden md:grid ${COLS} gap-2 px-4 py-3 text-[11px] text-white uppercase tracking-wide font-semibold bg-[#0F2F5C]`}>
                <span>N°</span><span>Fecha</span><span>Cliente</span><span>RUT</span><span>Unidad</span><span>Valor UF</span><span className="text-right">Acciones</span>
              </div>
              <div className="max-h-96 overflow-y-auto divide-y divide-stone-100 bg-white">
                {lista.slice(0, 200).map((c) => (
                  <div key={c.id} className={`grid grid-cols-1 ${COLS} gap-x-2 gap-y-0.5 items-center px-4 py-2.5 text-sm hover:bg-[#F4F8FF]`}>
                    <span className="text-xs text-stone-500">N°{quoteNumber(c.displayId)}</span>
                    <span className="text-xs text-stone-500">{new Date(c.createdAt).toLocaleDateString("es-CL")}</span>
                    <span className="font-medium text-[#13234A] truncate">{c.snapshot?.clientName || "(sin nombre)"}</span>
                    <span className="text-xs text-stone-500">{c.rutCliente}</span>
                    <span className="text-xs">
                      <span className="px-2.5 py-1 rounded-full bg-[#E6EEFF] text-[#1E5AA8] font-semibold">{c.snapshot?.units?.[0]?.label || "—"}</span>
                    </span>
                    <span className="text-xs font-semibold text-[#13234A]">{currency(c.precioFinal)} UF</span>
                    <span className="flex items-center gap-2 md:justify-end">
                      <button onClick={() => verCotizacionAnterior(c)} className="text-xs text-[#1E5AA8] border border-[#C9D9F2] hover:bg-[#E6EEFF] rounded-full px-3 py-1 flex items-center gap-1">
                        <FileText size={12} /> Ver PDF
                      </button>
                      {puedeEliminar && (
                        <button
                          onClick={() => eliminarSimulacion(c)}
                          disabled={eliminandoId === c.id}
                          className="text-xs text-rose-600 border border-rose-200 hover:bg-rose-50 rounded-full px-3 py-1 flex items-center gap-1 disabled:opacity-50"
                        >
                          {eliminandoId === c.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Eliminar
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {lista.length > 200 && (
                <p className="text-[11px] text-stone-400 p-2">Mostrando las primeras 200 de {lista.length} simulaciones. Usa el buscador para acotar.</p>
              )}
            </div>
          );
        })()}
      </Panel>
    </div>
  );
}
