import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { configSchema, type DeliverableRows, type Deliverables, type NeedsYou, type Projects, type Scope, type ScopeDiscussion } from "../contract.ts";
import { Engine } from "../core/engine.ts";
import { onDeliverablesTab } from "../app/kit.ts";
import { ownerQueue, projectReviews, scopeCardItems, scopeReviews } from "../app/owner-queue.ts";
import { partitionProjects } from "../app/projects-model.ts";
import { fromPath } from "../app/route.ts";
import { cleanTsx, importTsx, stubSdkApp } from "./tsx-render.ts";
import * as sdkApp from "./sdk-app-stub.ts";

stubSdkApp("test/sdk-app-stub.ts");
after(cleanTsx);
Object.assign(globalThis, { __bbPluginRuntime: { pluginSdkApp: sdkApp } });

const { MoveProjects } = await importTsx<typeof import("../app/move-projects.tsx")>("app/move-projects.tsx");
const { ProjectExpandBody } = await importTsx<typeof import("../app/project-expand.tsx")>("app/project-expand.tsx");
const { DockedSheet } = await importTsx<typeof import("../app/projects-rail.tsx")>("app/projects-rail.tsx");
const { DeliverablesView } = await importTsx<typeof import("../app/deliverables.tsx")>("app/deliverables.tsx");
const { TwoPaneProjects, TwoPaneDelivered } = await importTsx<typeof import("../app/two-pane.tsx")>("app/two-pane.tsx");
const { DeliverableIndexProvider } = await importTsx<typeof import("../app/deliverable-prefetch.tsx")>("app/deliverable-prefetch.tsx");
const { TooltipProvider } = await importTsx<typeof import("../app/ui/tooltip.tsx")>("app/ui/tooltip.tsx");

const NOW = Date.parse("2026-12-10T20:00:00Z");

function makeProject(over: Partial<Projects[number]> = {}): Projects[number] {
  return {
    slug: "harbor-docs",
    priority: "high",
    mode: "scoping",
    heldAt: null,
    archivedAt: null,
    lead: { address: "lead:harbor-docs", threadId: "thr_lead_hd", status: "idle", mon: null },
    monType: "water",
    threads: 0,
    status: {
      goal: "Shape the docs architecture",
      steps: [{ id: "st-1", title: "Draft outline", state: "current" }],
      blockers: [],
      waits: [],
      waitingOn: { kind: "none", label: "", ref: null },
      updatedAt: NOW - 600_000,
    },
    direct: { messages: [], unread: false },
    prs: [],
    tasks: [{ id: "st-arch", name: "Architecture", planner: null }],
    summary: {
      needsYou: { count: 0, id: null, title: null, question: null, since: null },
      blockers: [],
      waits: [],
      threads: { total: 0, working: 0, idle: 0, errors: 0 },
      leadWorking: false,
      flags: [],
      lastActivity: NOW - 600_000,
    },
    ...over,
  } as Projects[number];
}

function makeCard(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    rev: 1,
    project: "harbor-docs",
    asker: "lead:harbor-docs",
    origin: "lead:harbor-docs",
    title: `Card ${id}`,
    question: `Question for ${id}?`,
    context: "Scoping context details",
    options: [
      { id: "1", label: "Proceed", detail: "Continue with approach A", recommended: true },
      { id: "2", label: "Not yet", detail: "Keep exploring", recommended: false },
    ],
    allowText: true,
    askedAt: new Date(NOW - 300_000).toISOString(),
    escalated: false,
    merge: false,
    deferredUntil: null,
    deferred: false,
    returnedAt: null,
    blocks: [],
    prs: [],
    ...over,
  };
}

function makeDeliverable(id: string, over: Partial<Deliverables[number]> = {}): Deliverables[number] {
  return {
    id,
    project: "harbor-docs",
    lead: "lead:harbor-docs",
    leadMon: null,
    title: `Deliverable ${id}`,
    summary: "Scoping findings summary",
    state: "review",
    rev: 1,
    createdAt: NOW - 900_000,
    updatedAt: NOW - 120_000,
    revisions: [{ rev: 1, summary: "Scoping findings summary", at: new Date(NOW - 120_000).toISOString(), proof: [], blocks: [], points: [], prs: [] }],
    feedback: [],
    withdrawn: null,
    next: null,
    scope: true,
    ...over,
  };
}

