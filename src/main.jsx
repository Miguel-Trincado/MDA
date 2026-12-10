import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { MODO_DEMO } from "./demo/modo";
import "./index.css";

const AppDemo = lazy(() => import("./AppDemo.jsx"));

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {MODO_DEMO ? <Suspense fallback={null}><AppDemo /></Suspense> : <App />}
  </React.StrictMode>
);
