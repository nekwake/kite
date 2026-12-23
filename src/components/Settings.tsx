import { createContext, Fragment, ReactNode, useContext, useEffect, useRef, useState } from "react";
import { isMac, shortcutText } from "../lib/platform";
import { Icon, IconName } from "../lib/icons";
import { api, ClaudeAccount, GithubAccount } from "../lib/api";
import { editorFont, hasLigatures, installedFonts } from "../lib/fonts";
import { ACCENT_PRESETS, applyAccent, currentAccent } from "../lib/theme";
import { DEFAULT_SETTINGS, updateSettings, useSettings, getSettings } from "../lib/settings";
import { KiteMark } from "./KiteLogo";
import { getKey, setKey } from "../lib/openrouter";
import { usageApi } from "../lib/usage";
import { UpdateCheck } from "../lib/updater";
import { t } from "../lib/i18n";
import { pushNotice } from "../lib/notifications";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

function TestNotificationRow() {
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    const body = t("Bildirimler çalışıyor 🪁");
    pushNotice({ kind: "success", title: "Kite", body });
    try {
      let ok = await isPermissionGranted();
      if (!ok) ok = (await requestPermission()) === "granted";
      if (ok) sendNotification({ title: "Kite", body });
      setResult({ ok, text: ok ? "Gönderildi. Görünmediyse sistem ayarlarından Kite'a izin ver" : "İzin yok. Sistem ayarları > Bildirimler'den Kite'a izin ver" });
    } catch (e) {
      setResult({ ok: false, text: String(e) });
    }
  };
  return (
    <Row label="Deneme" hint="İzin ister ve örnek bir bildirim gönderir" status={result}>
      <button className="secondary-btn" onClick={send}>{t("Test bildirimi gönder")}</button>
    </Row>
  );
}

export function setLanguage(language: "tr" | "en") {
  updateSettings({ language });
  // The native menu bar is rebuilt in the new language
  invoke("set_menu_language", { language }).catch(() => {});
}

type Props = {
  initialSection?: string;
  version: string | null;
  onCheckUpdate: () => Promise<UpdateCheck>;
  onClose: () => void;
  github: GithubAccount | null;
  claude: ClaudeAccount | null;
  onConnectGithub: () => void;
  onConnectClaude: () => void;
  onRefreshAccounts: () => void;
};

type SectionId = "appearance" | "editor" | "terminal" | "claude" | "notifications" | "accounts" | "shortcuts" | "about";

/** Sections with the same `group` sit together in the navigation, under its name */
const SECTIONS: { id: SectionId; label: string; icon: IconName; group: string }[] = [
  { id: "appearance", label: "Görünüm", icon: "appearance", group: "Uygulama" },
  { id: "editor", label: "Editör", icon: "pencil", group: "Uygulama" },
  { id: "terminal", label: "Terminal", icon: "terminal", group: "Uygulama" },
  { id: "claude", label: "Claude", icon: "claude", group: "Uygulama" },
  { id: "notifications", label: "Bildirimler", icon: "bell", group: "Uygulama" },
  { id: "accounts", label: "Hesaplar", icon: "user", group: "Kite" },
  { id: "shortcuts", label: "Kısayollar", icon: "keyboard", group: "Kite" },
  { id: "about", label: "Hakkında", icon: "info", group: "Kite" },
];

/** Same letters for Turkish and English searches: İ, I and ı all match i */
const fold = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i");

const SHORTCUTS: [string, string][] = [
  ["Dosyaya git", "⌘P"], ["Komut paleti", "⌘⇧P"], ["Satıra git", "⌘G"], ["Yeni dosya", "⌘N"],
  ["Kaydet", "⌘S"], ["Farklı kaydet", "⌘⇧S"], ["Sekmeyi kapat", "⌘W"], ["Klasör aç", "⌘O"],
  ["Yeni pencere", "⌘⇧N"], ["Gezgin", "⌘⇧E"], ["Projede ara", "⌘⇧F"], ["Kaynak kontrolü", "⌘⇧G"],
  ["Claude oturumları", "⌘⇧C"], ["Yeni Claude oturumu", "⌘L"], ["Kenar çubuğu", "⌘B"],
  ["Terminal aç/kapat", "⌘J"], ["Yeni terminal", "⌘T"], ["Yakınlaştır / uzaklaştır", "⌘+ / ⌘-"],
  ["Gerçek boyut", "⌘0"], ["Dosyayı biçimlendir", "⌥⇧F"], ["Ayarlar", "⌘,"],
];