function fixture() {
  const scopingProject = makeProject();
  const activeProject = makeProject({
    slug: "fjord-mobile",
    mode: "active",
    lead: { address: "lead:fjord-mobile", threadId: "thr_lead_fm", status: "active", mon: null },
    tasks: [],
  });
  const questionCard = makeCard("d-scope-q", { title: "Choose target audience?" });
  const planCard = makeCard("d-scope-plan", { title: "Start 2 read-only investigations?", kind: "plan" });
  const doneCard = makeCard("d-scope-done", { title: "Scoping done?", question: "Scoping done? Ready to start building?", scopingDone: { summary: "Goal and plan settled", projectMd: "/projects/harbor-docs/PROJECT.md" } });
  const taskCard = makeCard("d-scope-task", { title: "Pick storage engine?", scopeTask: "st-arch" });
  const regularCard = makeCard("d-active-q", { project: "fjord-mobile", asker: "lead:fjord-mobile", origin: "lead:fjord-mobile", title: "Ship release?" });

  const scopeDeliverable = makeDeliverable("del-scope-1", { title: "Scoping architecture brief", scope: true });
  const regularDeliverable = makeDeliverable("del-active-1", { project: "fjord-mobile", lead: "lead:fjord-mobile", title: "Release checklist", scope: false });

  const scope = {
    projects: [
      {
        slug: "harbor-docs",
        mode: "scoping",
        lead: scopingProject.lead,
        tasks: [{ id: "st-arch", name: "Architecture", openedAt: NOW - 3600_000, planner: null }],
        cards: [questionCard, planCard, doneCard, taskCard],
      },
    ],
    badge: 4,
  } as unknown as Scope;

  const needs: NeedsYou = {
    cards: [regularCard] as NeedsYou["cards"],
    deferred: [],
    triaging: [],
    interactions: [],
    actions: [],
    presets: [{ id: "1h", label: "1 hour", until: new Date(NOW + 3600_000).toISOString() }],
    badge: 1,
  };

  const deliverables: Deliverables = [scopeDeliverable, regularDeliverable];
  const deliverableRows = deliverables.map((d) => ({
    ...d,
    latest: { rev: 1, summary: d.summary, at: new Date(d.updatedAt).toISOString(), proofs: 0, shot: null },
  })) as unknown as DeliverableRows;
  return { scopingProject, activeProject, questionCard, planCard, doneCard, taskCard, regularCard, scopeDeliverable, regularDeliverable, scope, needs, deliverables, deliverableRows };
}

test("scoping keeps stopped and held projects visible, skips archived projects and orders tasks by their own oldest item", () => {
  const stopped = makeProject({ slug: "stopped", lead: null, status: null, createdAt: NOW - 7200_000 });
  const held = makeProject({ slug: "held", heldAt: NOW - 1000 });
  const archived = makeProject({ slug: "gone", archivedAt: NOW });
  const active = makeProject({ mode: "active", tasks: [
    { id: "a", name: "Architecture", planner: null },
    { id: "b", name: "Budget", planner: null },
  ] });
  const cards = [
    makeCard("later", { scopeTask: "a" }),
    makeCard("earlier", { scopeTask: "a", askedAt: new Date(NOW - 3600_000).toISOString() }),
    makeCard("unrelated", { askedAt: new Date(NOW - 86400_000).toISOString() }),
  ];
  const scope = scopeCardItems({ projects: [{ slug: active.slug, cards }], badge: 3 } as Scope);
  const reviews = scopeReviews([makeDeliverable("estimate", { scopeTask: "b" })]);
  const parts = partitionProjects([active, archived, held, stopped], new Map([[active.slug, [...scope.all, ...reviews]]]));
  assert.deepEqual(parts.scoping.map((r) => [r.project.slug, r.task?.name, r.state, r.items.map(i => i.id), r.since]), [
    ["stopped", undefined, "lead not running", [], NOW - 7200_000],
    [active.slug, "Architecture", "waiting on you", ["earlier", "later"], NOW - 3600_000],
    ["held", undefined, "on hold", [], NOW - 600_000],
    [active.slug, "Budget", "waiting on you", ["estimate"], NOW - 120_000],
  ]);
  assert.deepEqual(parts.active, [active]);
  assert.deepEqual(parts.offClock, [archived]);
});

