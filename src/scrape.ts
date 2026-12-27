import * as fs from "fs";
import * as path from "path";
import * as cheerio from "cheerio";
import { CompanyConfig, Job, Notes, WatchItem } from "./interfaces";
import {
  MAX_MIN_YEARS,
  classifyLocation,
  escapeMd,
  isTargetTitle,
  minYearsRequired,
  mergeByTitle,
  rank,
  regionOrder,
  safeUrl,
  stripHtml,
} from "./filters";
import { renderDashboard } from "./dashboard";
import { fetchHiringPosts } from "./posts";

const ROOT_DIR = process.cwd();
const COMPANIES_PATH = path.join(ROOT_DIR, "data", "companies.json");
const SEEN_JOBS_PATH = path.join(ROOT_DIR, "data", "seen-jobs.json");
const README_PATH = path.join(ROOT_DIR, "README.md");
const HTML_PATH = path.join(ROOT_DIR, "index.html");
const WATCHLIST_PATH = path.join(ROOT_DIR, "data", "watchlist.json");
const failedBoards: string[] = [];
const NOTES_PATH = path.join(ROOT_DIR, "data", "notes.json");
const PARALLEL = 10;
const ATTEMPTS = 3;
const MAX_FAILED_SHARE = 0.3;
const LAST_JOBS_PATH = path.join(ROOT_DIR, "data", "jobs.json");
const README_ROWS = 200;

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
  for (let attempt = 1; ; attempt++) {
    let retry = true;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return (await res.json()) as T;
      // A missing board stays missing; only rate limits and server errors pass
      retry = res.status === 429 || res.status >= 500;
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (!retry || attempt === ATTEMPTS) {
        console.error(`Error fetching ${company}:`, (e as Error).message);
        failedBoards.push(company);
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 5_000));
    }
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
    workplace: p.workplaceType,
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
      workplace: j.workplaceType || (j.isRemote ? "Remote" : ""),
      description: j.descriptionPlain || "",
    }));
}

// 2c. Workable API Scraper
async function fetchWorkableJobs(
  company: string,
  identifier: string,
): Promise<Job[]> {
  const data = await getJson<{ jobs: any[] }>(
    company,
    `https://apply.workable.com/api/v1/widget/accounts/${identifier}?details=true`,
  );
  return (data?.jobs ?? []).map((j: any) => ({
    id: `workable-${identifier}-${j.shortcode}`,
    company,
    title: j.title,
    url: j.url,
    location: [j.city, j.country].filter(Boolean).join(", ") || "Unspecified",
    jobType: j.employment_type || "Full-time",
    workplace: j.telecommuting ? "Remote" : "",
    description: stripHtml(j.description || ""),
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

  const allJobs: Job[] = [];
  const queue = [...companies];
  let fetched = 0;

  async function worker() {
    for (let c = queue.shift(); c; c = queue.shift()) {
      let jobs: Job[] = [];
      if (c.type === "greenhouse" && c.identifier) {
        jobs = await fetchGreenhouseJobs(c.name, c.identifier);
      } else if (c.type === "ashby" && c.identifier) {
        jobs = await fetchAshbyJobs(c.name, c.identifier);
      } else if (c.type === "workable" && c.identifier) {
        jobs = await fetchWorkableJobs(c.name, c.identifier);
      } else if (c.type === "lever" && c.identifier) {
        jobs = await fetchLeverJobs(c.name, c.identifier);
      } else if (c.type === "html" && c.url) {
        jobs = await fetchHtmlJobs(c.name, c.url);
      }
      fetched += jobs.length;
      // Drop other titles right away so thousands of descriptions aren't kept
      allJobs.push(...jobs.filter((j) => isTargetTitle(j.title)));
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  allJobs.push(
    ...(await fetchHiringPosts(getJson)),
  );

  // Many failures at once means the run can't be trusted
  if (failedBoards.length > companies.length * MAX_FAILED_SHARE) {
    console.error(`${failedBoards.length} boards failed; leaving files unchanged.`);
    process.exit(1);
  }

  // Nothing fetched at all usually means a network problem: keep the old dashboard
  if (fetched === 0) {
    console.error("No jobs fetched from any board; leaving files unchanged.");
    process.exit(1);
  }

  const matched: Job[] = [];
  for (const job of allJobs) {
    if (!safeUrl(job.url)) continue;
    const eligibility = classifyLocation(job.location ?? "", job.workplace);
    if (!eligibility) continue;
    const minYears = minYearsRequired(job.description ?? "");
    if (minYears !== null && minYears > MAX_MIN_YEARS) continue;
    matched.push({ ...job, eligibility, minYears, description: undefined });
  }

  // A board that failed today keeps the roles it had last time
  if (fs.existsSync(LAST_JOBS_PATH)) {
    const last: Job[] = JSON.parse(fs.readFileSync(LAST_JOBS_PATH, "utf-8"));
    matched.push(...last.filter((j) => failedBoards.includes(j.company)));
  }

  const uniqueJobs = mergeByTitle(matched).sort(
    (x, y) =>
      rank(x) - rank(y) ||
      regionOrder(x) - regionOrder(y) ||
      (x.minYears ?? 2) - (y.minYears ?? 2) ||
      x.company.localeCompare(y.company),
  );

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

  fs.writeFileSync(LAST_JOBS_PATH, JSON.stringify(processedJobs), "utf-8");

  // 1. Build README.md Dashboard
  let md = `# 🎯 Personal Automated Career Portal\n\n`;
  md += `> Live aggregator powered by GitHub Actions, TypeScript, ATS APIs, YC & Paginated Scrapers.\n\n`;
  md += `**Last Checked:** \`${new Date().toUTCString()}\`  \n`;
  md += `**Active Positions Found:** \`${processedJobs.length}\`\n\n`;
  md += `---\n\n`;
  md += `Filtered for React Native, software and forward deployed roles in India (office or remote) or remote elsewhere, asking for at most ${MAX_MIN_YEARS} years. "Experience" is read automatically from the posting, so confirm it there.\n\n`;
  md += `| Status | Company | Role / Title | Location | Eligibility | Experience | Direct Apply |\n`;
  md += `| :---: | :--- | :--- | :--- | :---: | :---: | :---: |\n`;

  if (processedJobs.length === 0) {
    md += `| — | No matching roles found at this moment. Check back tomorrow! | — | — | — | — | — |\n`;
  } else {
    for (const job of processedJobs.slice(0, README_ROWS)) {
      const badge = job.isNew ? "🔥 **NEW**" : "✅ Active";
      md += `| ${badge} | **${escapeMd(job.company)}** | ${escapeMd(job.title)} | ${escapeMd(job.location ?? "")} | ${job.eligibility} | ${experienceLabel(job)} | [Apply](${safeUrl(job.url)}) |\n`;
    }
  }

  if (processedJobs.length > README_ROWS) {
    md += `\nShowing the first ${README_ROWS}. Open \`index.html\` to filter all ${processedJobs.length}.\n`;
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

  // 2. Build the filterable index.html dashboard
  const htmlContent = renderDashboard(
    processedJobs,
    new Date().toUTCString(),
    fs.existsSync(NOTES_PATH)
      ? (JSON.parse(fs.readFileSync(NOTES_PATH, "utf-8")) as Notes)
      : null,
  );

  fs.writeFileSync(HTML_PATH, htmlContent, "utf-8");
  console.log(
    "Successfully generated index.html.",
  );
}

run();
