import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { pendientes, sincronizar } from "../offline";
import { Icon } from "../components/icons";
import { fmtTamano, tipoArchivo } from "../components/ui";
import { FASES, useGeneracion } from "../generacion";

const NIVELES = ["PUBLICO", "RESERVADO", "SECRETO"] as const;
const STEPS = FASES.map((name) => ({ id: name.toLowerCase(), name }));

export default function Cargar() {
  const [files, setFiles] = useState<File[]>([]);
  const [nivel, setNivel] = useState<string>("RESERVADO");
  const [titulo, setTitulo] = useState(
    "SITREP operacional " + new Date().toLocaleDateString("es-CL")
  );
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [cola, setCola] = useState(0);
  const [aviso, setAviso] = useState("");

  // El progreso vive a nivel de la aplicación (generacion.tsx): sigue aunque se cambie
  // de pestaña del sistema o se recargue la página.
  const { gen, enCurso: generando, iniciar, marcarVisto, descartar } = useGeneracion();
  const { log, phase, errIdx, pipeEstado, briefingId } = gen;
  const mostrarPipe = gen.visible;

  const consoleRef = useRef<HTMLDivElement>(null);
  const pipeRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const vivo = useRef(true);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    vivo.current = true;
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    pendientes().then(setCola);
    return () => {
      vivo.current = false;
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight);
  }, [log]);

  // Si el usuario está viendo esta página cuando termina, ya vio el resultado.
  useEffect(() => {
    if (gen.visible && gen.pipeEstado !== "run") marcarVisto();
  }, [gen.visible, gen.pipeEstado, marcarVisto]);

  function addFiles(nuevos: File[]) {
    if (nuevos.length) setFiles((f) => [...f, ...nuevos]);
  }
  function quitar(i: number) {
    setFiles((f) => f.filter((_, idx) => idx !== i));
  }

  async function sync() {
    const n = await sincronizar();
    setAviso(`Sincronizados ${n} documentos de la cola.`);
    setCola(await pendientes());
  }

  async function generar() {
    if (generando) return;
    setAviso("");
    const lote = files;
    // Sin archivos nuevos solo se puede reintentar con los de la generación fallida.
    const fuenteIds = !lote.length && pipeEstado === "err" ? gen.fuenteIds : [];
    if (!lote.length && !fuenteIds?.length) return;
    requestAnimationFrame(() =>
      pipeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
    const r = await iniciar({ files: lote, nivel, titulo, online, fuenteIds });
    if (!vivo.current) return; // el usuario se fue a otra pestaña: la generación sigue igual
    if (r !== "error") setFiles((f) => f.filter((x) => !lote.includes(x)));
    setCola(await pendientes());
  }

  function stepStatus(i: number): string {
    if (errIdx !== null && i === errIdx) return "is-error";
    if (i < phase) return "is-done";
    if (i === phase && generando) return "is-active";
    if (i === phase && pipeEstado === "run") return "is-active";
    return "";
  }
  function stepEstadoTexto(s: string): string {
    if (s === "is-done") return "Completado";
    if (s === "is-active") return "En proceso…";
    if (s === "is-error") return "Error";
    return "En espera";
  }

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <div>
          <div className="eyebrow">Flujo operativo · Cargar → Generar → Exportar</div>
          <h1 className="page-title">Cargar documentos y generar SITREP</h1>
        </div>
        <div className="row gap2">
          {!online && (
            <div className="conn is-off">
              <span className="conn__led" />
              <span>OFFLINE</span>
            </div>
          )}
          {cola > 0 && (
            <button className="btn btn--secondary" onClick={sync} disabled={!online}>
              <Icon name="sync" />
              Sincronizar cola ({cola})
            </button>
          )}
        </div>
      </div>

      <div className="detail-grid" style={{ gridTemplateColumns: "1fr 320px" }}>
        {/* ---- columna principal ---- */}
        <div className="stack">
          <div className="card">
            <div className="card__head">
              <div className="card__title">Documentos fuente</div>
              <span className="hint">{files.length} archivo{files.length === 1 ? "" : "s"}</span>
            </div>
            <div className="card__body">
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(Array.from(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <div
                className={"dropzone" + (drag ? " is-drag" : "")}
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  addFiles(Array.from(e.dataTransfer.files || []));
                }}
              >
                <div className="dropzone__ico">
                  <Icon name="upload" />
                </div>
                <div className="dropzone__main">
                  Arrastre documentos aquí o haga clic para seleccionar
                </div>
                <div className="dropzone__sub">
                  PDF · Word · Excel · correos (.msg/.eml) · bitácoras (.txt) — múltiples archivos
                </div>
              </div>

              {files.length > 0 && (
                <div className="filelist">
                  {files.map((f, i) => {
                    const t = tipoArchivo(f.name);
                    return (
                      <div className="fileitem" key={i}>
                        <div className={"fileitem__ico " + t.cls}>{t.label}</div>
                        <div className="fileitem__name">{f.name}</div>
                        <div className="fileitem__size tnum">{fmtTamano(f.size)}</div>
                        <button className="fileitem__x" title="Quitar" onClick={() => quitar(i)}>
                          <Icon name="x" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {aviso && (
            <div className="alert alert--ok" style={{ marginBottom: 0 }}>
              <Icon name="check-circle" />
              <span>{aviso}</span>
            </div>
          )}

          {/* ---- pipeline ---- */}
          {mostrarPipe && (
            <div className="card" ref={pipeRef} style={{ scrollMarginTop: 92 }}>
              <div className="card__head">
                <div className="card__title">
                  {generando && <span className="spin" />}
                  <span>
                    {pipeEstado === "ok"
                      ? "Síntesis completada"
                      : pipeEstado === "err"
                      ? "Error en la generación"
                      : "Procesando pipeline…"}
                  </span>
                </div>
                <span
                  className={
                    "pill " +
                    (pipeEstado === "ok"
                      ? "pill--listo"
                      : pipeEstado === "err"
                      ? "pill--borrador"
                      : "pill--generando")
                  }
                >
                  <span className="pill__dot" />
                  {pipeEstado === "ok" ? "Listo" : pipeEstado === "err" ? "Detenido" : "Generando"}
                </span>
              </div>
              <div className="card__body">
                <div className="stepper">
                  {STEPS.map((s, i) => {
                    const st = stepStatus(i);
                    return (
                      <div className={"step " + st} data-step={s.id} key={s.id}>
                        <div className="step__bar" />
                        <div className="step__row">
                          <span className="step__ico">{i + 1}</span>
                          <span className="step__name">{s.name}</span>
                        </div>
                        <div className="step__state">{stepEstadoTexto(st)}</div>
                      </div>
                    );
                  })}
                </div>

                {generando && (
                  <p className="hint mt4" style={{ marginBottom: 0 }}>
                    Puede cambiar de pestaña o seguir usando el sistema: la generación continúa en el
                    servidor y su avance se ve en la barra superior.
                  </p>
                )}

                <div className="console mt4" ref={consoleRef}>
                  <div className="console__head">
                    <span style={{ color: "var(--ok)" }}>●</span> proceso/pipeline.log — síntesis
                  </div>
                  <div>
                    {log.map((l, i) => (
                      <div className={"log-line" + (l.kind ? " log-line--" + l.kind : "")} key={i}>
                        <span className="log-line__t">{l.t}</span>
                        <span>{l.text}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {(pipeEstado === "ok" || pipeEstado === "err") && (
                  <div className="row gap2 mt4">
                    {pipeEstado === "ok" && briefingId && (
                      <Link className="btn btn--primary" to={`/briefings/${briefingId}`}>
                        <Icon name="arrow-right" />
                        Ver SITREP generado
                      </Link>
                    )}
                    {pipeEstado === "err" && (files.length > 0 || gen.fuenteIds?.length > 0) && (
                      <button className="btn btn--secondary" onClick={generar}>
                        <Icon name="sync" />
                        Reintentar
                      </button>
                    )}
                    <button className="btn btn--ghost" onClick={descartar}>
                      <Icon name="x" />
                      Cerrar
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ---- panel de parámetros ---- */}
        <div className="stack">
          <div className="card">
            <div className="card__head">
              <div className="card__title">Parámetros</div>
            </div>
            <div className="card__body stack" style={{ gap: "var(--sp-5)" }}>
              <div className="field">
                <label className="label">Título del SITREP</label>
                <input
                  className="input"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">
                  Nivel de clasificación de la carga <span className="req">*</span>
                </label>
                <div className="seg" style={{ width: "100%" }}>
                  {NIVELES.map((nv) => (
                    <button
                      key={nv}
                      className={"seg__opt" + (nivel === nv ? " is-on" : "")}
                      data-v={nv}
                      style={{ flex: 1, justifyContent: "center" }}
                      onClick={() => setNivel(nv)}
                      type="button"
                    >
                      <span className="pip" />
                      {nv.charAt(0) + nv.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
                <p className="hint">
                  Determina la cinta de clasificación y los permisos de visualización de los
                  documentos cargados.
                </p>
              </div>
              <hr className="divider" style={{ margin: 0 }} />
              <button
                className="btn btn--primary btn--lg btn--block"
                onClick={generar}
                disabled={generando || files.length === 0}
              >
                <Icon name="bolt" />
                Cargar → Generar → Exportar
              </button>
              <p className="hint" style={{ textAlign: "center" }}>
                El SITREP usa solo los documentos que adjunte aquí.
              </p>
              <p className="hint" style={{ textAlign: "center" }}>
                5 etapas · Ingestar → Normalizar → Extraer → Detectar → Sintetizar
              </p>
            </div>
          </div>

          <div className="card" style={{ background: "var(--surface-2)" }}>
            <div className="card__body">
              <div className="row gap2" style={{ alignItems: "flex-start" }}>
                <Icon name="info" style={{ width: 18, height: 18, flex: "none", marginTop: 1, color: "var(--text-muted)" }} />
                <p className="hint" style={{ margin: 0 }}>
                  El pipeline recorre <strong>Ingestar → Normalizar → Extraer → Detectar →
                  Sintetizar</strong>. La consola emite el progreso en vivo por WebSocket. Sin
                  conexión, los documentos quedan en una cola de sincronización (RF-010).
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
