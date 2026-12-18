import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { WRITE_BASE, WRITES } from "../../contract.ts";

function shell() {
  for (const dir of process.env.PATH.split(delimiter)) {
    if (!existsSync(join(dir, "bb"))) continue;
    for (let d = dirname(realpathSync(join(dir, "bb"))); d !== dirname(d); d = dirname(d)) {
      const dist = join(d, "app", "dist");
      const index = join(dist, "index.html");
      if (existsSync(index)) return { dist, css: readFileSync(index, "utf8").match(/<link[^>]*rel="stylesheet"[^>]*>/g).join("") };
    }
  }
  throw Error("Missing bb app CSS");
}

let bundle;
export async function device(t, s, width) {
  const { dist, css } = shell();
  const plugin = readFileSync("dist/app.css", "utf8");
  bundle ??= build({
    entryPoints: ["test/scope-proof/cards.tsx"], bundle: true, outfile: "cards.js", write: false, minify: true,
    alias: { "@get-bb/plugin-sdk/app": resolve("test/sdk-app-stub.ts") },
  });
  const js = (await bundle).outputFiles[0].text;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const phone = width === 390;
  const page = await browser.newPage({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: "dark" });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  const html = `<!doctype html><html class="bb-app-shell-root dark"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width">${css}<style>${plugin}</style></head>
    <body class="bb-app-shell" data-bb-plugin="orchestrator" data-orch ${phone ? "data-phone" : ""}>
    <main style="height:100dvh;display:flex;flex-direction:column;${phone ? "padding:1rem" : ""}"></main>
    <script src="/cards.js"></script></body></html>`;
  await page.route("**/*", async r => {
    const req = r.request();
    const { origin, pathname } = new URL(req.url());
    if (origin !== "https://app.test") return r.abort();
    if (pathname === "/") return r.fulfill({ contentType: "text/html", body: html });
    if (pathname === "/cards.js") return r.fulfill({ contentType: "application/javascript", body: js });
    if (pathname === "/scope") return r.fulfill({ json: await s.scope() });
    if (pathname.startsWith("/assets/")) return r.fulfill({ path: join(dist, pathname) });
    const op = Object.keys(WRITES).find(k => WRITE_BASE + WRITES[k] === pathname);
    if (!op || pathname.endsWith("action-timing")) return r.abort();
    const { status, data } = await s.post(op, req.postDataJSON(), req.headers()["idempotency-key"]);
    return r.fulfill({ status, json: data });
  });
  await page.goto("https://app.test/");
  const surface = page.locator(phone ? "[data-step]" : "[data-ask-sheet]");
  await surface.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.locator("button[data-option-label]:enabled").first().or(page.getByText("Discuss", { exact: true })).first().waitFor();
  const button = name => page.getByRole("button", { name });
  const textbox = page.getByRole("textbox");
  const clickWrite = async (name, op, status = 200) => {
    const [response] = await Promise.all([page.waitForResponse(r => r.url().endsWith(WRITE_BASE + WRITES[op])), button(name).click()]);
    assert.equal(response.status(), status);
    return response.json();
  };
  return {
    button, textbox,
    refresh: () => page.evaluate(() => window.refresh()),
    screen: () => surface.ariaSnapshot(),
    steps: () => surface.count(),
    occurrences: text => surface.getByText(text, { exact: true }).count(),
    expectText: text => surface.getByText(text, { exact: true }).waitFor(),
    async compose(text) {
      await page.getByRole("textbox", { name: "Discuss" }).fill(text);
    },
    send: () => clickWrite(/^Send follow-up$/i, "scopeDiscuss"),
    sendOther: () => clickWrite(/^Send$/i, "answer"),
    choose: () => clickWrite(/On demand/i, "answer"),
    withdraw: status => clickWrite("Withdraw and choose", "withdrawAndChoose", status),
    async capture(label) {
      await surface.locator("button[data-option-label]:enabled").first().waitFor();
      const path = join(process.env.PROOF_OUT ?? ".scratch-test", label + "-" + width);
      await page.screenshot({ path: path + ".png" });
      if (!phone) await surface.screenshot({ path: path + "-sheet.png" });
    },
    post: (op, body) => page.evaluate(async ({ path, body }) => {
      const result = await fetch(path, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
      return { status: result.status, data: await result.json() };
    }, { path: WRITE_BASE + WRITES[op], body }),
  };
}
