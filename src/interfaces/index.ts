export interface CompanyConfig {
  name: string;
  type: "greenhouse" | "lever" | "ashby" | "html";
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
  eligibility?: string;
  minYears?: number | null;
}

export interface WatchItem {
  company: string;
  url: string;
  note: string;
}