test("a working lead without owner items shows the published step and ETA in one row", () => {
  const project = makeProject();
  project.lead!.status = "active";
  project.status!.steps.unshift({ title: "Collect inputs", state: "done" });
  project.status!.update = { at: "Writing the outline, ETA 40 min", workingOn: [], needs: "", updateAt: NOW };
  const html = renderToStaticMarkup(h(TooltipProvider, null, h(MoveProjects, {
    projects: [project], queue: [], reviews: [], now: NOW, cos: "CoS",
    after() {}, openProject() {}, picked: null, onPick() {},
  })));
  const row = html.slice(html.indexOf('data-scope-row="harbor-docs"'), html.indexOf('data-rail-motion=""'));
  assert.match(row, /lead working/);
  assert.match(row, /Step 2 of 2: Draft outline/);
  assert.match(row, /ETA 40 min/);
  assert.doesNotMatch(row, /data-card=|Open card|Start lead/);
});

test("Scoping disappears when there are no open scopes", () => {
  const { activeProject } = fixture();
  assert.deepEqual(partitionProjects([activeProject], new Map()).scoping, []);
  const html = renderToStaticMarkup(h(TooltipProvider, null, h(MoveProjects, {
    projects: [activeProject], queue: [], reviews: [], now: NOW, cos: "CoS",
    after() {}, openProject() {}, picked: null, onPick() {},
  })));
  assert.doesNotMatch(html, /data-scoping-section/);
});

test("opening a scoping project expands it once in the main column and keeps its rail row", () => {
  const project = makeProject({ tasks: [] });
  const html = renderToStaticMarkup(h(TooltipProvider, null, h(MoveProjects, {
    projects: [project], queue: [], reviews: [], now: NOW, cos: "CoS", expandOnOpen: project.slug,
    after() {}, openProject() {}, picked: null, onPick() {},
  })));
  const card = html.indexOf('data-project-item="harbor-docs"');
  assert.ok(card > html.indexOf('class="p-cards-list"') && card < html.indexOf('class="p-col-rail"'));
  assert.equal(html.lastIndexOf('data-project-item="harbor-docs"'), card);
  assert.ok(html.indexOf('data-scope-row="harbor-docs"') > html.indexOf('class="p-col-rail"'));
});

