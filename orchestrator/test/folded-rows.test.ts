import assert from "node:assert/strict";
import test from "node:test";
import { clampFoldedEnd, foldedBefore, foldOffset, foldCss } from "../app/folded-rows.ts";

test("a collapsed group removes the measured pixels and BB's actual gaps", () => {
  assert.equal(foldOffset(8) * 42, 378);
  assert.equal(foldOffset(0), 1);
  assert.equal(foldOffset(4), 5);
  assert.equal(foldCss("chat", "", 8), "");
});

test("an interior spacer must account exclusively for consecutive folded errors", () => {
  const links = new Map([["a", ""], ["b", "a"], ["c", "b"], ["d", "c"], ["e", "d"]]);
  assert.equal(foldedBefore(links, "e", "a", 19, 8), 3);
  assert.equal(foldedBefore(links, "e", "a", 10, 8), 0);
  assert.equal(foldedBefore(links, "e", "a", 28, 8), 0);
  assert.equal(foldedBefore(links, "e", "a", 3, 0), 3);
  links.delete("c");
  assert.equal(foldedBefore(links, "e", "a", 19, 8), 0);
});

test("a leading spacer retains history above the known collapsed tail", () => {
  const links = new Map(Array.from({ length: 42 }, (_, i) => [String(i), i ? String(i - 1) : ""]));
  assert.equal(foldedBefore(links, "33", null, 3319.625, 8), 33);
  assert.equal(foldedBefore(links, "33", null, 10, 8), 2);
  assert.equal(foldedBefore(links, "unknown", null, 3319, 8), 0);
});

test("only overshoot beyond the footer is corrected, leaving a reader in history alone", () => {
  let bottom = 780;
  const viewport = {
    scrollTop: 910, getBoundingClientRect: () => ({ bottom: 780 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom }) }),
  };
  const row = { closest: () => viewport } as unknown as HTMLElement;
  clampFoldedEnd(row);
  assert.equal(viewport.scrollTop, 910);
  bottom = 940;
  clampFoldedEnd(row);
  assert.equal(viewport.scrollTop, 910);
  bottom = 483;
  clampFoldedEnd(row);
  assert.equal(viewport.scrollTop, 613);
});
