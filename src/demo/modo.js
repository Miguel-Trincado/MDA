// Modo demo: la ruta /demo muestra Nominación y Escrituración sin login, con datos de ejemplo embebidos.
export const MODO_DEMO = typeof location !== "undefined" && /^\/demo(\/|$)/.test(location.pathname);
export const NOMBRE_APP = "MDA";