for (const phone of [false, true]) {
  test(`${phone ? "phone" : "desktop"} rail lists a stopped scope and an active project's task by wait time`, () => {
    const f = fixture();
    const project = { ...f.scopingProject, mode: "active" as const };
    const stopped = makeProject({ slug: "stopped", lead: null, status: null, createdAt: NOW - 7200_000 });
    const html = renderToStaticMarkup(h(TooltipProvider, null, h(MoveProjects, {
      phone, projects: [project, stopped], scope: f.scope, needs: { ...f.needs, cards: [], badge: 0 }, queue: [], reviews: [], now: NOW, cos: "CoS",
      after() {}, openProject() {}, picked: null, onPick() {},
    })));
    const rail = html.indexOf('class="p-col-rail"');
    const section = html.indexOf('data-scoping-section=""');
    assert.ok(rail > 0 && section > html.indexOf('data-rail-needs=""') && section > rail);
    assert.equal(html.lastIndexOf('data-scoping-section=""'), section);
    assert.doesNotMatch(html, /Nothing needs you/);
    assert.doesNotMatch(html.slice(0, rail), /data-scope-row="|data-project-item="stopped"/);
    assert.match(html.slice(0, rail), /data-project-item="harbor-docs"/);
    const rows = html.slice(section, html.indexOf("</section>", section));
    assert.match(rows, />Scoping<\/span><span class="p-rail-cnt">2</);
    assert.match(rows, /data-scope-row="stopped".*lead not running.*2h.*Start lead/);
    assert.match(rows, /data-scope-row="harbor-docs\/st-arch".*Architecture.*waiting on you.*5m.*data-card="d-scope-task".*Pick storage engine/);
    assert.ok(rows.indexOf('data-scope-row="stopped"') < rows.indexOf('data-scope-row="harbor-docs/st-arch"'));
    assert.match(rows, /data-option="1"/);
    assert.doesNotMatch(rows, /data-card="d-scope-q"|data-defer=|Open card/);
  });
}

test("scoping projects show once in the rail and their cards and deliverables open in the sidebar", () => {
  const f = fixture();
  const queue = ownerQueue(f.needs);
  const reviews = projectReviews(f.deliverables);
  const scoped = scopeCardItems(f.scope);
  const scopedDeliverables = scopeReviews(f.deliverables);

  assert.equal(scoped.all.length, 4);
  assert.equal(scoped.all[0]?.id, "d-scope-done", "Scoping done? card sorts first");
  assert.equal(scopedDeliverables.length, 1);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0]?.id, "del-active-1");

  const html = renderToStaticMarkup(
    h(
      TooltipProvider,
      null,
      h(MoveProjects, {
        projects: [f.scopingProject, f.activeProject],
        queue,
        reviews,
        needs: f.needs,
        deliverables: f.deliverables,
        scope: f.scope,
        now: NOW,
        cos: "CoS",
        after() {},
        openProject() {},
        picked: null,
        onPick() {},
      }),
    ),
  );

  assert.doesNotMatch(html, /data-project-item="harbor-docs"/);
  assert.match(html, />Scoping<\/span><span class="p-rail-cnt">1</);
  assert.match(html, /data-scope-row="harbor-docs"/);
  const block = html.slice(html.indexOf('data-scope-row="harbor-docs"'), html.indexOf('data-rail-motion=""'));
  assert.match(block, /Step 1 of 1: Draft outline/);
  assert.match(block, /waiting on you/);
  assert.match(block, /data-scope-finish="".*data-card="d-scope-done"/);
  assert.ok(block.indexOf('data-card="d-scope-done"') < block.indexOf('data-card="d-scope-q"'));
  for (const id of ["d-scope-q", "d-scope-plan", "d-scope-done", "d-scope-task", "del-scope-1"]) {
    assert.equal(block.split(`data-card="${id}"`).length, 2);
  }
  assert.match(block, /data-recommended="true"/);
  assert.match(block, /<textarea/);
  assert.match(block, /data-approve="del-scope-1"[^>]*>Approve</);
  assert.doesNotMatch(block, /data-defer=|data-open-sheet=|data-card="d-active-q"/);
  assert.ok(html.indexOf('data-scope-row="harbor-docs"') > html.indexOf('class="p-col-rail"'));
  assert.doesNotMatch(html, /Open Scope/, "no Open Scope link anywhere");

  const needsStart = html.indexOf('data-rail-needs=""');
  const motionStart = html.indexOf('data-rail-motion=""');
  const todayStart = html.indexOf('data-rail-today=""');
  assert.ok(needsStart > 0 && motionStart > needsStart && todayStart > motionStart);

  const railNeeds = html.slice(needsStart, html.indexOf('data-scoping-section=""'));
  assert.equal(railNeeds.match(/5m</g)?.length, 1, "group age is not repeated on the oldest item");
  assert.match(railNeeds, /Proof · 2m/, "a newer item keeps its own age");
  const railMotion = html.slice(motionStart, todayStart);

  for (const id of ["d-scope-q", "d-scope-plan", "d-scope-done", "d-scope-task", "del-scope-1"]) {
    assert.ok(!railNeeds.includes(id), `${id} never renders in Needs a word`);
    assert.ok(!railMotion.includes(id), `${id} never renders in Also in motion`);
  }
  assert.ok(!railMotion.includes('data-motion-item="harbor-docs"'), "scoping project never duplicates into Also in motion");
  assert.ok(railNeeds.includes("d-active-q"), "regular ask stays in Needs a word");

  const expandHtml = renderToStaticMarkup(
    h(
      TooltipProvider,
      null,
      h(ProjectExpandBody, {
        project: f.scopingProject,
        items: [...scoped.all, ...scopedDeliverables],
        deliverables: f.deliverables,
        scopeTaskNames: scoped.taskNames,
        now: NOW,
        cos: "CoS",
        inlineAsks: true,
        needsFirst: true,
        after() {},
      }),
    ),
  );
  for (const id of ["d-scope-q", "d-scope-plan", "d-scope-done", "d-scope-task", "del-scope-1"]) {
    assert.ok(expandHtml.includes(`data-card="${id}"`), `${id} renders inside the project card's Needs you bar`);
  }
  assert.match(expandHtml, /Scoping done\?/);
  assert.match(expandHtml, /Question/);
  assert.match(expandHtml, /data-approve="del-scope-1"/);
  assert.match(expandHtml, /data-scope-finish="".*data-card="d-scope-done"/);
  assert.ok(expandHtml.indexOf('data-card="d-scope-done"') < expandHtml.indexOf('data-card="d-scope-q"'));
  assert.match(expandHtml, /Architecture/);
  assert.match(expandHtml, /Scoping architecture brief/);
  assert.match(expandHtml, /data-expand-section="deliverable"/, "project card includes Deliverables bar for scoping deliverables");

  for (const id of ["d-scope-q", "d-scope-plan", "d-scope-done", "d-scope-task"]) {
    const sheetHtml = renderToStaticMarkup(
      h(DockedSheet, {
        sheet: { kind: "item", id },
        projects: [f.scopingProject, f.activeProject],
        itemsByAge: [...queue, ...reviews],
        scopeItems: scoped.all,
        scopeCardIds: scoped.cardIds,
        scopeTaskNames: scoped.taskNames,
        now: NOW,
        cos: "CoS",
        busy: false,
        after() {},
        avatar: () => null,
        onOpenProject() {},
        onTalk() {},
        onClose() {},
      }),
    );
    assert.match(sheetHtml, new RegExp(`data-ask-sheet="${id}"`), `${id} opens in the right sidebar`);
    assert.match(sheetHtml, /Scoping/, `${id} sheet header notes Scoping`);
    assert.match(sheetHtml, /data-option="1"/, `${id} renders the existing answer UI`);
    assert.doesNotMatch(sheetHtml, /data-defer=""/, `${id} hides Defer for scoping cards`);
  }

  const delivSheetHtml = renderToStaticMarkup(
    h(DockedSheet, {
      sheet: { kind: "item", id: "del-scope-1" },
      projects: [f.scopingProject, f.activeProject],
      itemsByAge: [...queue, ...reviews],
      scopeItems: [...scoped.all, ...scopedDeliverables],
      scopeCardIds: scoped.cardIds,
      scopeTaskNames: scoped.taskNames,
      now: NOW,
      cos: "CoS",
      busy: false,
      after() {},
      avatar: () => null,
      onOpenProject() {},
      onTalk() {},
      onClose() {},
    }),
  );
  assert.match(delivSheetHtml, /data-ask-sheet="del-scope-1"/, "scoping deliverable opens in the right sidebar");
  assert.match(delivSheetHtml, /Scoping architecture brief/);
  assert.match(delivSheetHtml, /data-approve="del-scope-1"/, "scoping deliverable uses existing review UI");

  sdkApp.stubQueryResults.deliverableIndex = [];
  sdkApp.stubQueryResults.outputs = [];
  sdkApp.stubQueryResults.projectOrder = [];
  sdkApp.stubQueryResults.deliverableFolders = { folders: {} };

  const deliveredHtml = renderToStaticMarkup(
    h(
      TooltipProvider,
      null,
      h(
        DeliverableIndexProvider,
        null,
        h(DeliverablesView, {
          q: { data: f.deliverableRows, error: null, refetch: async () => {} },
          onItem() {},
          refetchAll() {},
        }),
      ),
    ),
  );
  assert.ok(!deliveredHtml.includes("del-scope-1"), "scoping deliverable never renders on Delivered tab");
  assert.ok(!deliveredHtml.includes("Scoping architecture brief"));
  assert.doesNotMatch(deliveredHtml, /Open Scope/);
  assert.ok(deliveredHtml.includes("del-active-1"), "active deliverable renders on Delivered tab");

  const twoPaneDelivered = renderToStaticMarkup(
    h(
      TooltipProvider,
      null,
      h(
        DeliverableIndexProvider,
        null,
        h(TwoPaneDelivered, {
          width: 900,
          q: { data: f.deliverableRows, error: null, refetch: async () => {} },
          refetchAll() {},
          onSelectItem() {},
          onClearItem() {},
        }),
      ),
    ),
  );
  assert.ok(!twoPaneDelivered.includes("del-scope-1"), "scoping deliverable never renders in TwoPaneDelivered");
  assert.doesNotMatch(twoPaneDelivered, /Open Scope/);

  const twoPaneProjects = renderToStaticMarkup(
    h(
      TooltipProvider,
      null,
      h(TwoPaneProjects, {
        width: 900,
        target: "d-scope-plan",
        detail: null,
        q: { data: [f.scopingProject, f.activeProject], error: null, refetch: async () => {} },
        scope: { data: f.scope, error: null, refetch: async () => {} },
        queue,
        reviews,
        needs: f.needs,
        deliverables: f.deliverables,
        lanesFrom: undefined,
        refs: null,
        refetchAll() {},
        openCard() {},
        onSelectAsk() {},
        onSelectProject() {},
        onClearSelection() {},
      }),
    ),
  );
  const twoPaneDetail = twoPaneProjects.slice(twoPaneProjects.indexOf("data-detail-pane"));
  assert.ok(twoPaneDetail.includes("Start 2 read-only investigations?"), "scoping card opens in TwoPaneProjects detail pane");
  assert.doesNotMatch(twoPaneDetail, /data-defer=""/, "TwoPaneProjects hides Defer for scoping cards");

  const views = [{ id: "home", subPath: "" }, { id: "projects", subPath: "projects" }];
  for (const legacy of ["scope", "scope/harbor-docs", "projects/~board", "projects/~left"]) {
    assert.deepEqual(fromPath(legacy, views), { view: "projects", path: [], params: {} }, `${legacy} routes to Projects`);
  }
});

