// Generación del SITREP a nivel de la APLICACIÓN (no de la página "Cargar").
//
// El trabajo real corre en el servidor (Celery) y no depende del navegador. Antes, el
// estado del progreso y el WebSocket vivían dentro de la página Cargar: al ir a otra
// pestaña del sistema se desmontaba y el usuario "perdía" la generación. Ahora:
//   - la carga de documentos, la creación del SITREP y el seguimiento por WebSocket
//     viven aquí y siguen aunque el usuario navegue por el sistema;
//   - el estado se guarda en sessionStorage, así que también sobrevive a recargar la
//     página (F5): al volver, se reconecta y el servidor reenvía el último estado;
//   - la barra superior muestra el avance desde cualquier pestaña y avisa al terminar.
// Se usa sessionStorage (no localStorage) porque la consola trae nombres de documentos:
// se borra al cerrar la pestaña del navegador o al cerrar sesión.
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, wsUrl } from "./api";
import { useAuth } from "./auth";
import { encolarCargas } from "./offline";

export type LogKind = "" | "ok" | "err" | "warn" | "accent";
export type LogLine = { t: string; text: string; kind: LogKind };
export type PipeEstado = "run" | "ok" | "err";

export const FASES = ["Ingestar", "Normalizar", "Extraer", "Detectar", "Sintetizar"];

export type Generacion = {
  taskId: string | null;
  briefingId: string | null;
  fuenteIds: string[]; // documentos adjuntados en esta generación (se usan al reintentar)
  titulo: string;
  log: LogLine[];
  phase: number; // 0..5 (5 = completado)
  errIdx: number | null;
  pipeEstado: PipeEstado;
  visible: boolean; // hay una generación que mostrar (en curso o terminada)
  visto: boolean; // el usuario ya vio el resultado final
};

const VACIA: Generacion = {
  taskId: null, briefingId: null, fuenteIds: [], titulo: "", log: [], phase: 0, errIdx: null,
  pipeEstado: "run", visible: false, visto: true,
};
const MAX_LOG = 400;

type Ctx = {
  gen: Generacion;
  enCurso: boolean;
  iniciar: (o: {
    files: File[]; nivel: string; titulo: string; online: boolean; fuenteIds?: string[];
  }) => Promise<"ok" | "cola" | "error">;
  marcarVisto: () => void;
  descartar: () => void;
};

const GenCtx = createContext<Ctx>(null as any);
export const useGeneracion = () => useContext(GenCtx);

function linea(text: string, kind: LogKind = ""): LogLine {
  const t = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return { t, text, kind };
}

function conLinea(g: Generacion, text: string, kind: LogKind = ""): Generacion {
  return { ...g, log: [...g.log, linea(text, kind)].slice(-MAX_LOG) };
}

// El worker publica etapas crudas; aquí se traducen al stepper de 5 fases.
function etapaAFase(etapa: string): number | null {
  switch (etapa) {
    case "procesando":
    case "documento_ok":
    case "documento_error":
      return 2; // ingesta + normalización + extracción por documento
    case "detectando":
      return 3;
    case "sintetizando":
      return 4;
    case "completado":
      return 5;
    default:
      return null;
  }
}

/** Aplica un mensaje del WebSocket al estado (función pura). */
export function aplicarEtapa(g: Generacion, d: any): Generacion {
  const etapa: string = d?.etapa;
  if (!etapa || etapa === "latido") return g;
  if (etapa === "completado") {
    return conLinea(
      { ...g, phase: 5, pipeEstado: "ok", briefingId: d.briefing_id ? String(d.briefing_id) : g.briefingId },
      "✅ SITREP listo.", "ok",
    );
  }
  if (etapa === "error") {
    return conLinea(
      { ...g, pipeEstado: "err", errIdx: g.errIdx ?? Math.min(g.phase, 4) },
      "❌ Falló la generación." + (d.error ? " — " + d.error : ""), "err",
    );
  }
  if (etapa === "documento_error") {
    return conLinea(g, "· Error en documento" + (d.doc_nombre ? " — " + d.doc_nombre : "") + (d.error ? " — " + d.error : ""), "err");
  }
  const fase = etapaAFase(etapa);
  const g2 = fase !== null ? { ...g, phase: Math.max(g.phase, fase) } : g;
  if (etapa === "procesando") return conLinea(g2, "· Procesando — " + (d.doc_nombre || ""));
  if (etapa === "documento_ok") return conLinea(g2, "· Documento procesado — " + (d.doc_nombre || ""));
  if (etapa === "detectando")
    return conLinea(
      g2,
      "· Detectando inconsistencias" +
        (d.total_hechos != null ? ` — ${d.total_hechos} hechos` : "") +
        (d.modelo ? ` · ${d.modelo} (con modelos de razonamiento puede tardar varios minutos)` : ""),
      "accent",
    );
  if (etapa === "sintetizando") return conLinea(g2, d.detalle ? "· " + d.detalle : "· Sintetizando SITREP institucional", "accent");
  return conLinea(g2, "· " + etapa);
}

