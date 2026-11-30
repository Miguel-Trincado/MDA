// Modo "abierto": la ruta /abierto muestra Nominación, Escrituración y Recaudación sin login, con datos de ejemplo embebidos.
export const MODO_DEMO = typeof location !== "undefined" && /^\/abierto(\/|$)/.test(location.pathname);
export const NOMBRE_APP = "MDA";
