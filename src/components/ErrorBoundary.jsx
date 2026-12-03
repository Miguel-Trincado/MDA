import { Component } from "react";

// Evita la pantalla en blanco: si un módulo falla al dibujarse (o su archivo no carga tras una actualización
// del sitio), se muestra un aviso con botón para reintentar en vez de dejar todo vacío.
const esErrorDeCarga = (e) => /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|ChunkLoadError/i.test(String(e?.message || e));

export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) {
    console.error("Error en pantalla:", error);
    // Tras un despliegue nuevo, los archivos viejos ya no existen: se recarga una vez sola para traer los nuevos.
    if (esErrorDeCarga(error)) {
      try {
        if (!sessionStorage.getItem("crm_recarga_chunk")) { sessionStorage.setItem("crm_recarga_chunk", "1"); window.location.reload(); }
      } catch { /* sin sessionStorage */ }
    }
  }
  componentDidUpdate(prev) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.silencioso) return null;
    return (
      <div className="p-10 max-w-xl">
        <div className="font-display text-xl text-[#13234A] mb-2">Esta pantalla no pudo cargarse</div>
        <div className="text-sm text-stone-600 mb-4">Puede ser una actualización reciente del sistema o un dato inesperado. Reintenta; si sigue igual, recarga la página.</div>
        <div className="flex gap-2">
          <button onClick={() => this.setState({ error: null })} className="h-10 px-4 rounded-xl bg-[#1E5AA8] text-white text-sm">Reintentar</button>
          <button onClick={() => window.location.reload()} className="h-10 px-4 rounded-xl border border-[#1E5AA8] text-[#1E5AA8] bg-white text-sm">Recargar página</button>
        </div>
        <div className="mt-4 text-[11px] text-stone-400 break-all">{String(this.state.error?.message || this.state.error).slice(0, 200)}</div>
      </div>
    );
  }
}
