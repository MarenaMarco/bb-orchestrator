import assert from "node:assert/strict";
import type { Browser } from "playwright-core";
import { foldCss } from "../app/folded-rows.ts";

/** Exercise the browser's flex gap and sticky footer after the virtual list replaces its rows. */
export async function checkFoldedTimeline(browser: Browser) {
  const page = await browser.newPage();
  try {
    for (const gap of [0, 8]) {
      const rows = Array.from({ length: 42 }, (_, i) => `<div data-timeline-row-id="error-${i}">Failure</div>`).join("");
      const css = foldCss("chat", '[data-timeline-row-id^="error-"]', gap);
      await page.setContent(`<!doctype html>
        <main data-pool-scope="chat" style="height:320px; overflow:auto; overflow-anchor:none">
          <style>${css}</style>
          <div data-timeline-items style="display:flex; flex-direction:column; gap:${gap}px">
            <div style="height:640px"></div><div id="last">Last visible message</div>${rows}
          </div>
          <footer style="position:sticky;bottom:0;height:84px">Composer</footer>
        </main>
        <aside data-timeline-items><div data-timeline-row-id="error-1">Other pane</div></aside>`);
      const distances = await page.evaluate(() => {
        const box = document.querySelector("main")!;
        const style = box.querySelector("style")!;
        const rules = style.textContent;
        const distance = () => {
          box.scrollTop = box.scrollHeight;
          return box.querySelector("footer")!.getBoundingClientRect().top - box.querySelector("#last")!.getBoundingClientRect().bottom;
        };
        const folded = distance();
        const items = box.querySelector("[data-timeline-items]")!;
        items.replaceChildren(...Array.from(items.children, r => r.cloneNode(true)));
        box.style.height = "250px";
        const remounted = distance();
        const otherPane = getComputedStyle(document.querySelector("aside div")!).visibility;
        style.textContent = "";
        const expanded = distance();
        style.textContent = rules;
        return { folded, remounted, expanded, collapsed: distance(), otherPane };
      });
      assert.equal(distances.otherPane, "visible");
      assert.ok(distances.expanded > 320, JSON.stringify(distances));
      for (const d of [distances.folded, distances.remounted, distances.collapsed]) assert.equal(d, 0);
    }
    console.log("ok  Folded chat rows, remount, resize, reveal and independent panes");
  } finally {
    await page.close();
  }
}