test("active project detail pins task completion above earlier questions and renders scoped proofs inline", () => {
  const f = fixture();
  const project = { ...f.scopingProject, mode: "active" as const };
  f.scope.projects[0]!.cards = [
    f.taskCard,
    { ...f.doneCard, scopeTask: "st-arch", askedAt: new Date(NOW).toISOString() },
  ] as Scope["projects"][number]["cards"];
  const html = renderToStaticMarkup(h(TooltipProvider, null, h(TwoPaneProjects, {
    width: 1100, detail: project.slug, q: { data: [project], error: null, refetch: async () => {} },
    scope: { data: f.scope, error: null, refetch: async () => {} },
    queue: [], reviews: [], needs: f.needs, deliverables: [{ ...f.scopeDeliverable, scopeTask: "st-arch" }],
    lanesFrom: undefined, refs: null, refetchAll() {}, openCard() {}, onSelectAsk() {}, onSelectProject() {}, onClearSelection() {},
  })));
  const detail = html.slice(html.indexOf('data-project-detail="harbor-docs"'));
  assert.match(detail, /data-scope-finish="".*data-card="d-scope-done".*data-option="1".*data-card="d-scope-task"/s);
  assert.match(detail, /data-approve="del-scope-1"/);
  assert.doesNotMatch(detail, /data-defer=/);
});

