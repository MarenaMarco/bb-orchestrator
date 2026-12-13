import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanTsx, importTsx } from "./tsx-render.ts";
after(cleanTsx);

test("a badge puts each run of bare text in one span and leaves elements alone", async () => {
  const { Badge } = await importTsx<typeof import("../app/ui/badge.tsx")>("app/ui/badge.tsx");
  const html = renderToStaticMarkup(h(Badge, null, h("span", { className: "dot" }), 3, " new"));
  assert.doesNotMatch(html, /text-box:trim/, "the label keeps its descent");
  assert.match(html, /border-border/);
  assert.match(html, /<span class="dot"><\/span><span>3 new<\/span><\/span>$/, "the count and its word stay one run in one span, after the dot");
  const child = renderToStaticMarkup(h(Badge, { asChild: true }, h("a", { href: "#x" }, "open")));
  assert.match(child, /^<a [^>]*href="#x"[^>]*>open<\/a>$/, "asChild passes its element through unwrapped");
});
