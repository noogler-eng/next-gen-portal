import * as fs from "fs";
import * as path from "path";
import * as cheerio from "cheerio";
import { CompanyConfig, Job, WatchItem } from "./interfaces";
import {
  MAX_MIN_YEARS,
  classifyLocation,
  escapeHtml,
  escapeMd,
  isTargetTitle,
  minYearsRequired,
  rank,
  safeUrl,
  stripHtml,
} from "./filters";

const ROOT_DIR = process.cwd();
const COMPANIES_PATH = path.join(ROOT_DIR, "data", "companies.json");
const SEEN_JOBS_PATH = path.join(ROOT_DIR, "data", "seen-jobs.json");
const README_PATH = path.join(ROOT_DIR, "README.md");
const HTML_PATH = path.join(ROOT_DIR, "index.html");
const WATCHLIST_PATH = path.join(ROOT_DIR, "data", "watchlist.json");
const failedBoards: string[] = [];

// Helper: Resolve relative URLs
function resolveUrl(baseUrl: string, relativeUrl: string): string {
  if (relativeUrl.startsWith("http")) return relativeUrl;
  try {
    const base = new URL(baseUrl);
    return `${base.origin}${relativeUrl.startsWith("/") ? "" : "/"}${relativeUrl}`;
  } catch {
    return baseUrl;
  }
}

async function getJson<T>(company: string, url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    console.error(`Error fetching ${company}:`, e);
    failedBoards.push(company);
    return null;
  }
}

// 1. Greenhouse API Scraper
async function fetchGreenhouseJobs(
  company: string,
  identifier: string,
): Promise<Job[]> {
  const data = await getJson<{ jobs: any[] }>(
    company,
    `https://boards-api.greenhouse.io/v1/boards/${identifier}/jobs?content=true`,
  );
  return (data?.jobs ?? []).map((j: any) => ({
    id: `gh-${identifier}-${j.id}`,
    company,
    title: j.title,
    url: j.absolute_url,
    location: j.location?.name || "Unspecified",
    jobType: "Full-time",
    description: stripHtml(j.content || ""),
  }));
}

// 2. Lever API Scraper
async function fetchLeverJobs(
  company: string,
  identifier: string,
): Promise<Job[]> {
  const postings = await getJson<any[]>(
    company,
    `https://api.lever.co/v0/postings/${identifier}?mode=json`,
  );
  return (postings ?? []).map((p: any) => ({
    id: `lever-${identifier}-${p.id}`,
    company,
    title: p.text,
    url: p.hostedUrl,
    location:
      p.categories?.allLocations?.join(", ") ||
      p.categories?.location ||
      "Unspecified",
    jobType: p.categories?.commitment || "Full-time",
    description: [
      p.descriptionPlain,
      ...(p.lists ?? []).map((l: any) => stripHtml(l.content || "")),
    ].join(" "),
  }));
}

// 2b. Ashby API Scraper
async function fetchAshbyJobs(
  company: string,
  identifier: string,
): Promise<Job[]> {
  const data = await getJson<{ jobs: any[] }>(
    company,
    `https://api.ashbyhq.com/posting-api/job-board/${identifier}`,
  );
  return (data?.jobs ?? [])
    .filter((j: any) => j.isListed !== false)
    .map((j: any) => ({
      id: `ashby-${identifier}-${j.id}`,
      company,
      title: j.title,
      url: j.jobUrl,
      location: [
        j.location,
        ...(j.secondaryLocations ?? []).map((l: any) => l.location),
      ]
        .filter(Boolean)
        .join(", "),
      jobType: j.workplaceType || (j.isRemote ? "Remote" : "Full-time"),
      description: j.descriptionPlain || "",
    }));
}

// 3. HTML Scraper: only counts links that look like an individual job posting
const POSTING_URL = /\/(jobs?|careers?|positions?|openings?|postings?)\/[^/?#]{3,}/i;

async function fetchHtmlJobs(company: string, url: string): Promise<Job[]> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Compatible; JobCrawlerBot/1.0)",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const $ = cheerio.load(await res.text());
    const jobs = new Map<string, Job>();

    $("a[href]").each((_, el) => {
      const heading = $(el).find("h2, h3, h4").first().text();
      const title = (heading || $(el).text()).replace(/\s+/g, " ").trim();
      const jobUrl = resolveUrl(url, $(el).attr("href")!);
      if (title.length > 100 || !POSTING_URL.test(jobUrl)) return;

      const context = $(el).parent().text();
      let location = "Unspecified";
      if (/india/i.test(context)) location = "India";
      else if (/remote/i.test(context)) location = "Remote";

      jobs.set(jobUrl, {
        id: `html-${jobUrl}`,
        company,
        title,
        url: jobUrl,
        location,
        jobType: "Full-time",
      });
    });

    return [...jobs.values()];
  } catch (e) {
    console.error(`Error scraping ${company}:`, e);
    failedBoards.push(company);
    return [];
  }
}