test("scoping routing is unchanged: asks go straight to the owner, skip CoS triage with read-only copies, and scoping_done flips mode", () => {
  const db = new DatabaseSync(":memory:");
  const engine = new Engine(
    db as never,
    { now: () => NOW, deliver: async () => ({ delivery: "sent" }), mirror: () => {}, changed: () => {}, log: () => {} },
    { owner: "Owner", batchInbox: false },
  );
  const cos = engine.register("T-cos", "cos", null);
  const lead = engine.register("T-lead", "lead", "harbor-docs");
  engine.setMode("harbor-docs", "scoping", "person");
  assert.equal(engine.project("harbor-docs")?.mode, "scoping");

  const ask = engine.ask(lead, {
    title: "Pick storage engine?",
    question: "Should we use SQLite or Postgres?",
    options: [{ label: "SQLite" }, { label: "Postgres" }],
    kind: "plan",
  });
  const done = engine.ask(lead, {
    title: "Scoping done?",
    question: "Ready to start building?",
    options: [{ label: "Yes" }, { label: "Not yet" }],
    scopingDone: { summary: "Goal, constraints and first plan settled.", projectMd: "/projects/harbor-docs/PROJECT.md" },
  });
  const delivered = engine.deliver(
    lead,
    {
      title: "Scoping architecture brief",
      summary: "Findings ready for review",
      proof: [{ kind: "link", url: "https://example.test/brief", caption: "Brief" }],
    },
    { roots: [] },
  );

  const scopeView = engine.scopeView();
  const entry = scopeView.find((p) => p.slug === "harbor-docs");
  assert.ok(entry, "project appears in scopeView");
  assert.deepEqual(entry.cards.map((c) => c.id).sort(), [ask.id, done.id].sort(), "scoping cards reach the owner directly");
  assert.equal(entry.deliverables.length, 1);
  assert.equal(entry.deliverables[0]?.id, delivered.id);
  assert.equal(onDeliverablesTab({ ...entry.deliverables[0]!, scope: true } as unknown as Deliverables[number]), false);

  const needs = engine.needsYou();
  assert.equal(needs.cards.some((c) => c.id === ask.id || c.id === done.id), false, "scoping cards stay out of Needs you");
  assert.equal(needs.triaging.some((c) => c.id === ask.id || c.id === done.id), false, "scoping cards stay out of CoS triage");

  assert.throws(
    () => engine.triageAskPerson(cos, ask.id, { question: "Rewritten?", options: [], allowText: true }),
    /isn't waiting for triage/i,
    "CoS cannot triage a scoping card",
  );
  const cosItems = db.prepare(`SELECT kind, needs_ack, ref FROM items WHERE recipient = 'cos' AND ref = ?`).all(ask.id) as { kind: string; needs_ack: number; ref: string }[];
  assert.ok(cosItems.some((i) => i.kind === "copy" && i.needs_ack === 0), "CoS receives a read-only copy");
  assert.equal(cosItems.some((i) => i.kind === "triage" || i.needs_ack === 1), false, "CoS receives no actionable triage ask");

  engine.personAnswer(done.id, engine.decision(done.id)!.rev, "1", null, "desktop");
  assert.equal(engine.project("harbor-docs")?.mode, "active", "answering Scoping done? with Yes flips project mode to active");
});

