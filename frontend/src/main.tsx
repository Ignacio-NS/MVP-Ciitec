import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { AuthProvider } from "./auth";
import { GeneracionProvider } from "./generacion";
import App from "./App";
import "./styles.css";

registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <GeneracionProvider>
          <App />
        </GeneracionProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