function experienceLabel(job: Job): string {
  return job.minYears == null ? "Years not stated" : `${job.minYears}+ yrs`;
}

async function run() {
  if (!fs.existsSync(COMPANIES_PATH)) {
    console.error("companies.json missing!");
    process.exit(1);
  }

  const companies: CompanyConfig[] = JSON.parse(
    fs.readFileSync(COMPANIES_PATH, "utf-8"),
  );

  // Safely load previously seen job IDs
  let seenJobIds: string[] = [];
  if (fs.existsSync(SEEN_JOBS_PATH)) {
    try {
      const fileContent = fs.readFileSync(SEEN_JOBS_PATH, "utf-8").trim();
      if (fileContent) seenJobIds = JSON.parse(fileContent);
    } catch {
      seenJobIds = [];
    }
  }

  let allJobs: Job[] = [];

  for (const c of companies) {
    console.log(`Checking ${c.name} (${c.type})...`);
    if (c.type === "greenhouse" && c.identifier) {
      allJobs.push(...(await fetchGreenhouseJobs(c.name, c.identifier)));
    } else if (c.type === "ashby" && c.identifier) {
      allJobs.push(...(await fetchAshbyJobs(c.name, c.identifier)));
    } else if (c.type === "lever" && c.identifier) {
      allJobs.push(...(await fetchLeverJobs(c.name, c.identifier)));
    } else if (c.type === "html" && c.url) {
      allJobs.push(...(await fetchHtmlJobs(c.name, c.url)));
    }
  }

  // Nothing fetched at all usually means a network problem: keep the old dashboard
  if (allJobs.length === 0) {
    console.error("No jobs fetched from any board; leaving files unchanged.");
    process.exit(1);
  }

  const matched: Job[] = [];
  for (const job of allJobs) {
    if (!isTargetTitle(job.title) || !safeUrl(job.url)) continue;
    const eligibility = classifyLocation(job.location ?? "");
    if (!eligibility) continue;
    const minYears = minYearsRequired(job.description ?? "");
    if (minYears !== null && minYears > MAX_MIN_YEARS) continue;
    matched.push({ ...job, eligibility, minYears });
  }

  const uniqueJobs = Array.from(
    new Map(matched.map((j) => [j.id, j])).values(),
  ).sort((x, y) => rank(x) - rank(y) || x.company.localeCompare(y.company));

  const watchlist: WatchItem[] = fs.existsSync(WATCHLIST_PATH)
    ? JSON.parse(fs.readFileSync(WATCHLIST_PATH, "utf-8"))
    : [];

  const currentJobIds: string[] = [];
  const processedJobs: Job[] = uniqueJobs.map((job) => {
    currentJobIds.push(job.id);
    const isNew = !seenJobIds.includes(job.id);
    return { ...job, isNew };
  });

  fs.writeFileSync(
    SEEN_JOBS_PATH,
    JSON.stringify(currentJobIds, null, 2),
    "utf-8",
  );

  // 1. Build README.md Dashboard
  let md = `# 🎯 Personal Automated Career Portal\n\n`;
  md += `> Live aggregator powered by GitHub Actions, TypeScript, ATS APIs, YC & Paginated Scrapers.\n\n`;
  md += `**Last Checked:** \`${new Date().toUTCString()}\`  \n`;
  md += `**Active Positions Found:** \`${processedJobs.length}\`\n\n`;
  md += `---\n\n`;
  md += `Filtered for React Native, software and forward deployed roles that are in India or open remotely, asking for at most ${MAX_MIN_YEARS} years. "Experience" is read automatically from the posting, so confirm it there.\n\n`;
  md += `| Status | Company | Role / Title | Location | Eligibility | Experience | Direct Apply |\n`;
  md += `| :---: | :--- | :--- | :--- | :---: | :---: | :---: |\n`;

  if (processedJobs.length === 0) {
    md += `| — | No matching roles found at this moment. Check back tomorrow! | — | — | — | — | — |\n`;
  } else {
    for (const job of processedJobs) {
      const badge = job.isNew ? "🔥 **NEW**" : "✅ Active";
      md += `| ${badge} | **${escapeMd(job.company)}** | ${escapeMd(job.title)} | ${escapeMd(job.location ?? "")} | ${job.eligibility} | ${experienceLabel(job)} | [Apply](${safeUrl(job.url)}) |\n`;
    }
  }

  if (watchlist.length) {
    md += `\n## Check by hand\n\n`;
    for (const w of watchlist) {
      md += `- [${escapeMd(w.company)}](${safeUrl(w.url)}): ${escapeMd(w.note)}\n`;
    }
  }
  if (failedBoards.length) {
    md += `\n> Could not read: ${failedBoards.map(escapeMd).join(", ")}\n`;
  }

  md += `\n\n---  \n*Maintained automatically via automated background workflows.*`;
  fs.writeFileSync(README_PATH, md, "utf-8");
  console.log(
    `README updated successfully with ${processedJobs.length} roles.`,
  );

  // 2. Build Y Combinator ("Work at a Startup") Styled index.html Dashboard
  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Startup Job Board | YC-Style Career Portal</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style> body { font-family: 'Inter', sans-serif; } </style>
</head>
<body class="bg-[#f6f6ef] text-[#222222] min-h-screen antialiased">
  
  <div class="bg-[#f16529] h-1.5 w-full"></div>

  <div class="max-w-6xl mx-auto px-4 py-8">
    
    <header class="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-stone-200 pb-6 mb-6 gap-4">
      <div class="flex items-center gap-3">
        <div class="bg-[#f16529] text-white font-bold px-3 py-2 rounded text-lg tracking-wider shadow-sm">YC</div>
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-stone-900">Startup Job Board</h1>
          <p class="text-stone-500 text-xs mt-0.5">Aggregated roles across top startups, YC companies & tech firms</p>
        </div>
      </div>
      <div class="flex items-center gap-3 text-xs text-stone-600 bg-white border border-stone-200 px-3 py-2 rounded-lg shadow-sm">
        <div>Openings: <span class="font-bold text-stone-900">${processedJobs.length}</span></div>
        <div class="w-px h-3 bg-stone-200"></div>
        <div>Updated: <span class="font-mono text-stone-500">${new Date().toISOString().replace("T", " ").substring(0, 16)} UTC</span></div>
      </div>
    </header>

    <div class="mb-6">
      <div class="relative">
        <span class="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-stone-400">🔍</span>
        <input type="text" id="searchInput" placeholder="Search by company name, role title, or location..." 
          class="w-full bg-white border border-stone-300 rounded-lg pl-10 pr-4 py-2.5 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:border-[#f16529] focus:ring-1 focus:ring-[#f16529] shadow-sm transition-all">
      </div>
    </div>

    <div class="bg-white border border-stone-200 rounded-xl overflow-hidden shadow-sm">
      <div class="divide-y divide-stone-100" id="jobList">
        ${
          processedJobs.length === 0
            ? `
          <div class="py-16 text-center text-stone-400 text-sm">
            No matching openings found at this moment. Check back tomorrow!
          </div>
        `
            : processedJobs
                .map(
                  (job) => `
          <div class="p-4 sm:p-5 hover:bg-stone-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 job-card">
            
            <div class="space-y-1.5 flex-1 min-w-0">
              <div class="flex items-center gap-2.5 flex-wrap">
                <span class="font-semibold text-stone-900 text-base tracking-tight company-name">${escapeHtml(job.company)}</span>
                ${job.isNew ? '<span class="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-orange-50 text-[#f16529] border border-orange-200">NEW</span>' : ""}
              </div>
              <div class="text-sm font-medium text-stone-700 job-title">${escapeHtml(job.title)}</div>
              <div class="flex items-center gap-3 text-xs text-stone-500">
                <span class="bg-stone-100 px-2 py-0.5 rounded text-stone-600 font-medium location-text">📍 ${escapeHtml(job.location ?? "")}</span>
                <span class="bg-stone-100 px-2 py-0.5 rounded text-stone-600 font-medium">${escapeHtml(job.jobType ?? "")}</span>
                <span class="bg-stone-100 px-2 py-0.5 rounded text-stone-600 font-medium">${job.eligibility}</span>
                <span class="bg-stone-100 px-2 py-0.5 rounded text-stone-600 font-medium">${experienceLabel(job)}</span>
              </div>
            </div>

            <div class="flex items-center gap-3 self-end sm:self-center shrink-0">
              <a href="${escapeHtml(safeUrl(job.url))}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs font-semibold bg-[#f16529] hover:bg-[#e0561d] text-white transition-colors shadow-sm">
                Apply &rarr;
              </a>
            </div>

          </div>
        `,
                )
                .join("")
        }
      </div>
    </div>

    <footer class="mt-10 text-center text-xs text-stone-400">
      Automated Startup Job Portal &bull; India & remote roles, early career
    </footer>

  </div>

  <script>
    const searchInput = document.getElementById('searchInput');
    const jobCards = document.querySelectorAll('.job-card');

    searchInput.addEventListener('input', (e) => {
      const term = e.target.value.toLowerCase();
      jobCards.forEach(card => {
        const company = card.querySelector('.company-name').textContent.toLowerCase();
        const title = card.querySelector('.job-title').textContent.toLowerCase();
        const location = card.querySelector('.location-text').textContent.toLowerCase();
        if (company.includes(term) || title.includes(term) || location.includes(term)) {
          card.style.display = '';
        } else {
          card.style.display = 'none';
        }
      });
    });
  </script>
</body>
</html>`;

  fs.writeFileSync(HTML_PATH, htmlContent, "utf-8");
  console.log(
    "Successfully generated index.html.",
  );
}

run();
