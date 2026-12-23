import { useEffect, useRef, useState } from "react";
import { ClaudeAccount, GithubAccount } from "../lib/api";
import { Icon } from "../lib/icons";
import { t } from "../lib/i18n";
import { updateSettings, useSettings } from "../lib/settings";
import { ACCENT_PRESETS, applyAccent, currentAccent } from "../lib/theme";
import { setLanguage, Toggle } from "./Settings";

type Account = { github: GithubAccount | null; claude: ClaudeAccount | null };

/** The GitHub photo; without one (or offline) the first letter of the name */
export function Avatar({ github, claude, size }: Account & { size: number }) {
  const url = github?.avatarUrl ?? null;
  const [broken, setBroken] = useState<string | null>(null);
  const name = github?.name ?? github?.login ?? claude?.name ?? claude?.email;
  const box = { width: size, height: size, fontSize: size * 0.46 };
  if (url && broken !== url) return <img className="avatar" style={box} src={url} alt="" onError={() => setBroken(url)} />;
  return (
    <span className="avatar" style={box}>
      {name ? name[0].toLocaleUpperCase("tr") : <Icon name="user" size={size * 0.62} />}
    </span>
  );
}

type Props = Account & {
  /** Something else covers the window */
  hidden: boolean;
  /** Opens the settings window, optionally on one of its sections */
  onSettings: (section?: string) => void;
};

/** Profile photo at the bottom of the activity bar, with quick settings above it */
export function AccountMenu({ hidden, github, claude, onSettings }: Props) {
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const [accent, setAccent] = useState(currentAccent);
  const ref = useRef<HTMLDivElement>(null);

  // Settings opened from the menu bar or a shortcut go on top
  useEffect(() => {
    if (hidden) setOpen(false);
  }, [hidden]);

  useEffect(() => {
    if (!open) return;
    setAccent(currentAccent());
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", close, true);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("keydown", close, true);
    };
  }, [open]);

  const go = (section?: string) => {
    setOpen(false);
    onSettings(section);
  };
  const name = github?.name ?? github?.login ?? claude?.name ?? claude?.email;
  const detail = github?.login ? `@${github.login}` : claude?.name ? claude.email : null;

  return (
    <div className="account-menu" ref={ref}>
      <button className={`activity-item ${open ? "active" : ""}`} title={t("Hesap ve ayarlar")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Avatar github={github} claude={claude} size={24} />
      </button>
      {open && (
        <div className="account-panel">
          <button className="account-panel-head" onClick={() => go("accounts")} title={t("Hesaplar")}>
            <Avatar github={github} claude={claude} size={34} />
            <span>
              <b>{name ?? t("Hesap bağla")}</b>
              {detail && <small>{detail}</small>}
            </span>
          </button>
          <div className="account-panel-sep" />
          <div className="account-panel-row">
            <span>{t("Dil")}</span>
            <div className="segmented small two">
              <button className={settings.language === "tr" ? "on" : ""} onClick={() => setLanguage("tr")}>Türkçe</button>
              <button className={settings.language === "en" ? "on" : ""} onClick={() => setLanguage("en")}>English</button>
            </div>
          </div>
          <div className="account-panel-row">
            <span>{t("Vurgu rengi")}</span>
            <div className="account-dots">
              {ACCENT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={accent.toLowerCase() === p.color ? "on" : ""}
                  style={{ background: p.color, color: p.color }}
                  title={p.name}
                  onClick={() => {
                    setAccent(p.color);
                    applyAccent(p.color);
                  }}
                />
              ))}
            </div>
          </div>
          <div className="account-panel-row">
            <span>{t("Rahatsız etme")}</span>
            <Toggle value={settings.doNotDisturb} onChange={(v) => updateSettings({ doNotDisturb: v })} />
          </div>
          <div className="account-panel-sep" />
          <button className="account-panel-item" onClick={() => go("shortcuts")}>
            <Icon name="keyboard" size={17} /> {t("Kısayollar")}
          </button>
          <button className="account-panel-item" onClick={() => go()}>
            <Icon name="settings" size={17} /> {t("Ayarlar")} <kbd>{t("⌘,")}</kbd>
          </button>
        </div>
      )}
    </div>
  );
}
