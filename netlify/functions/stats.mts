// Aggregates for the dashboard (spec 0052): GET /api/stats?range=7|30|90|all, or ?day=YYYY-MM-DD
// for one day alone (spec 0062), which answers in the same shape and wins when both are given.
//
// Days are Salt Lake City days, since that's where the person reading this is.
import type { Config } from "@netlify/functions";
import { and, count, desc, isNotNull, isNull, min, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/index.js";
import { downloads, pageViews } from "../../db/schema.js";
import { FROM_NONE, FROM_SITE } from "../lib/came-from.js";
import { authFailure, checkDashboardAuth } from "../lib/dashboard-auth.js";

const ZONE = "America/Denver";
// Written into the SQL rather than bound: Postgres only matches a GROUP BY expression to the
// selected one when they're identical, and two bound parameters never are.
const ZONE_SQL = sql.raw(`'${ZONE}'`);
const RANGES: Record<string, number | null> = { "7": 7, "30": 30, "90": 90, all: null };

export default async (req: Request) => {
  const auth = checkDashboardAuth(req, Netlify.env.get("DASHBOARD_PASSWORD"));
  if (auth !== "ok") return authFailure(auth);

  const params = new URL(req.url).searchParams;
  const day = params.get("day");
  if (day !== null && !isRealDay(day)) return new Response("day must be a date like 2026-11-17\n", { status: 400 });
  const key = params.get("range") ?? "30";
  if (day === null && !(key in RANGES)) return new Response("range must be 7, 30, 90 or all\n", { status: 400 });
  // With a day, the range isn't read at all, so a bad one beside it can't matter.
  const days = day === null ? RANGES[key] : null;

  // Windows are whole local days, today included. One day is a window that starts and ends on it.
  const today = localDay(new Date());
  const windowStart = days === null ? null : addDays(today, -(days - 1));
  const localDate = (at: typeof downloads.at | typeof pageViews.at) => sql`(${at} at time zone ${ZONE_SQL})::date`;
  const inWindow = (at: typeof downloads.at | typeof pageViews.at): SQL | undefined =>
    day !== null
      ? sql`${localDate(at)} = ${day}::date`
      : windowStart
        ? sql`${localDate(at)} >= ${windowStart}::date`
        : undefined;
  const inDownloads = inWindow(downloads.at);
  const inViews = inWindow(pageViews.at);

  const downloadDay = sql<string>`to_char(${downloads.at} at time zone ${ZONE_SQL}, 'YYYY-MM-DD')`;
  const viewDay = sql<string>`to_char(${pageViews.at} at time zone ${ZONE_SQL}, 'YYYY-MM-DD')`;
  const n = () => sql<number>`count(*)::int`;

  const [downloadsByDay, viewsByDay, versions, cameFrom, pages, referrers, unreferred, downloadCountries, viewCountries, first] =
    await Promise.all([
      db
        .select({ day: downloadDay, channel: downloads.channel, n: n() })
        .from(downloads)
        .where(inDownloads)
        .groupBy(downloadDay, downloads.channel),
      db.select({ day: viewDay, n: n() }).from(pageViews).where(inViews).groupBy(viewDay),
      db
        .select({ version: downloads.version, n: n() })
        .from(downloads)
        .where(inDownloads)
        .groupBy(downloads.version),
      db
        .select({ channel: downloads.channel, from: downloads.cameFrom, n: n() })
        .from(downloads)
        .where(inDownloads)
        .groupBy(downloads.channel, downloads.cameFrom),
      db
        .select({ path: pageViews.path, n: n() })
        .from(pageViews)
        .where(inViews)
        .groupBy(pageViews.path)
        .orderBy(desc(count())),
      db
        .select({ host: pageViews.referrerHost, n: n() })
        .from(pageViews)
        .where(and(inViews, isNotNull(pageViews.referrerHost)))
        .groupBy(pageViews.referrerHost)
        .orderBy(desc(count()))
        .limit(10),
      // Null is written for a request that named no referrer, and for one that came from the
      // site's own pages (count.ts), so this is "no outside site", not "typed the address".
      db
        .select({ n: n() })
        .from(pageViews)
        .where(and(inViews, isNull(pageViews.referrerHost))),
      db
        .select({ country: downloads.country, n: n() })
        .from(downloads)
        .where(and(inDownloads, isNotNull(downloads.country)))
        .groupBy(downloads.country),
      db
        .select({ country: pageViews.country, n: n() })
        .from(pageViews)
        .where(and(inViews, isNotNull(pageViews.country)))
        .groupBy(pageViews.country),
      Promise.all([
        db.select({ at: min(downloads.at) }).from(downloads),
        db.select({ at: min(pageViews.at) }).from(pageViews),
      ]),
    ]);

  // Every day in the window gets a row, zeros included, so the chart's gaps are real ones.
  const firstCounted = [first[0][0]?.at, first[1][0]?.at]
    .filter((at): at is Date => at != null)
    .map((at) => localDay(new Date(at)))
    .sort()[0];
  const from = day ?? windowStart ?? firstCounted ?? today;
  const to = day ?? today;
  const daily = new Map<string, { day: string; brew: number; browser: number; views: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) daily.set(d, { day: d, brew: 0, browser: 0, views: 0 });
  for (const row of downloadsByDay) {
    const entry = daily.get(row.day);
    if (entry && (row.channel === "brew" || row.channel === "browser")) entry[row.channel] += row.n;
  }
  for (const row of viewsByDay) {
    const entry = daily.get(row.day);
    if (entry) entry.views += row.n;
  }

  const countries = new Map<string, { country: string; downloads: number; views: number }>();
  const country = (code: string) =>
    countries.get(code) ?? countries.set(code, { country: code, downloads: 0, views: 0 }).get(code)!;
  for (const row of downloadCountries) if (row.country) country(row.country).downloads += row.n;
  for (const row of viewCountries) if (row.country) country(row.country).views += row.n;

  // Where the downloads came from (spec 0063), one row per answer, summing to the downloads. A brew
  // fetch names no referrer and is its own row. "unrecorded" is a row from before this was kept.
  // The fixed words can't collide with a host, which always has a dot.
  const sources = new Map<string, number>();
  for (const row of cameFrom) {
    const source = row.channel === "brew" ? "brew" : (row.from ?? "unrecorded");
    sources.set(source, (sources.get(source) ?? 0) + row.n);
  }
  const sourceOrder = ["brew", FROM_SITE, FROM_NONE, "unrecorded"];
  const place = (source: string) => {
    const i = sourceOrder.indexOf(source);
    return i < 0 ? 1.5 : i; // outside hosts sit between this site and no referrer
  };

  const dailyRows = [...daily.values()];
  const sum = (pick: (d: (typeof dailyRows)[number]) => number) => dailyRows.reduce((total, d) => total + pick(d), 0);

  return Response.json(
    {
      range: day === null ? key : null,
      day,
      from,
      to,
      countingSince: firstCounted ?? null,
      totals: {
        downloads: sum((d) => d.brew + d.browser),
        brew: sum((d) => d.brew),
        browser: sum((d) => d.browser),
        views: sum((d) => d.views),
      },
      daily: dailyRows,
      versions: versions.sort((a, b) => compareVersions(b.version, a.version)),
      sources: [...sources]
        .map(([source, n]) => ({ source, n }))
        .sort((a, b) => place(a.source) - place(b.source) || b.n - a.n),
      pages,
      referrers,
      unreferred: unreferred[0]?.n ?? 0,
      countries: [...countries.values()]
        .sort((a, b) => b.downloads + b.views - (a.downloads + a.views))
        .slice(0, 12),
    },
    { headers: { "cache-control": "no-store" } },
  );
};

function localDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    date,
  );
}

// A date that exists, written the way the dashboard writes it: 2026-02-30 is refused.
function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function addDays(day: string, n: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

export const config: Config = {
  path: "/api/stats",
  method: "GET",
};
