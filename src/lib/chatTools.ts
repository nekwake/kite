// What an OpenRouter model may look at in the open project. Everything it gets leaves
// this computer, so nothing is read before the user agrees (see ChatView's `allow`).
import { api, git } from "./api";
import { t } from "./i18n";
import { ToolCall } from "./openrouter";

export const MAX_FILE_CHARS = 40_000;

const PRIVATE_DIR = /(^|\/)\.(git|ssh|aws|gnupg|kube|docker|azure)(\/|$)/i;
const PRIVATE_FILE = new RegExp(
  "^(" +
    [
      String.raw`\.env.*|.*\.env|env\.(?!d\.ts$|[jt]sx?$).*`,
      String.raw`\.npmrc|\.yarnrc.*|\.netrc|\.pypirc|\.pgpass|\.my\.cnf|\.htpasswd|\.git-credentials`,
      String.raw`id_(rsa|dsa|ecdsa|ed25519).*`,
      String.raw`appsettings.*\.json|local\.settings\.json|web\.config|service[-_]?account.*\.json`,
      String.raw`secrets?\.(py|[jt]s|rb|php)`,
      String.raw`.*\.(pem|key|p8|p12|pfx|jks|keystore|tfstate|tfvars)(\.(bak|backup|old|orig|json|\d+))?`,
    ].join("|") +
    ")$",
  "i",
);
const CODE = /\.([cm]?[jt]sx?|vue|svelte|py|rs|go|cs|java|kt|swift|rb|php|c|h|cpp|css|scss|html|md)$/i;

/** Files that usually hold passwords and keys: a model never gets them, not even with permission */
export function isPrivate(path: string): boolean {
  const p = path.replace(/\\/g, "/");
  const name = p.slice(p.lastIndexOf("/") + 1);
  // useSecret.ts is code, secrets/prod.yaml and client_secret_12.json are not
  return PRIVATE_DIR.test(p) || PRIVATE_FILE.test(name) || (/secret|credential/i.test(p) && !CODE.test(name));
}

const argsOf = (call: ToolCall): Record<string, unknown> => {
  try {
    return JSON.parse(call.arguments || "{}") ?? {};
  } catch {
    return {};
  }
};

/** What the model is asking for, in words for the permission card */
export function describeCall(call: ToolCall): string {
  const a = argsOf(call);
  switch (call.name) {
    case "read_file":
      return `${t("Dosyayı okumak")}: ${a.path ?? ""}`;
    case "list_files":
      return a.filter ? `${t("Dosya adlarını görmek")}: ${a.filter}` : t("Dosya adlarını görmek");
    case "search":
      return `${t("Projede aramak")}: ${a.query ?? ""}`;
    case "git_diff":
      return t("Commit edilmemiş değişiklikleri görmek");
  }
  return call.name;
}

/** So the model doesn't conclude that these files don't exist */
const leftOut = (n: number) => (n > 0 ? `\n(${n} files left out: they may hold passwords or keys)` : "");

export async function runTool(call: ToolCall, root: string): Promise<{ output: string; summary: string }> {
  const args = argsOf(call);
  const refused = (path: string) => ({
    output: "Error: this file may hold passwords or keys, so Kite never shares it.",
    summary: `${path} ${t("gizli bilgi içerebilir, gönderilmedi")}`,
  });
  try {
    switch (call.name) {
      case "read_file": {
        const path = String(args.path ?? "");
        if (isPrivate(path)) return refused(path);
        const file = await api.readProjectFile(root, path);
        // A link can have a harmless name and point at a private file
        if (isPrivate(file.relative)) return refused(path);
        return { output: file.contents.slice(0, MAX_FILE_CHARS), summary: `${file.relative} ${t("okundu")}` };
      }
      case "list_files": {
        const f = String(args.filter ?? "").toLowerCase();
        const all = (await api.listFiles(root)).filter((x) => x.toLowerCase().includes(f));
        const hits = all.filter((x) => !isPrivate(x));
        return { output: (hits.slice(0, 500).join("\n") || "(no files)") + leftOut(all.length - hits.length), summary: `${hits.length} ${t("dosya listelendi")}` };
      }
      case "search": {
        const r = await api.search(root, String(args.query ?? ""), { caseSensitive: false, regex: false, wholeWord: false });
        const files = r.files.filter((f) => !isPrivate(f.relative));
        const lines = files.flatMap((f) => f.matches.map((m) => `${f.relative}:${m.line}: ${m.text.trim()}`));
        return { output: (lines.slice(0, 200).join("\n") || "(no matches)") + leftOut(r.files.length - files.length), summary: `"${args.query}" ${t("arandı")}, ${lines.length} ${t("sonuç")}` };
      }
      case "git_diff": {
        const s = await git.status(root);
        // The repo can be larger than the open folder
        const inside = s.changes
          .filter((c) => c.path.startsWith(root + "/"))
          .map((c) => ({ ...c, name: c.path.slice(root.length + 1) }));
        const changes = inside.filter((c) => !isPrivate(c.name));
        const parts = [`branch: ${s.branch}`, ...changes.map((c) => `${c.status} ${c.name}${c.staged ? " (staged)" : ""}`)];
        for (const c of changes.slice(0, 15)) {
          // Links, also in a folder's place, may lead to other files: only contents of
          // real files inside the project go along, for the rest the line above is all
          const file = await api.readProjectFile(root, c.name).catch(() => null);
          if (file?.relative !== c.name) continue;
          const v = await git.fileVersions(root, c.path, c.staged).catch(() => null);
          if (v) parts.push(`\n--- ${c.name} (before)\n${v.original.slice(0, 4000)}\n+++ ${c.name} (after)\n${v.modified.slice(0, 4000)}`);
        }
        return { output: parts.join("\n") + leftOut(inside.length - changes.length), summary: `${t("git değişiklikleri okundu")} (${changes.length})` };
      }
    }
    return { output: `Unknown tool ${call.name}`, summary: call.name };
  } catch (e) {
    return { output: `Error: ${e}`, summary: `${call.name}: ${t("hata")}` };
  }
}