/** The search text; while searching, every section shows only the rows that match */
const Query = createContext("");

// These live outside Settings on purpose: defined inside, they would be new
// components on every render and React would rebuild the rows, which closes an
// open color picker and drops focus.
/** `status` takes the hint's place, so a result never pushes the rows around */
function Row({ label, hint, status, children }: { label: string; hint?: string; status?: { ok: boolean; text: string } | null; children: ReactNode }) {
  const q = useContext(Query);
  if (q && !fold(`${label} ${hint ?? ""} ${t(label)} ${t(hint ?? "")}`).includes(q)) return null;
  return (
    <div className="set-row">
      <div className="set-label">
        <span>{t(label)}</span>
        {status ? <small role="status" className={status.ok ? "ok" : "bad"}>{t(status.text)}</small> : hint && <small>{t(hint)}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch ${value ? "on" : ""}`} onClick={() => onChange(!value)} role="switch" aria-checked={value}>
      <span />
    </button>
  );
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <button onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <span>{value}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}

function Select<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="select">
      <select value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, label]) => <option key={String(v)} value={String(v)}>{t(label)}</option>)}
      </select>
      <Icon name="chevronDown" size={14} />
    </div>
  );
}

function FontSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const fonts = installedFonts();
  // Keep showing a font that has been removed since it was picked
  const list = value && !fonts.includes(value) ? [value, ...fonts] : fonts;
  return <Select value={value} options={[["", "Varsayılan"], ...list.map((f): [string, string] => [f, f])]} onChange={onChange} />;
}

function ShellSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    api.shells().then(setList).catch(() => {});
  }, []);
  const [system, ...others] = list;
  const options: [string, string][] = [["", system ? `${t("Varsayılan")} (${system})` : "Varsayılan"], ...others.map((s): [string, string] => [s, s])];
  if (value && !others.includes(value)) options.push([value, value]);
  return <Select value={value} options={options} onChange={onChange} />;
}

export function Settings(props: Props) {
  const [section, setSection] = useState<SectionId>((props.initialSection as SectionId) ?? "appearance");
  const [query, setQuery] = useState("");
  const [accent, setAccent] = useState(currentAccent());
  const s = useSettings();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  const pick = (color: string) => {
    setAccent(color);
    applyAccent(color);
  };

  const isCustom = !ACCENT_PRESETS.some((p) => p.color === accent.toLowerCase());
  const q = fold(query.trim());
  const appearance = (
    <>
      <Row label={t("Dil")} hint="Arayüz ve menü dili">
        <div className="segmented small two">
          <button className={s.language === "tr" ? "on" : ""} onClick={() => setLanguage("tr")}>{t("Türkçe")}</button>
          <button className={s.language === "en" ? "on" : ""} onClick={() => setLanguage("en")}>{t("English")}</button>
        </div>
      </Row>
      <Row label={t("Alt panel tam genişlikte")} hint="Sağ panel açıkken terminal paneli tüm genişliğe yayılsın; kapalıysa sadece sol tarafta durur">
        <Toggle value={s.panelFullWidth} onChange={(v) => updateSettings({ panelFullWidth: v })} />
      </Row>
      <Row label={t("Vurgu rengi")} hint="Düğmeler, aktif sekme, imleç ve seçimler">
        <div className="swatches">
          {ACCENT_PRESETS.map((p) => (
            <button key={p.id} className={`swatch ${accent.toLowerCase() === p.color ? "on" : ""}`} onClick={() => pick(p.color)} title={p.name}>
              <span className="swatch-dot" style={{ background: p.color }} />
              <span>{p.name}</span>
            </button>
          ))}
          <label className={`swatch swatch-custom ${isCustom ? "on" : ""}`} title={t("Özel renk")}>
            <input type="color" value={accent} onChange={(e) => pick(e.target.value)} />
            <span className={`swatch-dot ${isCustom ? "" : "swatch-any"}`} style={isCustom ? { background: accent } : undefined} />
            <span>{t("Özel")}</span>
          </label>
        </div>
      </Row>
      {!q && (
        <div className="settings-preview">
          <KiteMark size={34} />
          <button className="primary-btn">{t("Örnek düğme")}</button>
          <span className="settings-preview-tab">{t("aktif sekme")}</span>
          <kbd>{t("⌘P")}</kbd>
        </div>
      )}
    </>
  );

  const editor = (
    <>
      <Row label={t("Yazı boyutu")} hint="⌘+ / ⌘- ile de değişir">
        <Stepper value={s.editorFontSize} min={9} max={28} onChange={(v) => updateSettings({ editorFontSize: v })} />
      </Row>
      <Row label="Yazı tipi" hint="JetBrains Mono Kite ile gelir, diğerleri bu bilgisayarda kurulu olanlar">
        <FontSelect value={editorFont(s)} onChange={(v) => updateSettings({ editorFont: v, fontLigatures: s.fontLigatures && hasLigatures(v) })} />
      </Row>
      <Row label="Bitişik karakterler" hint="=> ve != gibi işaretler tek simge gibi görünür, dosya değişmez. Yazı tipin desteklemiyorsa JetBrains Mono kullanılır">
        <Toggle value={s.fontLigatures} onChange={(v) => updateSettings({ fontLigatures: v })} />
      </Row>
      <Row label="Satır numaraları" hint="Göreli: imlecin bulunduğu satıra uzaklığı gösterir">
        <Select value={s.lineNumbers} options={[["on", "Açık"], ["relative", "Göreli"], ["off", "Kapalı"]]} onChange={(v) => updateSettings({ lineNumbers: v })} />
      </Row>
      <Row label="İmleç biçimi">
        <Select value={s.cursorStyle} options={[["line", "Çizgi"], ["block", "Blok"], ["underline", "Alt çizgi"]]} onChange={(v) => updateSettings({ cursorStyle: v })} />
      </Row>
      <Row label={t("Sekme genişliği")} hint="Tab tuşunun eklediği boşluk sayısı">
        <div className="segmented small">
          {[2, 4, 8].map((n) => (
            <button key={n} className={s.tabSize === n ? "on" : ""} onClick={() => updateSettings({ tabSize: n })}>{n}</button>
          ))}
        </div>
      </Row>
      <Row label={t("Satır kaydırma")} hint="Uzun satırlar pencereye sığacak şekilde kaydırılır">
        <Toggle value={s.wordWrap} onChange={(v) => updateSettings({ wordWrap: v })} />
      </Row>
      <Row label={t("Mini harita")} hint="Editörün sağında dosyanın küçük önizlemesi">
        <Toggle value={s.minimap} onChange={(v) => updateSettings({ minimap: v })} />
      </Row>
      <Row label="Yapışkan başlıklar" hint="Aşağı kaydırınca içinde bulunduğun fonksiyonun ya da sınıfın adı üstte kalır">
        <Toggle value={s.stickyScroll} onChange={(v) => updateSettings({ stickyScroll: v })} />
      </Row>
      <Row label="Boşluk karakterlerini göster" hint="Kapalıyken sadece seçili metinde görünür">
        <Toggle value={s.renderWhitespace} onChange={(v) => updateSettings({ renderWhitespace: v })} />
      </Row>
      <Row label="Kaydederken biçimlendir" hint="Prettier ile (⌥⇧F). Projede .prettierrc varsa onu kullanır">
        <Toggle value={s.formatOnSave} onChange={(v) => updateSettings({ formatOnSave: v })} />
      </Row>
      <Row label={t("Otomatik kaydet")} hint="Yazmayı bıraktıktan 1 saniye sonra kaydeder">
        <Toggle value={s.autoSave} onChange={(v) => updateSettings({ autoSave: v })} />
      </Row>
      <Row label="Dosya taşırken sor" hint="Soldaki ağaçta sürükleyip bıraktığında">
        <Toggle value={s.confirmMove} onChange={(v) => updateSettings({ confirmMove: v })} />
      </Row>
      <Row label={t("Uzak depoyu otomatik denetle")} hint="Başkalarının commit'leri 3 dakikada bir ve pencereye dönünce getirilir (git fetch); dosyaların değişmez">
        <Toggle value={s.autoFetch} onChange={(v) => updateSettings({ autoFetch: v })} />
      </Row>
    </>
  );

  const terminal = (
    <>
      <Row label="Kabuk" hint="Yeni açılan terminallerde kullanılır">
        <ShellSelect value={s.shell} onChange={(v) => updateSettings({ shell: v })} />
      </Row>
      <Row label={t("Yazı boyutu")} hint="Alt paneldeki terminaller. Claude'un boyutu kendi bölümünde">
        <Stepper value={s.terminalFontSize} min={9} max={28} onChange={(v) => updateSettings({ terminalFontSize: v })} />
      </Row>
      <Row label="Yazı tipi" hint="Bütün terminaller ve Claude oturumları">
        <FontSelect value={s.terminalFont} onChange={(v) => updateSettings({ terminalFont: v })} />
      </Row>
      <Row label="Satır aralığı" hint="Bütün terminaller ve Claude oturumları">
        <Select value={s.terminalLineHeight} options={[[1, "Sıkı"], [1.2, "Normal"], [1.4, "Geniş"]]} onChange={(v) => updateSettings({ terminalLineHeight: v })} />
      </Row>
      <Row label="İmleç biçimi">
        <Select value={s.terminalCursor} options={[["block", "Blok"], ["bar", "Çizgi"], ["underline", "Alt çizgi"]]} onChange={(v) => updateSettings({ terminalCursor: v })} />
      </Row>
      <Row label="İmleç yanıp sönsün">
        <Toggle value={s.terminalCursorBlink} onChange={(v) => updateSettings({ terminalCursorBlink: v })} />
      </Row>
      <Row label="Geriye kaydırma" hint="Terminalin hatırladığı satır sayısı. Fazlası bellek kullanır">
        <Select value={s.terminalScrollback} options={[[1000, "1.000"], [10000, "10.000"], [50000, "50.000"]]} onChange={(v) => updateSettings({ terminalScrollback: v })} />
      </Row>
      <Row label="Seçince kopyala" hint="Fareyle seçtiğin metin panoya kopyalanır">
        <Toggle value={s.copyOnSelect} onChange={(v) => updateSettings({ copyOnSelect: v })} />
      </Row>
      {isMac && (
        <Row label="Option tuşu Meta olsun" hint="Kapalıyken Option ile @, #, { gibi karakterler yazılır. Açıkken Emacs tarzı kısayollar (⌥F, ⌥B) çalışır">
          <Toggle value={s.optionIsMeta} onChange={(v) => updateSettings({ optionIsMeta: v })} />
        </Row>
      )}
    </>
  );

  const claude = (
    <>
      <Row label="Nerede açılsın" hint="Yeni Claude oturumları. Sonradan sekmeyi sürükleyerek taşıyabilirsin">
        <Select value={s.claudePlace} options={[["right", "Sağ sütun"], ["main", "Orta alan"]]} onChange={(v) => updateSettings({ claudePlace: v })} />
      </Row>
      <Row label={t("Yazı boyutu")} hint="Sadece Claude oturumları">
        <Stepper value={s.claudeFontSize} min={9} max={28} onChange={(v) => updateSettings({ claudeFontSize: v })} />
      </Row>
      <Row label="Model" hint="Yeni açılan oturumlar bu modelle başlar">
        <Select value={s.claudeModel} options={[["", "Claude'un ayarı"], ["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"]]} onChange={(v) => updateSettings({ claudeModel: v })} />
      </Row>
      <Row label="Başlangıç modu" hint="Planla: önce plan yapar, onaylamadan dosyaya dokunmaz. Düzenlemeleri kabul et: dosya değişikliklerini sormadan yapar">
        <Select value={s.claudeMode} options={[["", "Claude'un ayarı"], ["plan", "Planla"], ["acceptEdits", "Düzenlemeleri kabul et"]]} onChange={(v) => updateSettings({ claudeMode: v })} />
      </Row>
      <Row label="Claude limitleri" hint="5 saatlik ve haftalık kullanımını sağ altta göster. Claude Code'a küçük bir status line ekler (~/.claude/settings.json yedeklenir)">
        <ClaudeUsageToggle />
      </Row>
    </>
  );

  const notifications = (
    <>
      <Row label={t("Terminal bildirimleri")} hint="Claude işini bitirince, onay isteyince ya da bir komut zil (bell) çalınca haber verir. Yeni Claude oturumlarında geçerli olur">
        <Toggle value={s.notifyTerminal} onChange={(v) => updateSettings({ notifyTerminal: v })} />
      </Row>
      <Row label={t("Sadece Kite arka plandayken")} hint="Kite öndeyken bildirim gösterme">
        <Toggle value={s.notifyOnlyUnfocused} onChange={(v) => updateSettings({ notifyOnlyUnfocused: v })} />
      </Row>
      <TestNotificationRow />
    </>
  );

  const gh = props.github;
  const cl = props.claude;
  const accountsSection = (
    <>
      <Row label={t("GitHub")} hint="GitHub CLI (gh) ile; push, pull ve depo yayınlama bunu kullanır">
        {!gh ? (
          <span className="muted">{t("Kontrol ediliyor…")}</span>
        ) : !gh.installed ? (
          <span className="muted">{t("gh kurulu değil:")} <code>{t("brew install gh")}</code></span>
        ) : gh.login ? (
          <div className="account">
            {gh.avatarUrl && <img src={gh.avatarUrl} alt="" />}
            <div>
              <b>{gh.name ?? gh.login}</b>
              <small>@{gh.login} · bağlı</small>
            </div>
          </div>
        ) : (
          <button className="primary-btn" onClick={props.onConnectGithub}>{t("GitHub'ı bağla")}</button>
        )}
      </Row>
      <Row label={t("Claude")} hint="Claude Code hesabın; oturumlar ve Claude sekmeleri bunu kullanır">
        {!cl ? (
          <span className="muted">{t("Kontrol ediliyor…")}</span>
        ) : !cl.installed ? (
          <span className="muted">{t("Claude Code kurulu değil")}</span>
        ) : cl.email ? (
          <div className="account">
            <span className="account-mark"><Icon name="claude" size={18} className="icon-claude" /></span>
            <div>
              <b>{cl.name ?? cl.email}</b>
              <small>{cl.email}{cl.plan ? ` · ${planName(cl.plan)}` : ""} · v{cl.version}</small>
            </div>
          </div>
        ) : (
          <button className="primary-btn" onClick={props.onConnectClaude}>{t("Claude'a giriş yap")}</button>
        )}
      </Row>
      <Row label="OpenRouter" hint="Ücretsiz modellerle kod okuyabilen sohbet (⌘⇧L). Anahtar macOS Anahtar Zinciri'nde durur">
        <OpenRouterKey />
      </Row>
      {!q && (
        <div className="set-note">
          {t("Kite hiçbir şifre ya da token saklamaz. Girişler resmi araçların (gh, claude) kendi ekranlarında yapılır.")}
          <button className="link-btn" onClick={props.onRefreshAccounts}>{t("Yenile")}</button>
        </div>
      )}
    </>
  );

  const shortcuts = (
    <div className="set-shortcuts">
      {SHORTCUTS.filter(([l, k]) => !q || fold(`${l} ${t(l)} ${k}`).includes(q)).map(([label, keys]) => (
        <div key={label} className="set-shortcut">
          <span>{t(label)}</span>
          <kbd>{shortcutText(keys)}</kbd>
        </div>
      ))}
    </div>
  );

  const about = (
    <>
      <div className="set-about">
        <KiteMark size={72} />
        <b>Kite</b>
        <small>{t("Hafif kod editörü ve terminal")}</small>
        {props.version && <span className="set-version">{t("Sürüm")} {props.version}</span>}
      </div>
      <UpdateRow check={props.onCheckUpdate} />
      <Row label="Sürüm notları" hint="Her sürümde nelerin değiştiği">
        <button className="secondary-btn" onClick={() => openUrl("https://github.com/nekwake/kite/releases")}>{t("GitHub'da aç")}</button>
      </Row>
      <ResetRow />
    </>
  );

  const content: Record<SectionId, ReactNode> = {
    appearance, editor, terminal, claude, notifications, accounts: accountsSection, shortcuts, about,
  };

  return (
    <Query.Provider value={q}>
    <div className="overlay settings-overlay" onMouseDown={props.onClose}>
      <div className="settings-modal" ref={boxRef} onMouseDown={(e) => e.stopPropagation()}>
        <button className="icon-btn settings-close" onClick={props.onClose} title={t("Kapat (Esc)")}><Icon name="close" size={18} /></button>
        <div className="settings-body">
          <nav className="settings-nav">
            <label className="settings-search">
              <Icon name="search" size={15} />
              <input autoFocus placeholder={t("Ayarlarda ara")} value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
            </label>
            {SECTIONS.map((sec, i) => (
              <Fragment key={sec.id}>
              {sec.group !== SECTIONS[i - 1]?.group && <h4>{t(sec.group)}</h4>}
              <button
                className={!q && section === sec.id ? "on" : ""}
                onClick={() => {
                  setQuery("");
                  setSection(sec.id);
                }}
              >
                <Icon name={sec.icon} size={17} />
                {t(sec.label)}
              </button>
              </Fragment>
            ))}
          </nav>
          <div className="settings-content">
            {q && <p className="settings-none">{t("Eşleşen ayar yok")}</p>}
            {q ? (
              SECTIONS.filter((sec) => sec.id !== "about").map((sec) => (
                <div key={sec.id} className="settings-group">
                  <h3>{t(sec.label)}</h3>
                  {content[sec.id]}
                </div>
              ))
            ) : (
              <div className="settings-group">
                <h2>{t(SECTIONS.find((x) => x.id === section)!.label)}</h2>
                {content[section]}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </Query.Provider>
  );
}

function UpdateRow({ check }: { check: () => Promise<UpdateCheck> }) {
  const [state, setState] = useState<UpdateCheck | "checking" | null>(null);
  const text = {
    checking: "Denetleniyor…",
    available: "Yeni sürüm var: sağ üstteki Güncelle düğmesini kullan",
    latest: "En güncel sürümü kullanıyorsun",
    error: "Denetlenemedi, internet bağlantını kontrol et",
  };
  return (
    <Row label="Güncellemeler" hint="Kite açılırken de kendisi bakar" status={state && { ok: state !== "error", text: text[state] }}>
      <button
        className="secondary-btn"
        disabled={state === "checking"}
        onClick={() => {
          setState("checking");
          check().then(setState);
        }}
      >
        {t("Güncellemeleri denetle")}
      </button>
    </Row>
  );
}

/** Asks once more on the same button before resetting */
function ResetRow() {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <Row label="Ayarları sıfırla" hint="Bütün ayarlar ilk haline döner; dil, renk ve hesaplar kalır">
      <button
        className={`secondary-btn ${sure ? "danger" : ""}`}
        onClick={() => {
          if (sure) updateSettings({ ...DEFAULT_SETTINGS, language: getSettings().language });
          setSure(!sure);
        }}
      >
        {t(sure ? "Emin misin?" : "Sıfırla")}
      </button>
    </Row>
  );
}

function ClaudeUsageToggle() {
  const [state, setState] = useState<{ enabled: boolean; other: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => usageApi.get().then((u) => setState({ enabled: u.enabled, other: u.otherStatusLine })).catch((e) => setError(String(e)));
  useEffect(() => {
    load();
  }, []);
  if (error) return <span className="git-error">{error}</span>;
  if (!state) return <span className="muted">{t("Kontrol ediliyor…")}</span>;
  if (state.other) return <span className="muted">{t("Claude Code'da başka bir status line var")}</span>;
  return (
    <button
      className={`switch ${state.enabled ? "on" : ""}`}
      role="switch"
      aria-checked={state.enabled}
      onClick={() =>
        (state.enabled ? usageApi.disable() : usageApi.enable())
          .then(() => {
            load();
            window.dispatchEvent(new Event("kite-usage-changed"));
          })
          .catch((e) => setError(String(e)))
      }
    >
      <span />
    </button>
  );
}

function OpenRouterKey() {
  const [has, setHas] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    getKey().then((k) => setHas(!!k)).catch(() => setHas(false));
  }, []);
  if (has === null) return <span className="muted">{t("Kontrol ediliyor…")}</span>;
  if (has) {
    return (
      <div className="account">
        <span className="account-mark">✓</span>
        <div>
          <b>{t("Anahtar kayıtlı")}</b>
          <button className="link-btn" style={{ padding: 0 }} onClick={() => setKey("").then(() => setHas(false))}>{t("Kaldır")}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="key-input">
      <input className="search-input" type="password" placeholder="sk-or-v1-…" value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="primary-btn" disabled={!value.trim()} onClick={() => setKey(value.trim()).then(() => setHas(true))}>{t("Kaydet")}</button>
    </div>
  );
}

function planName(p: string) {
  return ({ claude_max: "Max", claude_pro: "Pro", claude_team: "Team", claude_enterprise: "Enterprise" } as Record<string, string>)[p] ?? p;
}
