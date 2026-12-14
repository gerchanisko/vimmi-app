// End-to-end test of the desktop app (Rust/Tauri) through WebDriver (tauri-driver + WebKitWebDriver on
// Linux, msedgedriver on Windows):
// a temporary vault and settings, a mock AI server, a fake GitHub; clicks through the main features.
// Usage: npx tauri build --debug --no-bundle && node scripts/build-electron.mjs && node test/tauri-smoke.mjs [binary]
import { execFileSync, spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apiUrl, chatRequests, server } from "./mock-ai.mjs";
import { FakeGitHub, serveFakeGitHub } from "../dist-electron/fake-github-for-test.mjs";
import { sampleNotes } from "../dist-electron/sample-for-test.cjs";

const win = process.platform === "win32";
const binary = path.resolve(process.argv[2] ?? `src-tauri/target/debug/vimmi${win ? ".exe" : ""}`);
const shots = path.resolve("test/screenshots-tauri");
fs.mkdirSync(shots, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vimmi-tauri-"));
const userData = path.join(tmp, "user-data");
// The Electron app's settings folder (Vimmi 0.7): the first start after the update takes them over.
const electronData = path.join(tmp, "electron-user-data");
fs.mkdirSync(electronData, { recursive: true });
const vaultDir = path.join(tmp, "Trezor");
fs.mkdirSync(userData, { recursive: true });
for (const [rel, content] of Object.entries(sampleNotes(new Date().toISOString().slice(0, 10)))) {
  fs.mkdirSync(path.dirname(path.join(vaultDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(vaultDir, rel), content);
}
const read = (rel) => fs.readFileSync(path.join(vaultDir, rel), "utf8");

const gh = new FakeGitHub();
const ghApi = await serveFakeGitHub(gh);
fs.writeFileSync(
  path.join(electronData, "settings.json"),
  JSON.stringify({
    vaultPath: vaultDir,
    recentVaults: [vaultDir],
    theme: "light",
    approvalMode: "auto",
    provider: "custom",
    baseUrls: { custom: `${apiUrl}/v1` },
    models: { custom: "mock-model" },
    sync: { enabled: true, owner: "me", repo: "notes" },
  }),
);
// Keys as Electron saved them: "plain:" (no keyring) and v10 (Chromium's fixed Linux password).
{
  const { createCipheriv, pbkdf2Sync } = await import("node:crypto");
  const key = pbkdf2Sync("peanuts", "saltysalt", 1, 16, "sha1");
  const c = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  const v10 = Buffer.concat([Buffer.from("v10"), c.update("sk-or-v1-from-electron"), c.final()]);
  fs.writeFileSync(
    path.join(electronData, "api-keys.json"),
    JSON.stringify({ gemini: Buffer.from("plain:AIza-from-electron").toString("base64"), openrouter: v10.toString("base64") }),
  );
}

// ---------- signed updates (Vimmi 0.8+): a test key, a signed "new version", a feed ----------
// The "AppImage" is a small real program (the updater only installs executables); the installed
// one is another program, so a replaced file is easy to tell.
const upd = path.join(tmp, "update");
fs.mkdirSync(upd);
// Windows runs npx.cmd through the shell, which needs quoted arguments.
const q = (a) => (win ? JSON.stringify(a) : a);
const npx = (args) => execFileSync(win ? "npx.cmd" : "npx", args.map(q), { stdio: "ignore", shell: win });
npx(["tauri", "signer", "generate", "--ci", "-p", "", "-w", path.join(upd, "test.key")]);
const payload = path.join(upd, "Vimmi.AppImage");
fs.copyFileSync(win ? process.execPath : "/usr/bin/true", payload);
npx(["tauri", "signer", "sign", "-f", path.join(upd, "test.key"), "-p", "", payload]);
const installedExe = path.join(upd, "installed", "Vimmi.AppImage");
fs.mkdirSync(path.dirname(installedExe));
fs.copyFileSync(win ? "C:\\Windows\\System32\\where.exe" : "/usr/bin/false", installedExe);
let serveTampered = true;
const feed = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${feed.address().port}`;
  if (req.url === "/latest.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: "9.9.9", notes: "", pub_date: new Date().toISOString(), platforms: { [win ? "windows-x86_64" : "linux-x86_64"]: { signature: fs.readFileSync(`${payload}.sig`, "utf8"), url: `${base}/Vimmi.AppImage` } } }));
    return;
  }
  // A changed file under the same signature must be refused.
  const body = fs.readFileSync(payload);
  res.writeHead(200, { "content-type": "application/octet-stream" });
  res.end(serveTampered ? Buffer.concat([body, Buffer.from("x")]) : body);
});
await new Promise((r) => feed.listen(0, "127.0.0.1", r));

// ---------- tiny WebDriver client ----------
const port = 4444 + Math.floor(Math.random() * 500);
// On Windows the WebView2 driver (msedgedriver.exe) comes from MSEDGEDRIVER or the current folder.
const driverArgs = ["--port", String(port)];
if (win) driverArgs.push("--native-driver", process.env.MSEDGEDRIVER || path.resolve("msedgedriver.exe"));
// The fake `claude`: shows its arguments, echoes one typed line and quits.
const fakeClaude = path.join(tmp, "fake-claude");
if (!win) {
  fs.writeFileSync(fakeClaude, '#!/bin/sh\necho "FAKE CLAUDE in $(pwd)"\necho "args: $*"\nprintf "> "\nread line\necho "got: $line"\n');
  fs.chmodSync(fakeClaude, 0o755);
}
const driver = spawn(path.join(os.homedir(), ".cargo", "bin", `tauri-driver${win ? ".exe" : ""}`), driverArgs, {
  env: {
    ...process.env,
    VIMMI_USER_DATA: userData,
    VIMMI_ELECTRON_DIR: electronData,
    VIMMI_NO_KEYRING: "1",
    VIMMI_GITHUB_TOKEN: "t",
    VIMMI_GITHUB_API: ghApi.url,
    // Updates: pretend to be an install.sh install, with a fake release feed and installer.
    // A stand-in for Claude Code in the Claude Code panel (no account needed).
    ...(win ? {} : { VIMMI_CLAUDE_BIN: fakeClaude }),
    VIMMI_UPDATE_METHOD: "script",
    VIMMI_UPDATE_FEED: `${apiUrl}/release/latest`,
    // The update script must not inherit the AppImage's own environment (its bundled libraries broke
    // the system's curl in 0.8.x), so the app runs here as if inside an AppImage and the script checks.
    ...(win ? {} : { APPDIR: "/tmp/vimmi-appimage-test", LD_LIBRARY_PATH: "/tmp/vimmi-appimage-test/usr/lib" }),
    VIMMI_UPDATE_COMMAND: 'echo instaluji; if [ -n "$LD_LIBRARY_PATH$APPDIR" ]; then echo "AppImage environment leaked into the update" >&2; exit 1; fi; sleep 1',
    VIMMI_UPDATE_ENDPOINT: `http://127.0.0.1:${feed.address().port}/latest.json`,
    VIMMI_UPDATE_PUBKEY: fs.readFileSync(path.join(upd, "test.key.pub"), "utf8").trim(),
    VIMMI_UPDATE_EXE: installedExe,
  },
  stdio: ["ignore", "ignore", "pipe"],
});
let driverLog = "";
driver.stderr.on("data", (d) => (driverLog += d));
const base = `http://127.0.0.1:${port}`;
async function wd(method, url, body) {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (json.value && json.value.error) throw new Error(`${json.value.error}: ${json.value.message}`);
  return json.value;
}
for (let i = 0; i < 100; i++) {
  try {
    await fetch(`${base}/status`);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 100));
  }
}
const session = await wd("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: binary } } } });
const sid = session.sessionId;
const S = (u) => `/session/${sid}${u}`;
const js = (script, ...args) => wd("POST", S("/execute/sync"), { script, args });
const jsAsync = (script, ...args) => wd("POST", S("/execute/async"), { script, args });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await fn().catch(() => false)) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}
const waitFor = (sel, ms) => until(sel, () => js("return !!document.querySelector(arguments[0])", sel), ms);
const elementKey = "element-6066-11e4-a52e-4f735466cecf";
/** Clicks the first element matching the selector (and containing the text, if given) like a user. */
async function click(sel, text) {
  let el;
  await until(`${sel} ${text ?? ""}`, async () => {
    el = await js(
      "const t = arguments[1]; return [...document.querySelectorAll(arguments[0])].find((e) => e.offsetParent !== null && (!t || e.textContent.includes(t))) || null",
      sel,
      text ?? null,
    );
    return Boolean(el);
  });
  await js("arguments[0].scrollIntoView({block: 'center'})", el);
  await wd("POST", S(`/element/${el[elementKey]}/click`), {});
}
const KEYS = { Control: "", Enter: "", End: "", Home: "", Escape: "", Shift: "" };
/** Presses a combination like "Control+k" or types text. */
async function press(combo) {
  const parts = combo.split("+").map((k) => KEYS[k] ?? k);
  const down = parts.map((value) => ({ type: "keyDown", value }));
  const up = [...parts].reverse().map((value) => ({ type: "keyUp", value }));
  await wd("POST", S("/actions"), { actions: [{ type: "key", id: "kb", actions: [...down, ...up] }] });
  await wd("DELETE", S("/actions"));
}
async function type(text) {
  const actions = [];
  for (const ch of text) {
    const value = ch === "\n" ? KEYS.Enter : ch;
    actions.push({ type: "keyDown", value }, { type: "keyUp", value });
  }
  await wd("POST", S("/actions"), { actions: [{ type: "key", id: "kb", actions }] });
}
async function shot(name) {
  const b64 = await wd("GET", S("/screenshot"));
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(b64, "base64"));
}
const api = (body, ...args) => jsAsync(`const done = arguments[arguments.length - 1]; (async () => { ${body} })().then(done, (e) => done({ __error: String(e && e.message || e) }))`, ...args);
async function apiOk(body, ...args) {
  const r = await api(body, ...args);
  if (r && r.__error) throw new Error(r.__error);
  return r;
}

