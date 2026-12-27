// Hiring posts from Hacker News' monthly "Who is hiring?" thread (public API)
import { classifyLocation, stripHtml } from "./filters";
import { Job } from "./interfaces";

const API = "https://hn.algolia.com/api/v1";
const ROLES =
  /react[\s-]?native|forward[\s-]?deployed|front[\s-]?end|back[\s-]?end|full[\s-]?stack|software (engineer|developer)|\bSWE\b/i;

const SENIOR = /\b(senior|sr|staff|lead|principal|head|founding)\b/i;
const JUNIOR = /\b(junior|graduate|new grad|entry|all levels|mid)\b/i;

export async function fetchHiringPosts(
  get: <T>(label: string, url: string) => Promise<T | null>,
): Promise<Job[]> {
  const stories = await get<{ hits: any[] }>(
    "Hacker News",
    `${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=10`,
  );
  const thread = stories?.hits.find((h) => /who is hiring/i.test(h.title));
  if (!thread) return [];
  const item = await get<{ children: any[] }>(
    "Hacker News",
    `${API}/items/${thread.objectID}`,
  );

  const jobs: Job[] = [];
  for (const post of item?.children ?? []) {
    if (!post.text) continue;
    const text = stripHtml(post.text.replace(/<p>/g, "\n"))
      .replace(/&#x27;/g, "'")
      .replace(/&#x2F;/g, "/");
    // By convention the first line is "Company | Role | Location | ..."
    const headline = text.trim().split("\n")[0];
    const [company, ...rest] = headline.split("|").map((p) => p.trim());
    if (!rest.length || !ROLES.test(text)) continue;
    if (!classifyLocation(rest.join(", "))) continue;
    // Skip posts advertising only senior roles
    if (SENIOR.test(headline) && !JUNIOR.test(headline)) continue;
    jobs.push({
      id: `hn-${post.id}`,
      company: company.slice(0, 60),
      title: rest.join(" | ").slice(0, 140),
      url: `https://news.ycombinator.com/item?id=${post.id}`,
      location: rest.join(", ").slice(0, 120),
      jobType: "Hiring post",
      description: text,
    });
  }
  return jobs;
}
