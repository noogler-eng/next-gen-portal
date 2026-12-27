import { Job, Notes } from "./interfaces";
import { escapeHtml, rank, safeUrl } from "./filters";

const ROLE_NAMES = ["React Native / Mobile", "Forward Deployed", "React / Full stack", "Other software"];

// Ordinary LinkedIn searches, opened in your own browser; nothing is scraped
const linkedin = (type: "people" | "content", words: string) =>
  `https://www.linkedin.com/search/results/${type}/?keywords=${encodeURIComponent(words)}${type === "content" ? "&sortBy=%22date_posted%22" : ""}`;

const LINKEDIN_SEARCHES: [string, string][] = [
  ["Posts: hiring React Native", linkedin("content", "hiring react native developer")],
  ["Posts: hiring Forward Deployed Engineer", linkedin("content", "hiring forward deployed engineer")],
  ["Posts: remote junior software engineer", linkedin("content", "hiring software engineer remote 1+ years")],
  ["Posts: hiring frontend developer", linkedin("content", "we are hiring frontend developer")],
  ["Posts: hiring backend developer", linkedin("content", "we are hiring backend developer")],
  ["Posts: hiring SWE in India", linkedin("content", "we are hiring software engineer India")],
  ["People: React Native engineers in India", linkedin("people", "react native engineer India")],
  ["People: Forward Deployed Engineers", linkedin("people", "forward deployed engineer")],
  ["People: tech recruiters in India", linkedin("people", "technical recruiter startup India")],
];

const AREA_NAMES: Record<string, string> = {
  "must-know": "Must know",
  dsa: "DSA",
  backend: "Backend",
  cloud: "Cloud and DevOps",
  ai: "AI and agents",
  mobile: "Mobile / React Native",
  projects: "Projects",
  engineering: "Engineering",
};