const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  await fn();
  console.log("ok");
};
let failed = false;

try {
  await step("the window opens the vault from the settings, as a desktop app", async () => {
    await waitFor(".workspace", 30000);
    await waitFor(".cm-content");
    const info = await js("return { kind: window.vimmi.app.kind, platform: window.vimmi.app.platform, title: document.title }");
    if (info.kind !== "desktop" || info.platform !== (win ? "win32" : "linux")) throw new Error(JSON.stringify(info));
    const version = await apiOk("return window.vimmi.app.version()");
    if (version !== JSON.parse(fs.readFileSync("package.json", "utf8")).version) throw new Error(`version ${version}`);
    await sleep(400);
    await shot("01-welcome");
  });

  await step("first start after the Electron app: settings and keys are taken over", async () => {
    const saved = JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
    if (saved.vaultPath !== vaultDir || saved.provider !== "custom") throw new Error("settings not imported");
    const keys = JSON.parse(fs.readFileSync(path.join(userData, "secrets.json"), "utf8"));
    if (keys.gemini !== "AIza-from-electron") throw new Error("plain key not imported");
    if (keys.openrouter !== "sk-or-v1-from-electron") throw new Error("encrypted key not imported");
    const s = await apiOk("return window.vimmi.settings.get()");
    if (!s.keys.gemini || !s.keys.openrouter) throw new Error("imported keys not reported");
  });

  await step("editing autosaves to disk (through Rust)", async () => {
    await click(".tab-pane:not([hidden]) .cm-content");
    await press("Control+End");
    await type("\nNapsáno v Rust betě [[Nápady]] #test");
    await until("saved", async () => read("Vítej ve Vimmi.md").includes("Napsáno v Rust betě"));
  });

  await step("wikilink autocomplete", async () => {
    await type("\n[[Ces");
    await waitFor(".cm-tooltip-autocomplete");
    await press("Enter");
    await until("completion saved", async () => read("Vítej ve Vimmi.md").includes("[[Cesty]]"));
  });

  await step("spotlight search (Ctrl+K)", async () => {
    await press("Control+k");
    await waitFor(".palette");
    await type("krkonose");
    await sleep(400);
    await shot("02-spotlight");
    await press("Enter");
    await until("note opened", async () => /Cesty|Nápady/.test(await js("return document.querySelector('.tab.active .tab-label')?.textContent || ''")));
  });

  await step("reading mode renders links", async () => {
    await press("Control+e");
    await waitFor(".tab-pane:not([hidden]) article.markdown a.wikilink");
    await press("Control+e");
  });

  await step("Today view + toggling a task writes the file", async () => {
    await click(".side-nav *", "Dnes");
    await waitFor(".tab-pane:not([hidden]) .today-view");
    await shot("03-today");
    await click(".side-nav *", "Úkoly");
    await waitFor(".tab-pane:not([hidden]) .task-row");
    const box = await js(
      "const row = [...document.querySelectorAll('.tab-pane:not([hidden]) .task-row')].find((r) => r.textContent.includes('Napsat sekci')); return row && row.querySelector('input[type=checkbox]')",
    );
    await wd("POST", S(`/element/${box[elementKey]}/click`), {});
    await until("task toggled", async () => /- \[x\] Napsat sekci Časté otázky/.test(read("Projekty/Web Vimmi.md")));
  });

  await step("projects and graph views", async () => {
    await click(".side-nav *", "Projekty");
    await waitFor(".tab-pane:not([hidden]) .project-card");
    await click(".side-nav *", "Graf");
    await waitFor(".tab-pane:not([hidden]) .graph-canvas canvas");
    await sleep(1200);
    await shot("04-graph");
  });

  await step("images: binary save through Rust and display through vimmi-file://", async () => {
    const saved = await apiOk(`
      const c = document.createElement("canvas"); c.width = 640; c.height = 400;
      const g = c.getContext("2d"); g.fillStyle = "#0d7480"; g.fillRect(0, 0, 640, 400);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      return window.vimmi.vault.attachment("Fotka z testu.png", new Uint8Array(await blob.arrayBuffer()));
    `);
    const bytes = fs.readFileSync(path.join(vaultDir, saved));
    if (bytes.subarray(1, 4).toString() !== "PNG") throw new Error(`not a PNG at ${saved}`);
    const size = await apiOk(
      `const img = new Image(); img.src = window.vimmi.vault.fileUrl(arguments[0]); await img.decode(); return [img.naturalWidth, img.naturalHeight];`,
      saved,
    );
    if (size[0] !== 640 || size[1] !== 400) throw new Error(`image shows as ${size}`);
    const blocked = await api(`const img = new Image(); img.src = window.vimmi.vault.fileUrl("../../etc/passwd"); await img.decode(); return "loaded";`);
    if (blocked === "loaded") throw new Error("a file outside the vault was served");
  });

  await step("a file changed outside the app shows up (Rust file watcher)", async () => {
    fs.writeFileSync(path.join(vaultDir, "Z venku.md"), "# Z venku\n\nNapsáno jiným editorem.\n");
    await until("outside note listed", async () => apiOk("return (await window.vimmi.vault.snapshot()).notes.some((n) => n.path === 'Z venku.md')"));
  });

  await step("rename and trash keep the vault consistent", async () => {
    await apiOk(`await window.vimmi.vault.rename("Z venku.md", "Archiv/Z venku.md")`);
    if (!fs.existsSync(path.join(vaultDir, "Archiv", "Z venku.md"))) throw new Error("not renamed");
    await apiOk(`await window.vimmi.vault.trash("Archiv/Z venku.md")`);
    if (fs.existsSync(path.join(vaultDir, "Archiv", "Z venku.md"))) throw new Error("not trashed");
    if (!fs.readdirSync(path.join(vaultDir, ".trash")).some((f) => f.endsWith("Z venku.md"))) throw new Error("not in .trash");
    const escaped = await api(`await window.vimmi.vault.write("../mimo.md", "x"); return "written"`);
    if (escaped === "written" || fs.existsSync(path.join(tmp, "mimo.md"))) throw new Error("wrote outside the vault");
  });

  await step("Google Calendar subscription downloads through Rust (no CORS)", async () => {
    await press("Control+,");
    await click(".settings-nav *", "Kalendář");
    await click("input[aria-label='Název kalendáře']");
    await type("Google");
    await click("input[aria-label='Adresa kalendáře']");
    await type(`${apiUrl}/private-secret/basic.ics`);
    await click("button", "Přidat kalendář");
    await until("calendar downloaded", () => js("return [...document.querySelectorAll('.cal-sub')].some((e) => e.textContent.includes('1 událostí'))"), 15000);
    await shot("05-calendar-settings");
    const file = path.join("Kalendář", "Odebírané", "Google.ics");
    if (!read(file).includes("Porada z Googlu")) throw new Error("calendar not saved into the vault");
    if (read(file).includes("private-secret")) throw new Error("secret address leaked into the vault");
    await press("Escape");
  });

  await step("AI chat streams through Rust and its tool writes the note", async () => {
    await press("Control+j");
    await waitFor(".chat-input textarea");
    await click(".ai-chat button[title='Nový chat']");
    await click(".chat-input textarea");
    await type("Přidej úkol koupit mapu\n");
    await until("AI answer", () => js("return document.body.innerText.includes('Hotovo (compat)')"), 20000);
    await shot("06-ai-chat");
    if (!/- \[ \] Koupit mapu Krkonoš !2/.test(read("Cesty.md"))) throw new Error("AI tool not applied");
    if (!chatRequests.some((r) => r.messages.some((m) => m.role === "tool"))) throw new Error("tool result not sent back");
  });

  await step("history: the AI edit can be restored", async () => {
    const versions = await apiOk(`return window.vimmi.vault.versions("Cesty.md")`);
    const before = versions.find((v) => v.source === "ai");
    if (!before) throw new Error(`no version before the AI edit: ${JSON.stringify(versions.map((v) => v.source))}`);
    const text = await apiOk(`return window.vimmi.vault.version("Cesty.md", arguments[0])`, before.id);
    await apiOk(`await window.vimmi.vault.restore("Cesty.md", arguments[0])`, text);
    if (read("Cesty.md").includes("Koupit mapu Krkonoš")) throw new Error("not restored");
  });

  await step("flashcards: AI writes a deck from a note, the app scores the round, the AI reviews it", async () => {
    await click(".tabbar .tab", "Cesty");
    await click(".tab-pane:not([hidden]) .ai-btn");
    await click(".menu button", "Vytvořit kartičky");
    await waitFor(".cards-new");
    await click(".cards-new button[type=submit]");
    await waitFor(".cards-play .cards-q", 20000);
    const deckFile = fs.readdirSync(path.join(vaultDir, "Kartičky")).find((f) => f.endsWith(".md"));
    const deckText = read(path.join("Kartičky", deckFile));
    if (!deckText.includes("type: kartičky") || !/- \(x\) Praha/.test(deckText)) throw new Error(`deck file: ${deckText.slice(0, 300)}`);
    // The right answers come from the file; answer the first card wrong and the rest right.
    const right = {};
    for (const block of deckText.split("\n## ").slice(1)) {
      const [q, ...rest] = block.split("\n");
      const r = rest.find((l) => l.startsWith("- (x) "));
      if (r) right[q.trim()] = r.slice(6).trim();
    }
    for (let n = 0; n < 3; n++) {
      const q = await js("return document.querySelector('.cards-q').textContent");
      const want = right[q];
      if (!want) throw new Error(`unknown card: ${q}`);
      await js(
        "const b = [...document.querySelectorAll('.cards-answer')]; const pick = arguments[1] ? b.find((x) => !x.textContent.endsWith(arguments[0])) : b.find((x) => x.textContent.endsWith(arguments[0])); pick.click();",
        want,
        n === 0,
      );
      await until("feedback", () => js("return !!document.querySelector('.cards-feedback')"));
      await click(".cards-actions .btn");
    }
    await until("score", () => js("return document.querySelector('.cards-score')?.textContent.replace(/\\s+/g, ' ').trim() === '2 z 3'"), 10000);
    await until("AI review", () => js("return document.querySelector('.cards-review')?.textContent.includes('compat review')"), 15000);
    await shot("06c-flashcards");
    if (!(await js("return [...document.querySelectorAll('.cards-actions .btn')].some((b) => b.textContent.includes('Procvičit chyby (1)'))"))) throw new Error("no retry of mistakes");
    await until("round saved", async () => /## Výsledky kol\n- .* · 2 z 3/.test(read(path.join("Kartičky", deckFile))), 10000);
    // Answers are not tasks.
    const tasks = await apiOk("const s = await window.vimmi.vault.snapshot(); return s.notes.flatMap((n) => n.tasks.map((t) => t.text))");
    if (tasks.some((t) => /Praha|Brno/.test(t))) throw new Error("flashcard answers showed up as tasks");
    await press("Escape");
  });

  await step("canvas: a template, drawing, styles, undo and AI drawing; saved as a note", async () => {
    await click(".side-nav *", "Plátna");
    await waitFor(".tpl-card");
    const count = await js("return document.querySelectorAll('.tpl-card').length");
    if (count < 40) throw new Error(`only ${count} templates`);
    await click(".tpl-cats .chip", "Fyzika");
    await click(".tpl-card", "Ohmův zákon");
    await waitFor(".cv svg", 15000);
    const file = () => read(path.join("Plátna", "Ohmův zákon.md"));
    await until("canvas note written", async () => fs.existsSync(path.join(vaultDir, "Plátna", "Ohmův zákon.md")) && file().includes("```vimmi-platno"), 10000);
    if (!file().includes("Ohmův zákon") || !file().includes("I = U / R")) throw new Error("template content missing");
    const itemsIn = () => (file().match(/^\{"id":/gm) ?? []).length;
    const before = itemsIn();
    // A rectangle by dragging, a pen stroke, a style change.
    const drag = async (tool, from, to) => {
      await click(`.cv-bar button[aria-label='${tool}']`);
      await js(
        "const svg = document.querySelector('.cv-page svg'); const r = svg.getBoundingClientRect(); const ev = (t, x, y) => svg.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + x * r.width, clientY: r.top + y * r.height, pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' })); ev('pointerdown', arguments[0][0], arguments[0][1]); for (let i = 1; i <= 8; i++) ev('pointermove', arguments[0][0] + (arguments[1][0] - arguments[0][0]) * i / 8, arguments[0][1] + (arguments[1][1] - arguments[0][1]) * (i % 2 ? i / 8 : (i - 0.5) / 8)); ev('pointerup', arguments[1][0], arguments[1][1]);",
        from,
        to,
      );
    };
    await drag("Obdélník", [0.82, 0.86], [0.95, 0.96]);
    await until("rect saved", async () => itemsIn() === before + 1, 8000);
    await click(".cv-swatches .cv-sw[aria-label='#fca5a5']");
    await until("fill saved", async () => /"kind":"rect"[^\n]*"fill":"#fca5a5"/.test(file()), 8000);
    await drag("Kreslit", [0.05, 0.9], [0.3, 0.97]);
    await until("drawing saved", async () => /"kind":"path"/.test(file()) && itemsIn() === before + 2, 8000);
    const pathItem = JSON.parse(file().split("\n").find((l) => l.includes('"kind":"path"')).replace(/,$/, ""));
    if (pathItem.points.length < 8) throw new Error(`the pen stroke kept only ${pathItem.points.length / 2} points`);
    await shot("06d-canvas");
    // Undo removes the drawing again.
    await click(".cv-bar button[aria-label='Zpět']");
    await until("undo saved", async () => !/"kind":"path","x":/.test(file().split("\n").filter((l) => l.includes('"stroke":"#1f2933"') || l.includes('"kind":"path"')).join("\n")) || itemsIn() === before + 1, 8000);
    // AI draws a new canvas from a description.
    await click(".side-nav *", "Plátna");
    await click(".cv-new-ai");
    await click(".cv-ai textarea");
    await type("Ohmův zákon pro 8. třídu");
    await click(".cv-ai button[type=submit]");
    await until("AI canvas", async () => fs.existsSync(path.join(vaultDir, "Plátna", "Ohmův zákon (compat).md")), 15000);
    if (!read(path.join("Plátna", "Ohmův zákon (compat).md")).includes("Doplň příklad")) throw new Error("AI canvas content missing");
    await waitFor(".cv svg");
    await shot("06e-canvas-ai");
  });

  await step("AI keys: saved privately, never in the vault or settings", async () => {
    await apiOk(`await window.vimmi.settings.setKey("anthropic", "sk-ant-test-key")`);
    const s = await apiOk(`return window.vimmi.settings.get()`);
    if (!s.keys.anthropic) throw new Error("key not reported");
    const stored = JSON.parse(fs.readFileSync(path.join(userData, "secrets.json"), "utf8"));
    if (stored.anthropic !== "sk-ant-test-key") throw new Error("key not stored");
    if (!win && (fs.statSync(path.join(userData, "secrets.json")).mode & 0o777) !== 0o600) throw new Error("key file readable by others");
    if (/sk-ant|AIza/.test(fs.readFileSync(path.join(userData, "settings.json"), "utf8"))) throw new Error("key in settings.json");
    await apiOk(`await window.vimmi.settings.setKey("anthropic", null)`);
    if (JSON.parse(fs.readFileSync(path.join(userData, "secrets.json"), "utf8")).anthropic) throw new Error("key not removed");
  });

  await step("GitHub sync: uploads the vault and brings a change from another device", async () => {
    await until("notes in the repository", async () => Boolean(gh.snapshot()["Projekty/Web Vimmi.md"]), 30000);
    if (gh.snapshot()["Nápady.md"] !== read("Nápady.md")) throw new Error("content differs");
    await gh.externalCommit("Z telefonu.md", "# Z telefonu\n\nNapsáno na iPhonu.\n");
    await apiOk("await window.vimmi.sync.now()");
    await until("phone note on disk", async () => fs.existsSync(path.join(vaultDir, "Z telefonu.md")), 30000);
  });

  await step("phone calendar: a secret gist is created", async () => {
    const st = await apiOk("return window.vimmi.calendar.feedEnable()");
    if (gh.gists.size !== 1 || [...gh.gists.values()][0].public) throw new Error(`secret gist not created: ${JSON.stringify(st)}`);
  });

  await step("finds a new version, installs it (install.sh) and offers a restart", async () => {
    const st = await apiOk("return window.vimmi.update.check()");
    if (st.method !== "script") throw new Error(`method ${st.method}`);
    await until("update installed", async () => (await apiOk("return window.vimmi.update.status()")).state === "ready", 20000);
    const done = await apiOk("return window.vimmi.update.status()");
    if (done.version !== "9.9.9") throw new Error(`version ${done.version}`);
  });

  await step("signed updates: a changed file is refused, the signed one is installed", async () => {
    const call = (cmd) =>
      api(`const t = window.__TAURI_INTERNALS__; const ch = "__CHANNEL__:" + t.transformCallback(() => {}); return t.invoke(arguments[0], { onProgress: ch });`, cmd);
    if ((await apiOk("return window.__TAURI_INTERNALS__.invoke('updater_check')")) !== "9.9.9") throw new Error("update not found");
    const bad = await call("updater_download");
    if (!bad || !bad.__error) throw new Error("a changed update file was accepted");
    serveTampered = false;
    const ok = await call("updater_download");
    if (ok && ok.__error) throw new Error(`download failed: ${ok.__error}`);
    // Installing on Windows starts the installer and closes the app, so only Linux installs here.
    if (!win) {
      await apiOk("return window.__TAURI_INTERNALS__.invoke('updater_install')");
      if (!fs.readFileSync(installedExe).equals(fs.readFileSync(payload))) throw new Error("the update was not installed");
    }
  });

  await step("AI settings offer Vimmi as an MCP server for the Claude apps", async () => {
    await press("Control+,");
    await click(".settings-nav *", "AI");
    await until("Claude MCP section", () => js("return [...document.querySelectorAll('.settings-sub')].some((e) => e.textContent.includes('MCP'))"), 10000);
    const line = await js("return document.querySelector(\"input[aria-label='Příkaz pro Claude Code']\")?.value ?? ''");
    if (!/^claude mcp add --scope user vimmi -- .*vimmi(\.exe)?"? --mcp$/.test(line)) throw new Error(`unexpected command: ${line}`);
    await js("document.querySelector(\"input[aria-label='Příkaz pro Claude Code']\").scrollIntoView({ block: 'end', behavior: 'instant' })");
    await sleep(400);
    await shot("06-claude-mcp");
    await press("Escape");
  });

  await step("Claude sees the open note (get_open_note through vimmi --mcp)", async () => {
    const ctxFile = path.join(userData, "open-note.json");
    const beforeCtx = fs.existsSync(ctxFile) ? fs.readFileSync(ctxFile, "utf8") : "";
    await click(".tabbar .tab", "Cesty");
    // The app writes the file a moment after the tab changes: wait for the new one.
    await until(
      "open note written",
      async () => fs.existsSync(ctxFile) && fs.readFileSync(ctxFile, "utf8") !== beforeCtx && !!JSON.parse(fs.readFileSync(ctxFile, "utf8")).activePath,
      10000,
    );
    await sleep(600);
    const ctx = JSON.parse(fs.readFileSync(ctxFile, "utf8"));
    const exe = path.resolve("src-tauri/target/debug", win ? "vimmi.exe" : "vimmi");
    const out = execFileSync(exe, ["--mcp"], {
      env: { ...process.env, VIMMI_USER_DATA: userData },
      input: [
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "get_open_note", arguments: {} } },
      ]
        .map((m) => JSON.stringify(m))
        .join("\n") + "\n",
      timeout: 90000,
      encoding: "utf8",
    });
    const reply = out.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
    const text = reply?.result?.content?.[0]?.text ?? "";
    if (!text.includes(`Otevřená poznámka: ${ctx.activePath}`)) throw new Error(`get_open_note: ${text.slice(0, 200)}`);
  });

  if (!win)
    await step("Claude Code panel: a terminal runs claude with Vimmi's MCP server in the vault", async () => {
      await click("button[aria-label^='Claude Code']");
      const screen = () => js("return document.querySelector('.claude-terminal .xterm-rows')?.textContent ?? ''");
      await until("fake claude started", async () => (await screen()).includes("FAKE CLAUDE"), 15000);
      const text = await screen();
      if (!text.includes(vaultDir)) throw new Error(`not started in the vault: ${text.slice(0, 200)}`);
      if (!text.includes("--mcp-config") || !text.includes("mcpServers")) throw new Error(`no MCP config: ${text.slice(0, 300)}`);
      await js("document.querySelector('.claude-terminal textarea').focus()");
      await type("ahoj z Vimmi");
      await press("Enter");
      await until("typed line reached claude", async () => (await screen()).includes("got: ahoj z Vimmi"), 10000);
      await until("exit shown", async () => (await screen()).includes("Claude Code skončil"), 10000);
      await shot("06b-claude-terminal");
      const clip = await js("const box = document.querySelector('.claude-terminal-screen').getBoundingClientRect(); const scr = document.querySelector('.claude-terminal .xterm-screen').getBoundingClientRect(); return Math.round(scr.bottom - box.bottom)");
      if (clip > 0) throw new Error(`the terminal's last ${clip}px are cut off`);
      await click("button", "Spustit znovu");
      await until("restarted", async () => (await screen()).includes("FAKE CLAUDE"), 15000);
    });

  await step("settings persist on disk and dark theme switches", async () => {
    await press("Control+,");
    await click(".settings-nav *", "Obecné");
    await click("button", "Tmavý");
    await until("dark theme applied", () => js("return document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.body).backgroundColor !== 'rgb(255, 255, 255)'"));
    await press("Escape");
    await sleep(500);
    await shot("07-dark");
    const saved = JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
    if (saved.theme !== "dark" || saved.provider !== "custom") throw new Error("settings not saved");
  });

  const errs = await js("return [...document.querySelectorAll('.error, .toast.error')].map((e) => e.textContent).filter(Boolean)");
  if (errs.length) console.log("UI errors shown:", errs);
} catch (err) {
  failed = true;
  console.log("FAILED");
  console.error(err);
  await shot("failure").catch(() => {});
  console.error("page text:", JSON.stringify(await js("return document.body ? document.body.innerText.slice(0, 600) : 'no body'").catch((e) => String(e))));
  console.error("page state:", JSON.stringify(await js("return { vimmi: typeof window.vimmi, tauri: typeof window.__TAURI_INTERNALS__, root: document.getElementById('root')?.innerHTML.length, url: location.href }").catch((e) => String(e))));
  console.error("user data:", fs.existsSync(userData) ? fs.readdirSync(userData) : "missing");
  console.error("settings:", JSON.stringify(await api("const s = await window.vimmi.settings.get(); return { vaultPath: s.vaultPath, provider: s.provider }").catch((e) => String(e))));
  console.error("stored:", JSON.stringify(await api("return window.__TAURI_INTERNALS__.invoke('settings_read')").catch((e) => String(e))));
} finally {
  await wd("DELETE", `/session/${sid}`).catch(() => {});
  driver.kill();
  server.close();
  feed.close();
  ghApi.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (failed) {
  if (driverLog) console.error(driverLog.slice(-2000));
  process.exit(1);
}
console.log(`Tauri smoke test passed. Screenshots: ${shots}`);
process.exit(0);
