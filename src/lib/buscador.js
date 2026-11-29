// Buscador de conocimiento SIN IA (costo cero): coincidencia de palabras con peso por rareza.
const PARADAS = new Set("de la el los las un una unos unas y o a en por para con sin que qué como cómo cual cuál cuales es son se su sus al del lo le les mi tu si no más mas ya hay esta este estos estas ser tiene tengo debo debe puedo puede".split(" "));
export const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const raiz = (t) => (t.length > 6 ? t.slice(0, t.length - 2) : t.length > 4 ? t.replace(/(es|s)$/, "") : t);
export const tokens = (s) => [...new Set(norm(s).split(/[^a-z0-9ñ]+/).filter((t) => t.length > 2 && !PARADAS.has(t)))].map(raiz);

// fuentes: [{ fuente, titulo, texto }]  ->  [{...fuente, puntaje}] ordenadas
export function buscar(consulta, fuentes, max = 6) {
  const q = tokens(consulta);
  if (!q.length) return [];
  const docs = fuentes.map((f) => ({ f, t: norm(f.texto), ti: norm(f.titulo) }));
  const df = Object.fromEntries(q.map((r) => [r, docs.filter((d) => d.t.includes(r) || d.ti.includes(r)).length]));
  const N = docs.length || 1;
  return docs
    .map((d) => {
      let p = 0, hit = 0;
      for (const r of q) {
        const en = d.t.split(r).length - 1;
        const enTitulo = d.ti.includes(r);
        if (en || enTitulo) { hit++; p += (Math.min(en, 4) + (enTitulo ? 4 : 0)) * Math.log(1 + N / (1 + df[r])); }
      }
      return { ...d.f, puntaje: p * (1 + hit / q.length), cubre: hit / q.length };
    })
    .filter((x) => x.puntaje > 0)
    .sort((a, b) => b.puntaje - a.puntaje)
    .slice(0, max);
}

// Parte un texto en fragmentos de ~900 caracteres por párrafos.
export function fragmentar(texto, max = 900) {
  const out = [];
  let buf = "";
  for (const p of String(texto || "").split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    for (let i = 0; i < p.length; i += max) {
      const piece = p.slice(i, i + max);
      if (buf && buf.length + piece.length + 2 > max) { out.push(buf); buf = ""; }
      buf = buf ? `${buf}\n\n${piece}` : piece;
    }
  }
  if (buf) out.push(buf);
  return out;
}
