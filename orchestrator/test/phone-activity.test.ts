import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Update } from "../app/visual-updates.ts";
import { cleanTsx, importTsx, stubSdkApp } from "./tsx-render.ts";

stubSdkApp("test/sdk-app-stub.ts");
const { PhoneActivity, PhoneFilter } = await importTsx<typeof import("../app/phone-activity.tsx")>("app/phone-activity.tsx");
after(cleanTsx);

const row = (kind: Update["kind"], key = kind): Update => ({
  slug: "search",
  kind,
  key,
  label: kind,
  detail: "Sample",
  at: 1,
  priority: 1,
});
const render = (rows: Update[], collapsed = false) =>
  renderToStaticMarkup(
    createElement(PhoneActivity, {
      rows,
      leads: 20,
      name: () => "Search",
      collapsed,
      showLeads: () => {},
      showGroup: () => {},
      toggle: createElement("button", { title: "Overview" }),
    }),
  );

test("phone chat keeps urgent work and outstanding requests beside the leads and the rightmost panel control", () => {
  const html = render([row("blocked"), row("decision"), row("request"), row("review")]);
  assert.match(html, /Project leads · 20/);
  assert.match(html, /Attention · 2/);
  assert.match(html, /My requests · 1/);
  assert.doesNotMatch(html, /Reviews|data-live-run/);
  assert.ok(html.indexOf("Usage and credits") > 0);
  assert.ok(html.indexOf("Usage and credits") < html.indexOf('title="Overview"'));
  assert.doesNotMatch(render([]), /data-update-filter/);
});

test("one live progress strip follows the latest count and can be hidden without hiding the toolbar", () => {
  const run = { runner: undefined, done: 64, total: 100, percent: "64%", at: 1, label: "Run", source: "Lead", counts: "64 / 100 cases" };
  const rows: Update[] = [{ ...row("run"), run }];
  assert.match(render(rows), /Search 64%/);
  run.done = 85;
  run.percent = "85%";
  assert.match(render(rows), /Search 85%/);
  assert.doesNotMatch(render(rows, true), /data-live-run/);
  assert.match(render(rows, true), /Overview/);
  run.done = 100;
  assert.doesNotMatch(render(rows), /data-live-run/);
});

test("activity includes every review and retains a selected filter after the final item resolves", () => {
  const filter = (rows: Update[]) => renderToStaticMarkup(createElement(PhoneFilter, { rows, group: 6, choose: () => {} }));
  const html = filter(Array.from({ length: 19 }, () => row("review")));
  assert.match(html, /All updates · 19/);
  assert.match(html, /Reviews · 19/);
  assert.match(filter([]), /Reviews · 0/);
});
