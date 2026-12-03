// Sales pipeline types and small helpers. Pure: safe for client components.
import { STAGES, type Stage } from "./stages";

export { STAGES, type Stage };

export const CHANNELS = ["email", "instagram", "visit", "call", "whatsapp", "other"] as const;
export type Channel = (typeof CHANNELS)[number];

export const OUTCOMES = ["no_reply", "opened_demo", "replied", "not_interested"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Prospect = {
  id: string;
  created_at: string;
  updated_at: string;
  place_id: string;
  name: string;
  city: string;
  category: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  maps_url: string | null;
  rating: number | null;
  review_count: number | null;
  score: number | null;
  score_reasons: Record<string, unknown>;
  stage: Stage;
  demo_bot_id: string | null;
  demo_site_id: string | null;
  next_action: string | null;
  next_action_at: string | null;
};

export type Touch = {
  id: string;
  created_at: string;
  prospect_id: string;
  channel: Channel;
  content: string;
  sent_at: string | null;
  outcome: string | null;
};

export type SalesRun = {
  id: string;
  created_at: string;
  finished_at: string | null;
  kind: "find" | "qualify";
  status: "running" | "saving" | "done" | "failed" | "cancelled";
  label: string;
  city: string | null;
  max_places: number | null;
  apify_run_id: string | null;
  apify_dataset_id: string | null;
  places: number | null;
  cost_usd: number;
  progress_done: number;
  progress_total: number;
  log: string[];
  result: Record<string, unknown> | null;
  error: string | null;
};

export const STAGE_LABEL: Record<Stage, string> = {
  found: "Found", qualified: "Qualified", demo_ready: "Demo ready", pitched: "Pitched", opened: "Opened",
  replied: "Replied", call: "Call", trial: "Trial", paid: "Paid", lost: "Lost",
};
export const STAGE_TONE: Record<Stage, "gray" | "blue" | "green" | "red" | "amber"> = {
  found: "gray", qualified: "blue", demo_ready: "blue", pitched: "blue", opened: "blue",
  replied: "amber", call: "amber", trial: "amber", paid: "green", lost: "red",
};
export const CHANNEL_LABEL: Record<Channel, string> = {
  email: "Email", instagram: "Instagram DM", visit: "Visit", call: "Call", whatsapp: "WhatsApp", other: "Other",
};
export const OUTCOME_LABEL: Record<Outcome, string> = {
  no_reply: "No reply", opened_demo: "Opened demo", replied: "Replied", not_interested: "Not interested",
};
/** Stages where the prospect is actively being worked. */
export const IN_PLAY: Stage[] = ["qualified", "demo_ready", "pitched", "opened", "replied", "call", "trial"];

export type Reason = { found?: boolean; evidence?: string; source?: string; points?: number; label?: string; value?: number };

export function domain(url: string | null): string {
  if (!url) return "";
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");
}

export function isHttpUrl(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url);
}

/** Due today or earlier (India time is the business day; local end of day is close enough). */
export function isDue(iso: string | null, now = new Date()): boolean {
  if (!iso) return false;
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return new Date(iso).getTime() <= end.getTime();
}

/** Short locality from a Google address, to tell branches of the same clinic apart. */
export function area(address: string | null, city: string): string {
  if (!address) return "";
  const skip = new Set(["india", "tamil nadu", "puducherry", "pondicherry", city.trim().toLowerCase()]);
  const parts = address.split(",").map((s) => s.trim()).filter((s) => s && !skip.has(s.toLowerCase()) && !/\d{6}/.test(s));
  return parts[parts.length - 1] ?? "";
}