test("stored legacy showBoard config is tolerated and server declares no showBoard setting", () => {
  assert.doesNotThrow(() => configSchema.parse({ showBoard: true, ownerName: "Owner", cosTitle: "CoS" }));
  assert.doesNotThrow(() => configSchema.parse({ showBoard: false, ownerName: "Owner", cosTitle: "CoS" }));
  const parsed = configSchema.parse({ showBoard: true, ownerName: "Owner", cosTitle: "CoS" }) as Record<string, unknown>;
  assert.equal("showBoard" in parsed, false, "legacy showBoard key is stripped cleanly");
  const serverSrc = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(serverSrc, /\bshowBoard\b/, "server.ts no longer references showBoard");
});

test("a scope discussion stays in Projects once, without asking the owner to act on a lead turn", async () => {
  const { projectMotionDot, projectCallout, railAskPolicy } = await import("../app/projects-model.ts");
  const { scopeBadge } = await import("../core/owner-turn.ts");
  const { moveOf } = await import("../app/move-model.ts");
  const f = fixture();
  const discussion: ScopeDiscussion = {
    nextActor: "lead", turn: 4,
    pendingNotes: [{ id: "pending-note-id", text: "Only on demand?", at: NOW }, { id: "m2", text: "What about weekends?", at: NOW }],
    replies: [{ id: "r1", replyTo: "answered-note-id", replyToText: "Can I set a time?", text: "We can set a schedule.", at: NOW }],
    latestRevisionReason: "Added a scheduled option.",
  };
  const card = Object.assign(f.questionCard, { discussion });
  f.scope.projects[0]!.cards = [card];
  const scoped = scopeCardItems(f.scope);
  assert.equal(scoped.all.length, 1);
  assert.equal(scopeBadge(f.scope.projects), 0);
  const row = partitionProjects([f.scopingProject], scoped.byProject).scoping[0]!;
  assert.equal(row.state, "waiting on lead");
  assert.deepEqual(row.items, []);
  assert.equal(projectMotionDot(f.scopingProject, scoped.all), "ok");
  assert.equal(projectCallout(f.scopingProject, scoped.all, NOW), null);
  assert.notEqual(moveOf(f.scopingProject, scoped.all, []).group, "Your move");
  assert.equal(railAskPolicy(scoped.all[0]!).mode, "sheet");
  const expand = renderToStaticMarkup(h(TooltipProvider, null, h(ProjectExpandBody, {
    project: f.scopingProject, items: scoped.all, inlineAsks: true, needsFirst: true, now: NOW, cos: "CoS",
  })));
  assert.equal(expand.split('data-card="d-scope-q"').length, 2);
  assert.match(expand, /Lead to reply/);
  assert.doesNotMatch(expand, /data-expand-section="needs"/);
  const sheet = () => renderToStaticMarkup(h(DockedSheet, {
    sheet: { kind: "item", id: card.id }, projects: [makeProject({ lead: null })], itemsByAge: [],
    scopeItems: scoped.all, scopeCardIds: scoped.cardIds, now: NOW, cos: "CoS", busy: false,
    after() {}, avatar: () => null, onOpenProject() {}, onTalk() {}, onClose() {},
  }));
  const html = sheet();
  for (const line of ["Discuss", "Lead to reply", "Withdraw and choose", "Only on demand?", "What about weekends?", "Added a scheduled option.", "We can set a schedule.", "Start lead"])
    assert.ok(html.includes(line), line);
  assert.match(html.replace(/<[^>]+>/g, ""), /You: Can I set a time\?Lead: We can set a schedule\./);
  assert.doesNotMatch(html, /Lead replying|answered-note-id|pending-note-id/);
  assert.ok(html.indexOf("Only on demand?") < html.indexOf('data-option="1"'));
  discussion.nextActor = "owner";
  discussion.pendingNotes = [];
  assert.equal(scopeBadge(f.scope.projects), 1);
  assert.equal(projectMotionDot(f.scopingProject, scoped.all), "warn");
  assert.equal(moveOf(f.scopingProject, scoped.all, []).group, "Your move");
  assert.match(sheet(), /Your turn/);
  assert.doesNotMatch(sheet(), /Withdraw and choose/);
});

