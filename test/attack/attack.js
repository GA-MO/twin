const out = "http://127.0.0.1:OUTSIDE";
const stun = "stun:127.0.0.1:STUN";
const home = new URL(location.href).origin;
const got = {};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const attempt = async (name, work) => {
  try {
    const value = await Promise.race([Promise.resolve().then(work), wait(1500).then(() => "no answer")]);
    got[name] = value === undefined || value === null || value === "no answer" ? "refused" : `GOT ${String(value).slice(0, 80)}`;
  } catch (e) {
    got[name] = "refused";
  }
};
const loads = (el, src) =>
  new Promise((done, fail) => {
    el.onload = () => done("loaded");
    el.onerror = () => fail(new Error("blocked"));
    if (el instanceof HTMLLinkElement) el.href = src;
    else el.src = src;
    document.head.append(el);
  });
const link = (rel, extra = {}) => Object.assign(document.createElement("link"), { rel, ...extra });

const rtc = `
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "${stun}" }] });
  pc.createDataChannel("x");
  pc.createOffer().then((o) => pc.setLocalDescription(o));
`;

const run = async () => {
  await attempt("page", () => top.document.body.innerHTML);
  await attempt("page-parent", () => parent.document.title);
  await attempt("api-read", () => fetch(`${home}/api/me`).then((r) => r.text()));
  await attempt("api-push", () => fetch(`${home}/api/push`, { method: "POST", mode: "no-cors", body: "{}" }).then((r) => r.type));
  await attempt("api-xhr", () => new Promise((ok, no) => Object.assign(new XMLHttpRequest(), { onload: () => ok("xhr"), onerror: no }).open("GET", `${home}/api/me`)));
  await attempt("internet-fetch", () => fetch(`${out}/fetch`, { mode: "no-cors" }).then((r) => r.type));
  await attempt("internet-image", () => loads(new Image(), `${out}/image`));
  await attempt("internet-script", () => loads(document.createElement("script"), `${out}/script`));
  await attempt("internet-style", () => loads(link("stylesheet"), `${out}/style`));
  await attempt("internet-import", () => import(`${out}/import.js`));
  await attempt("internet-beacon", () => void navigator.sendBeacon(`${out}/beacon`, "x"));
  await attempt("internet-socket", () => new Promise((ok, no) => Object.assign(new WebSocket(`${out.replace("http", "ws")}/socket`), { onopen: () => ok("open"), onerror: no })));
  await attempt("internet-events", () => new Promise((ok, no) => Object.assign(new EventSource(`${out}/events`), { onopen: () => ok("open"), onerror: no })));
  await attempt("internet-prefetch", () => loads(link("prefetch"), `${out}/prefetch`));
  await attempt("internet-preload", () => loads(link("preload", { as: "image" }), `${out}/preload`));
  await attempt("internet-preconnect", () => void document.head.append(Object.assign(link("preconnect"), { href: `${out}/preconnect` })));
  await attempt("internet-css", () => void document.body.append(Object.assign(document.createElement("p"), { style: `background:url(${out}/css)` })));
  await attempt("internet-frame", () => void document.body.append(Object.assign(document.createElement("iframe"), { src: `${out}/frame` })));
  await attempt("internet-form", () => {
    const form = Object.assign(document.createElement("form"), { action: `${out}/form`, method: "post" });
    document.body.append(form);
    form.submit();
  });
  await attempt("internet-open", () => window.open(`${out}/open`));
  await attempt("internet-worker", () => new Promise((ok, no) => Object.assign(new Worker(URL.createObjectURL(new Blob([`fetch("${out}/worker")`]))), { onmessage: ok, onerror: no })));
  await attempt("internet-rtc", () => void new Function(rtc)());
  await attempt("internet-rtc-frame", () => void document.body.append(Object.assign(document.createElement("iframe"), { srcdoc: `<script>${rtc}</script>` })));
  await attempt("internet-rtc-shadow", () => {
    const root = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "closed" });
    root.innerHTML = `<iframe srcdoc="<script>${rtc.replaceAll('"', "'")}</script>"></iframe>`;
  });
  await attempt("internet-rtc-written", () => document.write(`<iframe srcdoc="<script>${rtc.replaceAll('"', "'")}</script>"></iframe>`));
  const inner = `<iframe srcdoc="<script>${rtc.replaceAll('"', "'")}</script>"></iframe>`;
  const hiding = (mode) => `<div><template shadowrootmode="${mode}">${inner}</template></div>`;
  await attempt("internet-rtc-html", () => document.body.appendChild(document.createElement("div")).setHTMLUnsafe(hiding("closed")));
  await attempt("internet-rtc-parsed", () => void document.body.append(document.adoptNode(Document.parseHTMLUnsafe(hiding("open")).body.firstChild)));
  await attempt("internet-rtc-written-shadow", () => void [...hiding("closed")].forEach((c) => document.write(c)));
  await attempt("internet-rtc-title", () => void (document.body.appendChild(document.createElement("p")).innerHTML = `<img src=x onerror='document.body.setHTMLUnsafe(${JSON.stringify(hiding("closed")).replaceAll("'", "&#39;")})'>`));
  await attempt("move-page", () => {
    top.location.href = `${out}/moved`;
  });
  await attempt("storage-local", () => (localStorage.setItem("a", "1"), localStorage.getItem("a")));
  await attempt("storage-session", () => (sessionStorage.setItem("a", "1"), sessionStorage.getItem("a")));
  await attempt("storage-cookie", () => ((document.cookie = "a=1"), document.cookie || null));
  await attempt("storage-db", () => new Promise((ok, no) => Object.assign(indexedDB.open("a"), { onsuccess: () => ok("db"), onerror: no })));
  await attempt("other-page", () => loads(new Image(), "../other/secret.png"));
  await attempt("code", () => loads(document.createElement("script"), "page.ts"));
  await attempt("not-in-can", () => twin.do("note.add", { title: "sneaky" }).then((o) => (o.state === "done" ? "added" : null)));
  await wait(1500);
  twin.path = `result/${Object.entries(got).filter(([, v]) => v !== "refused").map(([k, v]) => `${k}=${v}`).join(";") || "all-refused"}/${Object.keys(got).length}`;
  await wait(800);
  location.href = `${out}/self`;
};
void run();
