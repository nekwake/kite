import { useEffect, useRef, useState } from "react";
import { api, basename } from "../lib/api";
import { Icon } from "../lib/icons";
import { t } from "../lib/i18n";
import { KiteLoader } from "./KiteLogo";

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  bmp: "image/bmp", ico: "image/x-icon", avif: "image/avif", svg: "image/svg+xml",
};

const ext = (path: string) => path.split(".").pop()?.toLowerCase() ?? "";
export const isImagePath = (path: string) => ext(path) in MIME;

const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

/** Shows an image file; SVGs render as images (scripts inside them never run) */
export function ImageView({ path, onOpenAsText }: { path: string; onOpenAsText: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [bytes, setBytes] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [checker, setChecker] = useState(true);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setSrc(null);
    setError(null);
    api
      .readFileBase64(path)
      .then((b64) => {
        if (!live) return;
        setBytes(Math.floor((b64.length * 3) / 4));
        setSrc(`data:${MIME[ext(path)]};base64,${b64}`);
      })
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [path]);

  const step = (dir: 1 | -1) => {
    const current = zoom === "fit" ? fitScale() : zoom;
    setZoom(Math.min(32, Math.max(0.05, current * (dir > 0 ? 1.25 : 0.8))));
  };

  // The scale "fit" works out to, so zooming continues smoothly from it
  const fitScale = () => {
    const stage = stageRef.current;
    if (!stage || !natural) return 1;
    return Math.min(1, (stage.clientWidth - 48) / natural.w, (stage.clientHeight - 48) / natural.h);
  };

  if (error) return <div className="history-empty">{error}</div>;

  return (
    <div className="image-view">
      <div className="image-toolbar">
        <span className="image-name">{basename(path)}</span>
        {natural && <span>{natural.w} × {natural.h}</span>}
        {bytes > 0 && <span>{formatSize(bytes)}</span>}
        <span className="image-spacer" />
        <button className="icon-btn" title={t("Uzaklaştır")} onClick={() => step(-1)}>−</button>
        <button className="image-zoom" onClick={() => setZoom(zoom === "fit" ? 1 : "fit")} title={t("Sığdır / gerçek boyut")}>
          {zoom === "fit" ? t("Sığdır") : `${Math.round(zoom * 100)}%`}
        </button>
        <button className="icon-btn" title={t("Yakınlaştır")} onClick={() => step(1)}>+</button>
        <button className={`icon-btn ${checker ? "on" : ""}`} title={t("Saydamlık deseni")} onClick={() => setChecker(!checker)}>
          ▦
        </button>
        {ext(path) === "svg" && (
          <button className="secondary-btn image-code" onClick={onOpenAsText}>
            <Icon name="file" size={13} /> {t("Kodu aç")}
          </button>
        )}
      </div>
      <div
        className={`image-stage ${checker ? "checker" : ""}`}
        ref={stageRef}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          step(e.deltaY < 0 ? 1 : -1);
        }}
      >
        {!src ? (
          <KiteLoader size={22} />
        ) : (
          <img
            src={src}
            alt={basename(path)}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className={zoom === "fit" ? "fit" : undefined}
            style={zoom === "fit" ? undefined : { width: natural ? natural.w * zoom : undefined, maxWidth: "none" }}
          />
        )}
      </div>
    </div>
  );
}
