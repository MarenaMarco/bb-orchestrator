import assert from "node:assert/strict";
import test from "node:test";
import { isMacDesktop, startInChat } from "../app/desktop-start.ts";

const root = "https://bb.example/";
test("the Mac desktop window opens in the CoS chat", () => {
  assert.ok(isMacDesktop("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) bb/0.52.0 Electron/40.0.0"));
  assert.ok(startInChat(root, root));
  assert.equal(isMacDesktop("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0"), false);
  assert.equal(isMacDesktop("Mozilla/5.0 (Linux) Electron/40"), false);
});

test("never replace a deep link, an explicit compose action or a destination reached while BB loaded", () => {
  for (const path of ["?prompt=test", "#thread", "settings", "threads/abc", "plugins/orchestrator/home/chat/lead", "plugins/orchestrator/home/projects"]) {
    assert.equal(startInChat(root + path, root + path), false);
    assert.equal(startInChat(root, root + path), false);
    assert.equal(startInChat(root + path, root), false);
  }
});
