import { createContext, useContext } from "react";

// Pestañas de la sección "Comercial": reúne Ejecutivo, Simulador y Agenda sala piloto.
// Cada pestaña respeta los permisos de su módulo (solo se muestran las que la persona puede ver).
export const GRUPO_COMERCIAL = [
  { key: "ejecutivo", label: "Ejecutivo" },
  { key: "cotizador", label: "Simulador" },
  { key: "agenda", label: "Agenda sala piloto" },
];

export const ComercialCtx = createContext(null);

// Se dibuja justo debajo del banner de cada pantalla del grupo.
export function ComercialBar() {
  const ctx = useContext(ComercialCtx);
  if (!ctx) return null;
  const { view, menus, onChange } = ctx;
  const visibles = GRUPO_COMERCIAL.filter((t) => menus[t.key]);
  if (visibles.length < 2 || !visibles.some((t) => t.key === view)) return null;
  return (
    <div className="flex gap-2 flex-wrap mb-4">
      {visibles.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`text-[13.5px] px-5 py-2 rounded-xl border transition-colors ${
            view === t.key
              ? "bg-[#1E5AA8] border-[#1E5AA8] text-white font-semibold shadow-[0_4px_12px_rgba(30,90,168,0.3)]"
              : "bg-white border-[#D5DDEE] text-[#13234A] hover:border-[#1E5AA8]"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