function leer(clave: string): Generacion | null {
  try {
    const raw = sessionStorage.getItem(clave);
    return raw ? { ...VACIA, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}
function guardar(clave: string, g: Generacion) {
  try {
    if (!g.visible) sessionStorage.removeItem(clave);
    else sessionStorage.setItem(clave, JSON.stringify(g));
  } catch {
    /* almacenamiento no disponible: el progreso igual se ve mientras no se recargue */
  }
}

export function GeneracionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const clave = user ? `sitrep.generacion.${user.username}` : "";
  const [gen, setGen] = useState<Generacion>(VACIA);
  const ws = useRef<WebSocket | null>(null);
  const reintento = useRef<number | undefined>(undefined);
  const siguiendo = useRef<string | null>(null);
  const cargado = useRef("");

  const cerrarWs = useCallback(() => {
    siguiendo.current = null;
    window.clearTimeout(reintento.current);
    const w = ws.current;
    ws.current = null;
    if (w) {
      w.onclose = null;
      w.close();
    }
  }, []);

  // Sigue el progreso por WebSocket. Si la conexión se corta (proxy, red, pestaña del
  // navegador en segundo plano) se reconecta sola: el servidor reenvía el último estado.
  const seguir = useCallback((taskId: string, intento = 0, ultimo = { raw: "" }) => {
    if (intento === 0) cerrarWs();
    siguiendo.current = taskId;
    let terminado = false;
    const w = new WebSocket(wsUrl(taskId));
    ws.current = w;
    w.onmessage = (ev) => {
      if (ev.data === ultimo.raw) return; // el último estado reenviado tras reconectar
      ultimo.raw = ev.data;
      try {
        const d = JSON.parse(ev.data);
        setGen((g) => (g.taskId === taskId ? aplicarEtapa(g, d) : g));
        if (d.etapa === "completado" || d.etapa === "error") {
          terminado = true;
          w.close();
        }
      } catch {
        /* ignora mensajes no-JSON */
      }
    };
    w.onclose = (ev) => {
      if (siguiendo.current !== taskId || terminado) return;
      if (ev.code === 4401) {
        setGen((g) => conLinea(g, "(Sesión expirada: el SITREP sigue generándose en el servidor; al volver a entrar se retoma el progreso)", "warn"));
        return;
      }
      if (intento >= 200) {
        setGen((g) => conLinea(g, "(Sin conexión con el servidor; el SITREP igual se está generando: búsquelo en el Historial)", "warn"));
        return;
      }
      if (intento === 0) setGen((g) => conLinea(g, "(Conexión de progreso interrumpida; reconectando…)", "warn"));
      reintento.current = window.setTimeout(() => seguir(taskId, intento + 1, ultimo), 3000);
    };
  }, [cerrarWs]);

  // Al iniciar sesión (o recargar la página) se recupera la generación pendiente.
  useEffect(() => {
    if (!clave) {
      cerrarWs();
      // Al cerrar sesión se borra el progreso guardado (trae nombres de documentos).
      if (cargado.current) {
        try {
          sessionStorage.removeItem(cargado.current);
        } catch {
          /* sin almacenamiento */
        }
      }
      cargado.current = "";
      setGen(VACIA);
      return;
    }
    if (cargado.current === clave) return;
    cargado.current = clave;
    const g = leer(clave);
    if (!g) return;
    if (g.pipeEstado === "run" && g.taskId) {
      setGen(conLinea(g, "(Retomando el progreso de la generación…)", "warn"));
      seguir(g.taskId);
    } else if (g.pipeEstado === "run") {
      // Se recargó la página mientras se subían los documentos: esa subida se cortó.
      setGen(conLinea({ ...g, pipeEstado: "err", errIdx: 0, visto: false },
        "La carga de documentos se interrumpió al recargar la página. Vuelva a generar.", "err"));
    } else {
      setGen(g);
    }
  }, [clave, seguir, cerrarWs]);

  useEffect(() => {
    if (clave && cargado.current === clave) guardar(clave, gen);
  }, [clave, gen]);

  useEffect(() => () => cerrarWs(), [cerrarWs]);

  // Título de la pestaña del navegador: se ve el avance aunque se esté en otra pestaña.
  const enCurso = gen.visible && gen.pipeEstado === "run";
  useEffect(() => {
    const base = "Síntesis de SITREP";
    if (enCurso) document.title = `⏳ Generando SITREP (${Math.min(gen.phase + 1, 5)}/5) · ${base}`;
    else if (gen.visible && !gen.visto) document.title = (gen.pipeEstado === "ok" ? "✅ SITREP listo · " : "⚠ Error en el SITREP · ") + base;
    else document.title = base;
  }, [enCurso, gen.phase, gen.visible, gen.visto, gen.pipeEstado]);

  const iniciar: Ctx["iniciar"] = useCallback(async ({ files, nivel, titulo, online, fuenteIds = [] }) => {
    cerrarWs();
    setGen(conLinea({ ...VACIA, titulo, fuenteIds, visible: true, visto: false }, "Iniciando síntesis · nivel " + nivel, "accent"));
    const actualizar = (f: (x: Generacion) => Generacion) => setGen(f);
    try {
      let ids = fuenteIds;
      // 1) Cargar los documentos preparados (RF-001). Sin red → cola offline.
      if (files.length) {
        if (!online) {
          await encolarCargas(files, nivel);
          actualizar((x) => conLinea({ ...x, pipeEstado: "err", errIdx: 0 },
            `Sin conexión: ${files.length} documentos en cola de sincronización.`, "warn"));
          return "cola";
        }
        actualizar((x) => conLinea(x, `Subiendo ${files.length} documento${files.length === 1 ? "" : "s"}…`));
        const r = await api.upload(files, nivel);
        // Dos archivos idénticos devuelven la misma fuente: se cuenta una sola vez.
        ids = Array.from(new Set<string>((r.fuentes ?? []).map((f: { id: string }) => String(f.id))));
        actualizar((x) => conLinea({ ...x, fuenteIds: ids }, `Cargados ${r.fuentes?.length ?? files.length} documentos.`, "ok"));
      }
      // El servidor interpreta una lista vacía como "todos los documentos": nunca se envía así.
      if (!ids.length) throw new Error("Adjunte al menos un documento para generar el SITREP.");
      // 2) Crear el SITREP (RF-004) y seguir el progreso por WebSocket.
      const r = await api.createBriefing(titulo, ids); // solo con los documentos adjuntados
      const taskId = String(r.task_id);
      actualizar((x) => conLinea({ ...x, taskId, briefingId: String(r.briefing_id) },
        `Generación encolada (${r.fuentes} fuentes). Procesando… Puede seguir usando el sistema: el progreso se ve arriba.`, "accent"));
      seguir(taskId);
      return "ok";
    } catch (e: any) {
      actualizar((x) => conLinea({ ...x, pipeEstado: "err", errIdx: x.errIdx ?? Math.min(x.phase, 4) },
        "Error: " + (e?.message || e), "err"));
      return "error";
    }
  }, [cerrarWs, seguir]);

  const marcarVisto = useCallback(() => setGen((g) => (g.visto ? g : { ...g, visto: true })), []);
  const descartar = useCallback(() => {
    cerrarWs();
    setGen(VACIA);
  }, [cerrarWs]);

  return (
    <GenCtx.Provider value={{ gen, enCurso, iniciar, marcarVisto, descartar }}>{children}</GenCtx.Provider>
  );
}
