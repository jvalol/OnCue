// Counts zip downloads and page views on the public site (spec 0052). The app itself never
// reports anything; this only notices requests the site is already serving.
//
// Nothing here can fail or slow a request: the row is handed to /api/count after the response
// has gone, and any error is dropped. The user-agent is read to tell brew from a browser and to
// skip bots, then thrown away; the IP address is never read.
import type { Config, Context } from "@netlify/edge-functions";
import { cameFrom, FROM_NONE, FROM_SITE } from "../lib/came-from.ts";

// The old hostname only redirects here (see site/_redirects); the redirected request is the one
// to count.
const OLD_HOST = "oncue-web.netlify.app";

// scripts/check-tap fetches the zip the way brew does, and it runs after every release.
const CHECK_TAP = /oncue-check-tap/i;
// The fediverse fetches a linked page once per instance to build its preview card, which on
// 2026-10-16 counted as two hundred readers in a day; the fetchers name their software, not a bot.
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|monitor|uptime|headless|lighthouse|mastodon|misskey|akkoma|pleroma|friendica|lemmy|calckey|firefish|sharkey|iceshrimp/i;

const PAGES: Record<string, string> = {
  "/": "/",
  "/index.html": "/",
  "/help/": "/help/",
  "/help/index.html": "/help/",
  "/changelog/": "/changelog/",
  "/changelog/index.html": "/changelog/",
  "/privacy/": "/privacy/",
  "/privacy/index.html": "/privacy/",
  "/check/": "/check/",
  "/check/index.html": "/check/",
  "/mac-security-camera/": "/mac-security-camera/",
  "/mac-security-camera/index.html": "/mac-security-camera/",
};

const ZIP = /^\/downloads\/OnCue-(\d+(?:\.\d+){1,3})\.zip$/;

export default async (req: Request, context: Context) => {
  // This doesn't stop a HEAD: Netlify hands one over as a GET (measured 2026-12-06, when a HEAD for
  // the zip wrote a row). Homebrew sends one before each fetch, which stats.mts allows for, and
  // opened() keeps one from counting as a reader.
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname === OLD_HOST) return;

  const agent = req.headers.get("user-agent") ?? "";
  if (CHECK_TAP.test(agent) || BOT.test(agent)) return;

  const zip = ZIP.exec(url.pathname);
  const page = PAGES[url.pathname];
  if (!zip && !page) return;
  if (page && !opened(req)) return;

  const response = await context.next();
  if (!firstByteServed(req, response)) return response;

  const country = context.geo?.country?.code ?? null;
  const from = cameFrom(req.headers.get("referer"), [url.hostname, OLD_HOST]);
  const row = zip
    ? { kind: "download", version: zip[1], channel: /homebrew/i.test(agent) ? "brew" : "browser", country, cameFrom: from }
    : { kind: "page", path: page, referrerHost: referrerHost(from), country };

  context.waitUntil(
    fetch(new URL("/api/count", url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(row),
    }).catch(() => {}),
  );
  return response;
};

// A page counts when a browser opened it, which a browser says in this header. A link checker's
// HEAD, curl and a script's fetch don't. A download can't ask this, since fetching the zip with
// curl is a download. Safari before 16.4 (March 2023), Chrome before 80 and Firefox before 90
// don't send the header, so a reader on one of those isn't counted.
function opened(req: Request): boolean {
  return req.headers.get("sec-fetch-dest") === "document";
}

// A resumed download (a Range request that doesn't start at byte 0) is the same download again.
function firstByteServed(req: Request, response: Response): boolean {
  if (response.status === 200) return true;
  if (response.status !== 206) return false;
  return /^bytes=0-/.test(req.headers.get("range") ?? "");
}

// A page view keeps only an outside host: a move between the site's own pages and a visit that
// named no referrer are both null there (spec 0052). A download keeps the two apart (spec 0063).
function referrerHost(from: string): string | null {
  return from === FROM_SITE || from === FROM_NONE ? null : from;
}

export const config: Config = {
  path: ["/", "/index.html", "/help/*", "/changelog/*", "/privacy/*", "/check/*", "/mac-security-camera/*", "/downloads/*"],
  onError: "bypass",
};
