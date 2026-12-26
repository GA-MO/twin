import type { Job } from "../lib/web/types.ts";
import type { Sent } from "./feed.ts";

const DAY = 86_400_000;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function duration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 && hours < 10 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return plural(Math.floor(hours / 24), "day");
}

export const doingNow = (job: Pick<Job, "now" | "last">) => job.now || job.last?.text || "";

export const sinceOf = (at: number, now: number) => (now - at < 60_000 ? "Just now" : `${duration(now - at)} ago`);

export function agoOf(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  return minutes < 24 * 60 ? `${plural(Math.floor(minutes / 60), "hour")} ago` : dayName(at, now);
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const daysAgo = (at: number, now: number) => Math.round((midnight(now) - midnight(at)) / DAY);

export function dayName(at: number, now: number): string {
  const days = daysAgo(at, now);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days === -1) return "Tomorrow";
  const d = new Date(at);
  const isThisYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(isThisYear ? {} : { year: "numeric" }) });
}

export const localDay = (date: string) => new Date(`${date}T00:00:00`).getTime();

export const clock = (now: number) => {
  const d = new Date(now);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  return `${day}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

export const isOnItsWay = (sent: Sent | null) => sent !== null && sent.state !== "failed";
