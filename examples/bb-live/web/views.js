const $ = (id) => document.getElementById(id);
const h = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const spacer = '<span class="grow"></span>';
const line = (content, css = "") => '<div class="line ' + css + '">' + content + "</div>";
const small = (text) => "<small>" + h(text) + "</small>";
function button(action, body, css = "", value = "", attrs = "") {
  return (
    '<button type="button" data-action="' +
    action +
    '" class="' +
    css +
    '" data-value="' +
    h(value) +
    '" ' +
    attrs +
    ">" +
    body +
    "</button>"
  );
}
const stamp = (t) =>
  t
    ? new Date(t).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Unavailable";
function meter(percent) {
  const n = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    '<div class="meter" role="meter" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
    n +
    '"><i style="width:' +
    n +
    '%"></i></div>'
  );
}
// Preserve experiment comparisons as tables, including on narrow screens.
// Input here has already passed through h(). No links or actions come from a message.
function comparisonTables(safe) {
  const lines = safe.split("\n");
  const row = (s) =>
    s?.trim().startsWith("|") && s.trim().endsWith("|")
      ? s
          .trim()
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim())
      : [];
  const html = [];
  for (let i = 0; i < lines.length; i++) {
    const heads = row(lines[i]),
      separator = row(lines[i + 1]);
    if (
      heads.length < 2 ||
      heads.length !== separator.length ||
      !separator.every((c) => /^:?-{3,}:?$/.test(c)) ||
      row(lines[i + 2]).length !== heads.length
    ) {
      html.push(lines[i]);
      continue;
    }
    const head = heads.map((c) => '<th scope="col">' + c + "</th>").join("");
    let body = "";
    i++;
    while (row(lines[i + 1]).length === heads.length) {
      body +=
        "<tr>" +
        row(lines[++i])
          .map((c) => "<td>" + c + "</td>")
          .join("") +
        "</tr>";
    }
    html.push(
      '<div class="comparison" tabindex="0"><table><thead><tr>' +
        head +
        "</tr></thead><tbody>" +
        body +
        "</tbody></table></div>",
    );
  }
  return html.join("\n");
}
function markup(text) {
  // Escape the entire message before applying a small, non-navigating Markdown subset.
  return h(text)
    .split("\x60\x60\x60")
    .map((part, i) =>
      i % 2
        ? "<pre>" + part + "</pre>"
        : comparisonTables(part)
            .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
            .replace(/\x60([^\x60\n]+)\x60/g, "<code>$1</code>")
            .replace(/^#{1,4} (.+)$/gm, "<strong>$1</strong>"),
    )
    .join("");
}
function name(t) {
  if (t.role === "cos") return "Chief of Staff";
  return labels[t.address] || t.title.replace(/^Lead\s*[·:–-]\s*/i, "");
}
function avatar(t) {
  const code = name(t).slice(0, 2).toUpperCase();
  return (
    '<span class="avatar ' +
    (t.role === "cos" ? "" : "c" + (code.charCodeAt(0) % 4)) +
    '">' +
    (t.role === "cos" ? icon("command") : h(code)) +
    "</span>"
  );
}
function children(t) {
  return board.filter((c) => c.parent === t.id);
}
function reported(t) {
  return t.stale ? null : t.progress;
}
function activity(t) {
  const sub = children(t).filter((c) => c.active);
  return sub.find(reported) || t;
}
function isBusy(t) {
  return t.active || children(t).some((c) => c.active);
}
function lastSeen(updated) {
  if (!updated) return "—";
  const min = Math.max(0, Math.floor((Date.now() - updated) / 60000));
  if (min < 1) return "now";
  if (min < 60) return min + "m ago";
  if (min < 1440) return Math.floor(min / 60) + "h ago";
  if (min < 10080) return Math.floor(min / 1440) + "d ago";
  return new Date(updated).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function lead(t) {
  const hot = isBusy(t),
    row = activity(t),
    p = reported(row);
  const input = t.pending || t.decisions || (t.role === "lead" && children(t).some((c) => c.pending));
  const attention = input || t.facts?.block;
  const status = input
    ? "Needs input"
    : t.stale
      ? "Unavailable"
      : attention
        ? "Waiting"
        : hot
          ? "Active"
          : t.state === "error"
            ? "Error"
            : t.state === "idle"
              ? "Idle"
              : t.state;
  const statusLine =
    '<span class="clip">' +
    h(p && !attention ? (hot ? "Run" : "Last count") : status) +
    "</span>" +
    (p ? '<span class="ok digits">' + p.percent + "%</span>" : small(lastSeen(t.updated)));
  const title = '<span class="title" title="' + h(name(t)) + '">' + h(name(t)) + "</span>";
  return (
    '<div class="contact ' +
    ((inspecting || active) === t.id ? "selected" : "") +
    '">' +
    button(
      t.role === "cos" ? "chat" : "project",
      avatar(t) +
        title +
        (attention || hot ? '<span class="dot ' + (attention ? "wait" : "") + '"></span>' : ""),
      "person",
      t.id,
      'aria-label="' + (t.role === "cos" ? "Chat with " : "Project summary for ") + h(name(t)) + '"',
    ) +
    (t.role === "cos"
      ? ""
      : button(
          "project",
          line(statusLine) + (p ? meter(p.percent) : ""),
          "task " + (attention ? "warn" : ""),
          t.id,
          'aria-label="Summary for ' + h(name(t)) + '"',
        )) +
    "</div>"
  );
}
function navigation() {
  const all = board
    .filter((t) => t.role === "lead")
    .sort((a, b) => Number(isBusy(b)) - Number(isBusy(a)) || b.updated - a.updated);
  $("count").textContent = all.length;
  $("home").innerHTML = board
    .filter((r) => r.role === "cos")
    .map(lead)
    .join("");
  $("leads").innerHTML = all.map(lead).join("");
}
function flash(t) {
  const p = reported(t);
  const block = t.facts?.block;
  const label =
    t.pending || t.decisions
      ? "Needs your input"
      : block
        ? "Possible blocker"
        : p
          ? "Progress · " + p.percent + "%"
          : "Latest update";
  const info = t.decisions
    ? t.decisions + " open in BB · Needs you"
    : t.pending
      ? pendingText(t)
      : block || t.facts?.next || t.facts?.result || t.summary || t.title;
  return button(
    "project",
    line(
      '<b class="clip">' +
        h(name(t)) +
        "</b>" +
        spacer +
        '<span class="' +
        (block || t.pending || t.decisions ? "warn" : "ok") +
        '">' +
        label +
        "</span>",
    ) +
      (p ? meter(p.percent) : "") +
      '<small class="clamp">' +
      h(info) +
      "</small>",
    "item",
    t.id,
  );
}
function integrationItem(x) {
  const gh = !!x.number;
  const info = gh
    ? [
        x.draft ? "Draft" : x.decision?.replaceAll("_", " ") || "Review unknown",
        x.ci ? "CI " + x.ci : "CI unknown",
        x.labels?.find((l) => /dpr/i.test(l)) || "DPR unknown",
        x.labels?.find((l) => /\bqa\b/i.test(l)) || "QA unknown",
      ]
    : [x.status];
  const key = gh ? "#" + x.number : x.id;
  const title = "<b>" + h(key) + "</b> " + h(x.title);
  const badge = (label) => {
    const cls = /^(approved|ci success|done|released)$/i.test(label)
      ? "passed"
      : /^(changes requested|ci failure|ci error)$/i.test(label)
        ? "failed"
        : /\b(pending|required)\b/i.test(label)
          ? "waiting"
          : "";
    return '<span class="' + cls + '">' + h(label) + "</span>";
  };
  const body = title + '<div class="stats">' + info.map(badge).join("") + "</div>";
  return '<a class="item" href="' + h(x.url) + '">' + body + "</a>";
}
function rail() {
  const panel = $("activity");
  const keep = panel.scrollTop;
  const groups = [];
  function section(key, title, rows, draw, empty, expanded = true) {
    const opened = localStorage.getItem("panel." + key);
    const isOpen = opened === null ? expanded : opened === "true";
    groups.push(
      '<details data-panel="' +
        key +
        '" ' +
        (isOpen ? "open" : "") +
        "><summary>" +
        title +
        " " +
        small(rows.length) +
        "</summary>" +
        (rows.map(draw).join("") || small(empty)) +
        "</details>",
    );
  }
  const watched = board.filter((t) => t.role !== "cos" && (!t.stale || t.pending));
  const chief = board.find((t) => t.role === "cos");
  section(
    "blocked",
    "Needs attention",
    [
      ...(chief?.decisions || chief?.pending ? [chief] : []),
      ...watched.filter((t) => t.pending || t.facts?.block),
    ],
    flash,
    "No blockers reported.",
  );
  section(
    "runs",
    "Activity & runs",
    watched.filter((t) => t.active || reported(t)),
    flash,
    "No active threads or recent counts.",
  );
  if (extras.reports) {
    section(
      "reports",
      "Run history",
      extras.reports.data || [],
      reportItem,
      "No published reports.",
      false,
    );
    if (extras.reports.error) groups.push(small("Run history · Could not refresh"));
  }
  for (const [key, label] of [
    ["linear", "My Linear tickets"],
    ["github", "Pull requests"],
  ]) {
    const x = extras[key];
    if (!x) continue;
    section(key, label, x.data || [], integrationItem, x.error ? "Sync unavailable" : "No items", false);
    if (x.error) groups.push(small(label + " · Could not refresh"));
  }
  section(
    "latest",
    "Latest lead updates",
    watched.filter((t) => t.role === "lead" && t.summary),
    flash,
    "No updates yet.",
    false,
  );
  panel.innerHTML = groups.join("");
  panel.querySelectorAll("details").forEach(
    (d) =>
      (d.ontoggle = () => {
        if (d.isConnected) localStorage.setItem("panel." + d.dataset.panel, d.open);
      }),
  );
  panel.scrollTop = keep;
}
function reportItem(x) {
  return (
    '<div class="item"><b>' +
    h(x.name) +
    "</b><div>" +
    h(x.note) +
    "</div>" +
    small(x.source + " · " + stamp(x.at)) +
    "</div>"
  );
}
function detailsOf(t) {
  const p = reported(t);
  const parts = [line(small(t.address) + spacer + small(stamp(t.updated)))];
  if (p)
    parts.push(
      '<div class="fact"><b class="big ok">' +
        p.percent +
        "%</b>" +
        meter(p.percent) +
        small(p.count) +
        "<p>" +
        h(p.source) +
        "</p></div>",
    );
  if (t.stale) parts.push('<p class="warn">Latest read failed. Refresh to try again.</p>');
  const brief = briefs.get(t.id);
  const ai = brief && brief.source === t.summary ? brief.data : null;
  for (const [key, title, css] of [
    ["result", "Reported", "ok"],
    ["block", "Possible blocker", "warn"],
    ["next", "Next step", "blue"],
  ]) {
    if (t.facts?.[key])
      parts.push(
        '<div class="fact"><b class="' +
          css +
          '">' +
          title +
          "</b>" +
          h(ai?.[key] || t.facts[key]) +
          "</div>",
      );
  }
  if (t.summary)
    parts.push(
      "<details " +
        (parts.length === 1 ? "open" : "") +
        "><summary>Latest message · excerpt</summary><div>" +
        markup(t.summary) +
        "</div></details>",
    );
  parts.push(
    "<p>" +
      small((ai ? "On-device summary" : "Automatic extraction") + " · Verify against the conversation.") +
      "</p>",
  );
  if (active !== t.id) parts.push(button("chat", icon("chat") + "Open chat", "item", t.id));
  const reports = extras.reports?.data?.filter((x) => x.address === t.address);
  if (reports?.length) parts.push("<b>Run history</b>" + reports.map(reportItem).join(""));
  const threads = children(t);
  if (threads.length)
    parts.push(
      "<b>Project threads</b>" +
        threads
          .map((r) =>
            button(
              "chat",
              line('<span class="clip">' + h(name(r)) + "</span>" + spacer + small(r.state)),
              "item",
              r.id,
            ),
          )
          .join(""),
    );
  const links = referenced([t, ...threads]);
  if (links.length) parts.push("<b>Referenced work</b>" + links.map(integrationItem).join(""));
  return parts.join("");
}
function usageView(s) {
  const x = s.context,
    parts = [];
  if (x?.limit && Number.isFinite(x.used)) {
    const pct = Math.round((x.used * 100) / x.limit);
    parts.push(
      line("<b>Thread context</b>" + spacer + '<span class="big">' + pct + "%</span>") +
        meter(pct) +
        small(
          x.used.toLocaleString("en-US") +
            " / " +
            x.limit.toLocaleString("en-US") +
            " tokens" +
            (x.estimated ? " · estimated" : ""),
        ),
    );
    for (const v of x.categories || [])
      parts.push(line(h(v.label) + spacer + h(v.tokens.toLocaleString("en-US")), "item"));
  } else parts.push(small(x === undefined ? "Reading context…" : "No context snapshot reported."));
  parts.push("<p><b>Provider limits</b></p>");
  if (!s.usage) parts.push(small(s.usage === null ? "Limits unavailable" : "Reading limits…"));
  else
    for (const [pid, v] of Object.entries(s.usage)) {
      const n = s.settings?.providers.find((p) => p.id === pid)?.name || pid;
      if (v.status === "not_installed") continue;
      const rows = v.windows
        .filter((w) => Number.isFinite(w.usedPercent))
        .map(
          (w) =>
            line(h(w.label) + spacer + h(w.usedPercent) + "% used") +
            meter(w.usedPercent) +
            (w.resetsAt ? small("Resets " + stamp(w.resetsAt)) : ""),
        )
        .join("");
      parts.push(
        '<div class="fact"><b>' +
          h(n) +
          "</b>" +
          (rows ||
            small(v.status === "unauthenticated" ? "Usage not authenticated" : "No quota reported")) +
          "</div>",
      );
    }
  return parts.join("");
}
const effortName = (v) =>
  ({
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra High",
    ultracode: "Ultracode",
    max: "Max",
    minimal: "Minimal",
  })[v] || v;
function providers(s) {
  $("providers").innerHTML = s.settings.providers
    .map((p) =>
      button(
        "provider",
        emblem(p.id),
        "",
        p.id,
        'aria-label="' + h(p.name) + '" title="' + h(p.name) + '" aria-pressed="' + (browse === p.id) + '"',
      ),
    )
    .join("");
}
function models(s) {
  const list = s.catalog[browse];
  const same = s.settings.provider === browse;
  $("preview").textContent = same
    ? ""
    : "Browse only. This thread belongs to " +
      s.settings.providers.find((p) => p.id === s.settings.provider)?.name +
      ".";
  const q = $("query").value.trim().toLowerCase();
  const visible = list?.filter((m) => (m.id + " " + m.name).toLowerCase().includes(q));
  $("options").innerHTML =
    '<div class="heading">Model</div>' +
    (visible
      ?.map((m) =>
        button(
          "model",
          h(m.name) + spacer + (same && m.id === s.choice.model ? icon("check", 18) : ""),
          "",
          m.id,
          (!same ? "disabled " : "") + 'aria-pressed="' + (same && s.choice.model === m.id) + '"',
        ),
      )
      .join("") || small(!list ? "Reading models…" : "No matching models"));
  const selected = same ? list?.find((m) => m.id === s.choice.model) : null;
  $("reasoning").innerHTML = selected?.effort.length
    ? '<div class="heading">Reasoning</div><div id="efforts">' +
      selected.effort
        .map((v) =>
          button("effort", h(effortName(v)), "", v, 'aria-pressed="' + (s.choice.effort === v) + '"'),
        )
        .join("") +
      "</div>"
    : "";
  $("speed").innerHTML = selected?.tiers.includes("fast")
    ? button(
        "fast",
        icon("bolt") + "Fast mode" + spacer + '<span class="toggle"></span>',
        "",
        "",
        'role="switch" aria-checked="' +
          (s.choice.tier === "fast") +
          '" title="Faster responses may cost more"',
      )
    : "";
}