for (const flat of [false, true]) test(`${flat ? "phone" : "desktop"} keeps the draft and choice on a newer scope turn and requires a fresh confirmation`, async t => {
  const { installDom } = await import("./mini-dom.ts");
  const { DiscussionAnswers } = await importTsx<typeof import("../app/scope-discussion.tsx")>("app/scope-discussion.tsx");
  const { changed, gate } = await import("../app/store.ts");
  const dom = installDom({ coarsePointer: flat });
  const card = makeCard("d-follow-up");
  const discussion: ScopeDiscussion = {
    nextActor: "lead", turn: 2, pendingNotes: [{ id: "a", text: "First note", at: NOW }],
    replies: [], latestRevisionReason: null,
  };
  let refreshes = 0;
  const writes: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith("/scope/withdraw-and-choose"));
    writes.push(JSON.parse(String(init.body)));
    return Response.json({ ok: false, error: { kind: "conflict", message: "New note" } }, { status: 409 });
  });
  const draw = () => h(DiscussionAnswers, {
    flat, card: { ...card, discussion }, discussion, live: true, armed: true,
    after() { refreshes++; }, answer() { assert.fail("choosing while pending cannot answer"); },
  });
  try {
    const view = dom.mount(draw());
    const find = (selector: string) => view.container.querySelector(selector)!;
    const confirm = () => view.container.querySelectorAll("button").find(b => b.textContent === "Withdraw and choose");
    dom.setInputValue(find("textarea"), "Still typing");
    find('[data-option="2"]').click();
    assert.equal(writes.length, 0);
    assert.match(view.container.textContent, /First note/);
    confirm()!.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshes, 1);
    assert.deepEqual(writes, [{ decisionId: card.id, revision: 1, turn: 2, pendingNoteIds: ["a"], option: "2" }]);
    card.rev++;
    discussion.turn++;
    discussion.pendingNotes.push({ id: "b", text: "Second note", at: NOW + 1 });
    gate.lock = null;
    view.rerender(draw());
    assert.equal(find("textarea").value, "Still typing");
    assert.equal(find('[data-option="2"]').getAttribute("aria-pressed"), "true");
    assert.match(view.container.textContent, /Second note/);
    assert.ok(confirm());
    assert.equal(writes.length, 1);
    card.options[1] = { ...card.options[1]!, label: "Different option" };
    card.rev++;
    view.rerender(draw());
    assert.equal(confirm(), undefined);
    assert.match(view.container.textContent, /Not yet.*changed/);
  } finally {
    gate.lock = null;
    gate.error = null;
    changed.delete(card.id);
    await dom.cleanup();
  }
});

test("a lost response and a pushed revision keep the same retry key and original message", async t => {
  const { installDom } = await import("./mini-dom.ts");
  const { DiscussionAnswers } = await importTsx<typeof import("../app/scope-discussion.tsx")>("app/scope-discussion.tsx");
  const { gate } = await import("../app/store.ts");
  const dom = installDom();
  const card = makeCard("d-retry");
  const discussion: ScopeDiscussion = { nextActor: "owner", turn: 0, pendingNotes: [], replies: [], latestRevisionReason: null };
  const writes: { revision: number; retryKey: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith("/scope/discuss"));
    writes.push(JSON.parse(String(init.body)));
    if (writes.length === 1) throw new Error("Connection lost");
    return Response.json({ ok: true });
  });
  const draw = () => h(DiscussionAnswers, {
    card: { ...card, discussion }, discussion, live: true, armed: true, after() {}, answer() { assert.fail(); },
  });
  try {
    const view = dom.mount(draw());
    const field = view.container.querySelector("textarea")!;
    dom.setInputValue(field, "What about weekends?");
    const send = async () => {
      view.container.querySelectorAll("button").find(b => b.getAttribute("aria-label") === "Send follow-up")!.click();
      await new Promise(resolve => setImmediate(resolve));
      gate.lock = null;
    };
    await send();
    card.rev++;
    view.rerender(draw());
    assert.equal(field.value, "What about weekends?");
    await send();
    assert.equal(writes.length, 2);
    assert.ok(writes[0]!.retryKey);
    assert.deepEqual(writes[1], writes[0]);
  } finally {
    gate.error = null;
    gate.lock = null;
    await dom.cleanup();
  }
});