// Only titles and links are published; the notes stay in their own repository
function renderPrep(notes: Notes | null): string {
  if (!notes) return "";
  const link = (path: string, text: string) =>
    `<a href="${escapeHtml(safeUrl(`${notes.repo}/blob/${notes.branch}/${path}`))}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
  const areas = Object.keys(AREA_NAMES)
    .map((area) => {
      const topics = notes.topics.filter((t) => t.area === area);
      if (!topics.length) return "";
      return `<div class="panel"><h3>${AREA_NAMES[area]} <span class="mute">${topics.length}</span></h3>${topics
        .map((t) => link(t.path, t.overview ? "Overview" : t.title))
        .join("")}</div>`;
    })
    .join("");
  return `<section class="prep"><h2>Interview prep</h2><div class="mute">Opens your notes on GitHub. Sign in there if the repository is private.</div><div class="grid">${areas}</div></section>`;
}

export function renderDashboard(
  jobs: Job[],
  updated: string,
  notes: Notes | null = null,
): string {
  const data = jobs.map((j) => ({
    id: j.id,
    c: j.company,
    t: j.title,
    u: safeUrl(j.url),
    l: j.location ?? "",
    r: j.eligibility?.split(":")[0] ?? "",
    k: rank(j),
    y: j.minYears ?? null,
    n: Boolean(j.isNew),
    p: j.jobType === "Hiring post",
  }));
  // "<" is escaped so posting text can never close the script tag
  const json = JSON.stringify(data).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Career Portal</title>
<style>
:root{color-scheme:dark;--bg:#121110;--card:#1c1a18;--ink:#f5f5f4;--mute:#a8a29e;--line:#322e2a;--accent:#fb8146;--soft:#33211a;--shadow:none}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1040px;margin:0 auto;padding:28px 16px 48px}
h1{margin:0;font-size:26px;letter-spacing:-.02em}
a{color:inherit}
.mute{color:var(--mute);font-size:12.5px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:18px 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;box-shadow:var(--shadow)}
.stat b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 14px}
summary{cursor:pointer;font-weight:600}
details a{display:inline-block;margin:8px 6px 0 0;padding:4px 10px;border:1px solid var(--line);border-radius:999px;text-decoration:none;font-size:12.5px}
details a:hover{border-color:var(--accent);color:var(--accent)}
.bar{position:sticky;top:0;z-index:1;background:var(--bg);padding:12px 0 8px;border-bottom:1px solid var(--line);margin-bottom:12px}
.tabs,.filters{display:flex;flex-wrap:wrap;gap:8px}
.filters{margin-top:8px}
input,select,button{max-width:100%;font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:9px;padding:7px 11px}
#q{width:100%;padding:10px 14px;margin-bottom:8px}
.filters select{flex:1 1 170px}
button{cursor:pointer}
button:hover{border-color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
[aria-pressed="true"]{border-color:var(--accent);background:var(--soft);color:var(--accent);font-weight:600}
#count{margin:0 0 8px}
.job{display:flex;flex-wrap:wrap;gap:12px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:10px;box-shadow:var(--shadow)}
.job:hover{border-color:var(--accent)}
.job.applied{opacity:.55}
.avatar{width:40px;height:40px;flex:none;border-radius:10px;background:var(--soft);color:var(--accent);display:grid;place-items:center;font-weight:700;font-size:17px}
.info{flex:1 1 300px;min-width:0;overflow-wrap:anywhere}
.title{font-size:15px;font-weight:600}
.company{color:var(--mute);font-size:13px}
.tag{display:inline-block;background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:1px 9px;margin:6px 5px 0 0;font-size:12px;color:var(--mute)}
.new{background:var(--soft);border-color:transparent;color:var(--accent);font-weight:700}
.actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.actions button,.people{font-size:12.5px;padding:5px 10px}
.people{color:var(--mute)}
a.apply{background:var(--accent);color:#fff;text-decoration:none;border-radius:9px;padding:7px 16px;font-weight:600}
.empty{text-align:center;color:var(--mute);padding:48px 0}
#more{display:block;margin:16px auto}
h2{font-size:17px;margin:22px 0 4px}
.prep details{margin-top:8px}
.group{margin-bottom:8px}
.group summary{display:flex;align-items:center;gap:12px}
.group summary .name{flex:1;min-width:0;overflow-wrap:anywhere}
.group summary .tag{margin:0}
.group summary::after{content:"\\25BE";color:var(--mute)}
.group[open] summary{margin-bottom:10px}
.group[open] summary::after{content:"\\25B4"}
.group .job{background:var(--bg)}
.avatar{width:32px;height:32px;font-size:14px}
main{max-width:1080px}
#nav{display:flex;gap:4px;margin:18px 0 4px;border-bottom:1px solid var(--line)}
#nav button{background:none;border:0;border-bottom:2px solid transparent;border-radius:0;padding:10px 14px;color:var(--mute);font-weight:600}
#nav button[aria-pressed="true"]{border-bottom-color:var(--accent);color:var(--ink);background:none}
.stats{grid-template-columns:repeat(4,1fr);margin:14px 0}
.stat{padding:10px 14px}
.stat b{font-size:20px}
@media (max-width:560px){.stats{grid-template-columns:repeat(2,1fr)}}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-top:12px}
.panel h2,.panel h3{margin:0 0 6px;font-size:15px}
.panel a{display:block;padding:5px 0;text-decoration:none;border-top:1px solid var(--line)}
.panel a:hover{color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;margin-top:4px}
.grid .panel{max-height:320px;overflow:auto}
.group .name strong,.group .name .mute{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.group summary{list-style:none}
.group summary::-webkit-details-marker{display:none}
.group:hover{border-color:var(--accent)}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<h1>Career Portal</h1>
<div class="mute">Updated ${escapeHtml(updated)}. India (office or remote) and remote roles elsewhere. Confirm eligibility and experience on each posting.</div>
<nav id="nav">
<button data-view="jobs" aria-pressed="true">Jobs</button>
<button data-view="prep" aria-pressed="false">Interview prep</button>
<button data-view="linkedin" aria-pressed="false">LinkedIn</button>
</nav>
<section data-panel="jobs">
<div class="stats">
<div class="stat"><b>${data.length}</b><span class="mute">Openings</span></div>
<div class="stat"><b>${new Set(data.map((j) => j.c)).size}</b><span class="mute">Companies</span></div>
<div class="stat"><b>${data.filter((j) => j.r === "India").length}</b><span class="mute">In India</span></div>
<div class="stat"><b>${data.filter((j) => j.n).length}</b><span class="mute">New today</span></div>
</div>
<div class="bar">
<input id="q" type="search" placeholder="Search company, title or location" aria-label="Search">
<div class="tabs" id="tabs">
<button data-show="" aria-pressed="true">All</button>
<button data-show="new" aria-pressed="false">New today</button>
<button data-show="posts" aria-pressed="false">Hiring posts</button>
<button data-show="saved" aria-pressed="false">Saved</button>
<button data-show="applied" aria-pressed="false">Applied</button>
</div>
<div class="filters">
<select id="company" aria-label="Company"><option value="">All companies</option></select>
<select id="region" aria-label="Region"><option value="">All regions</option><option value="India">India</option><option value="Worldwide/APAC">Worldwide / APAC</option><option value="Europe/UK remote">Europe / UK remote</option><option value="Remote">Remote, country unstated</option></select>
<select id="role" aria-label="Role"><option value="">All roles</option>${ROLE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join("")}</select>
<select id="years" aria-label="Experience"><option value="">Any experience</option><option value="1">Up to 1 year or unstated</option><option value="2">Up to 2 years or unstated</option><option value="3">Up to 3 years or unstated</option></select>
<button id="reset">Clear filters</button>
</div>
</div>
<p class="mute" id="count" aria-live="polite"></p>
<div id="list"></div>
<button id="more">Show more companies</button>
</section>
<section data-panel="linkedin" hidden>
<div class="panel"><h2>Hiring posts and people</h2><div class="mute">Each opens a LinkedIn search in a new tab.</div>
${LINKEDIN_SEARCHES.map(([label, url]) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join("")}
</div>
</section>
<section data-panel="prep" hidden>${renderPrep(notes)}</section>
</main>
<script id="data" type="application/json">${json}</script>
<script>
const jobs = JSON.parse(document.getElementById("data").textContent);
const $ = (id) => document.getElementById(id);
function load(key) { try { return new Set(JSON.parse(localStorage.getItem(key)) || []); } catch { return new Set(); } }
const marks = { saved: load("saved"), applied: load("applied") };
const PAGE = 40;
const opened = new Set();
let limit = PAGE;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function card(j) {
  const row = el("div", "job" + (marks.applied.has(j.id) ? " applied" : ""));
  const info = el("div", "info");
  info.append(el("div", "title", j.t));
  if (j.n) info.append(el("span", "tag new", "NEW"));
  info.append(el("span", "tag", j.l), el("span", "tag", j.r), el("span", "tag", j.y === null ? "Years not stated" : j.y + "+ yrs"));
  const actions = el("div", "actions");
  for (const [key, label] of [["saved", "Save"], ["applied", "Applied"]]) {
    const on = marks[key].has(j.id);
    const button = el("button", "", label);
    button.setAttribute("aria-pressed", String(on));
    button.onclick = () => {
      on ? marks[key].delete(j.id) : marks[key].add(j.id);
      localStorage.setItem(key, JSON.stringify([...marks[key]]));
      render();
    };
    actions.append(button);
  }
  const people = el("a", "people", "Find people");
  people.href = "https://www.linkedin.com/search/results/people/?keywords=" + encodeURIComponent(j.c + " engineering recruiter");
  const link = el("a", "apply", "Apply \u2192");
  link.href = j.u;
  for (const a of [people, link]) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
  actions.append(people, link);
  row.append(info, actions);
  return row;
}

function group(name, list) {
  const box = el("details", "group");
  box.open = opened.has(name);
  const head = el("summary");
  const fresh = list.filter((j) => j.n).length;
  const label = el("span", "name");
  const places = [...new Set(list.map((j) => j.r))].join(", ");
  label.append(el("strong", "", name), el("span", "mute", list[0].t + " \u00b7 " + places));
  const avatar = el("span", "avatar", name.charAt(0).toUpperCase());
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  avatar.style.background = "hsl(" + hue + " 45% 20%)";
  avatar.style.color = "hsl(" + hue + " 85% 75%)";
  head.append(avatar, label);
  if (fresh) head.append(el("span", "tag new", fresh + " new"));
  head.append(el("span", "tag", list.length + (list.length === 1 ? " role" : " roles")));
  box.append(head);
  // Cards are built only when a company is opened, which keeps the page light
  const fill = () => { if (box.open && box.children.length === 1) box.append(...list.map(card)); };
  box.addEventListener("toggle", () => { box.open ? opened.add(name) : opened.delete(name); fill(); });
  fill();
  return box;
}

const counts = new Map();
for (const j of jobs) counts.set(j.c, (counts.get(j.c) || 0) + 1);
for (const name of [...counts.keys()].sort((a, b) => a.localeCompare(b))) {
  const option = el("option", "", name + " (" + counts.get(name) + ")");
  option.value = name;
  $("company").append(option);
}

let show = "";

function render() {
  const q = $("q").value.trim().toLowerCase();
  const region = $("region").value, role = $("role").value, years = $("years").value, company = $("company").value;
  const found = jobs.filter((j) =>
    (!q || (j.c + " " + j.t + " " + j.l).toLowerCase().includes(q)) &&
    (!region || j.r === region) &&
    (!company || j.c === company) &&
    (role === "" || j.k === Number(role)) &&
    (!years || j.y === null || j.y <= Number(years)) &&
    (!show || (show === "new" ? j.n : show === "posts" ? j.p : marks[show].has(j.id))));
  const groups = new Map();
  for (const j of found) {
    if (!groups.has(j.c)) groups.set(j.c, []);
    groups.get(j.c).push(j);
  }
  if (company) opened.add(company);
  $("count").textContent = found.length + " openings at " + groups.size + " companies";
  $("list").replaceChildren(...[...groups].slice(0, limit).map(([name, list]) => group(name, list)));
  if (!found.length) $("list").append(el("div", "empty", "No openings match these filters."));
  $("more").hidden = groups.size <= limit;
}

const FIELDS = ["q", "company", "region", "role", "years"];
for (const id of FIELDS) $(id).addEventListener("input", () => { limit = PAGE; render(); });
function setTab(value) {
  show = value;
  for (const b of $("tabs").children) b.setAttribute("aria-pressed", String(b.dataset.show === value));
  limit = PAGE;
  render();
}
for (const b of $("tabs").children) b.onclick = () => setTab(b.dataset.show);
$("reset").onclick = () => { for (const id of FIELDS) $(id).value = ""; setTab(""); };
for (const b of $("nav").children) b.onclick = () => {
  for (const other of $("nav").children) other.setAttribute("aria-pressed", String(other === b));
  for (const panel of document.querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== b.dataset.view;
};
$("more").onclick = () => { limit += PAGE; render(); };
render();
</script>
</body>
</html>`;
}
