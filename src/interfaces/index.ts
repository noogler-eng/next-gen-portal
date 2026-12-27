export interface CompanyConfig {
  name: string;
  type: "greenhouse" | "lever" | "ashby" | "workable" | "html";
  identifier?: string;
  url?: string;
}

export interface Job {
  id: string;
  company: string;
  title: string;
  url: string;
  location?: string;
  jobType?: string;
  isNew?: boolean;
  description?: string;
  workplace?: string;
  eligibility?: string;
  minYears?: number | null;
}

export interface Notes {
  repo: string;
  branch: string;
  topics: { area: string; title: string; path: string; overview: boolean }[];
}

export interface WatchItem {
  company: string;
  url: string;
  note: string;
}
