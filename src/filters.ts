// Edit these to change which roles reach the dashboard
export const MAX_MIN_YEARS = 3;

const TARGET_TITLE =
  /react[\s-]?native|forward[\s-]?deployed|\b(mobile|software|front[\s-]?end|back[\s-]?end|full[\s-]?stack|react|product|applications?)\b.*\b(engineer|developer)\b/i;
const EXCLUDE_TITLE =
  /\b(senior|sr|staff|lead|principal|director|manager|head|architect|intern|internship|III|IV|(engineer|developer)\s+3)\b/i;

const INDIA =
  /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|chennai)\b/i;
const WORLDWIDE = /\b(worldwide|anywhere(?!\s+in\s+(?!the\s+world))|global|everywhere|apac)\b/i;
const EUROPE =
  /\b(europe|european|emea|eu|uk|united kingdom|london|england|scotland|ireland|dublin|germany|berlin|munich|hamburg|france|paris|netherlands|amsterdam|spain|barcelona|madrid|portugal|lisbon|italy|poland|warsaw|sweden|stockholm|denmark|copenhagen|norway|finland|helsinki|estonia|tallinn|switzerland|zurich|austria|vienna|belgium|lithuania|romania|czech|prague)\b/i;
const REMOTE = /\b(remote|home[\s-]?based|anywhere|worldwide)\b/i;
const BARE_REMOTE = /^\s*(fully\s+|100%\s+)?remote\s*$/i;

export function isTargetTitle(title: string): boolean {
  return TARGET_TITLE.test(title) && !EXCLUDE_TITLE.test(title);
}

// Office and hybrid roles count only in India; everywhere else must be remote.
// null drops the role.
export function classifyLocation(
  location: string,
  workplace = "",
): string | null {
  if (INDIA.test(location)) return "India";
  if (/hybrid|on[\s-]?site/i.test(`${workplace} ${location}`)) return null;
  if (!/remote/i.test(workplace) && !REMOTE.test(location)) return null;
  if (WORLDWIDE.test(location)) return "Worldwide/APAC";
  if (EUROPE.test(location)) return "Europe/UK remote: check India";
  if (BARE_REMOTE.test(location)) return "Remote: check country";
  return null;
}

// Largest "N years" minimum mentioned next to experience, or null if none
export function minYearsRequired(description: string): number | null {
  const pattern =
    /(\d{1,2})\s*(?:\+|(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b([^.\n]{0,80})/gi;
  const found: number[] = [];
  for (const match of description.matchAll(pattern)) {
    if (/experience|building|developing|engineering|working/i.test(match[2])) {
      found.push(Number(match[1]));
    }
  }
  return found.length ? Math.max(...found) : null;
}

// Lower sorts first
export function rank(job: { title: string }): number {
  if (/react[\s-]?native|mobile/i.test(job.title)) return 0;
  if (/forward[\s-]?deployed/i.test(job.title)) return 1;
  if (/react|front[\s-]?end|full[\s-]?stack/i.test(job.title)) return 2;
  return 3;
}

export function regionOrder(job: { eligibility?: string }): number {
  const order = ["India", "Worldwide", "Remote", "Europe"];
  return order.findIndex((r) => job.eligibility?.startsWith(r));
}

// Companies often post one role once per country; show it as a single entry
export function mergeByTitle<
  T extends {
    company: string;
    title: string;
    location?: string;
    eligibility?: string;
  },
>(jobs: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const job of jobs) {
    const key = `${job.company}|${job.title}`.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), job]);
  }
  return [...groups.values()].map((group) => {
    group.sort((x, y) => regionOrder(x) - regionOrder(y));
    const places = [...new Set(group.map((j) => j.location ?? ""))];
    const shown = places.slice(0, 4).join("; ");
    const extra = places.length > 4 ? ` +${places.length - 4} more` : "";
    return { ...group[0], location: shown + extra };
  });
}

export function stripHtml(html: string): string {
  return html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/<\/(p|li|h\d)>/gi, "\n")
    .replace(/<[^>]*>|&nbsp;/g, " ");
}

// Job data comes from third-party sites, so escape it before writing pages
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeMd(text: string): string {
  return escapeHtml(text).replace(/[|[\]]/g, "\\$&").replace(/\s+/g, " ");
}

export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return "";
    return parsed.href.replace(/\(/g, "%28").replace(/\)/g, "%29");
  } catch {
    return "";
  }
}
