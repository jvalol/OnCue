// Where a zip download's request says it came from (spec 0063).
//
// Three kinds of answer, kept in one text column: "site" for this site's own pages, "none" when
// the request named no referrer, otherwise the host of the outside site. Only ever the host,
// never the rest of the referring URL. A row with nothing in the column was written before
// this was kept.
//
// Shared by the edge function that reads the header and the function that stores the row, so
// both mean the same three things. Kept free of Node and Deno specifics so either can use it.

export const FROM_SITE = "site";
export const FROM_NONE = "none";

const HOST = /^[a-z0-9.-]{1,253}$/;

// A host has a dot in it, so it can never be read as one of the two fixed words. One without
// a dot isn't a public site, and counts as naming none.
function isHost(value: string): boolean {
  return HOST.test(value) && value.includes(".");
}

// What the referer header says. ownHosts are the names this site answers to.
export function cameFrom(referrer: string | null, ownHosts: string[]): string {
  if (!referrer) return FROM_NONE;
  let host: string;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return FROM_NONE;
  }
  if (ownHosts.includes(host)) return FROM_SITE;
  host = host.replace(/^www\./, "");
  return isHost(host) ? host : FROM_NONE;
}

// What /api/count will store. The endpoint is public, so anything but the three shapes above
// is stored as nothing, which the dashboard shows as not recorded.
export function storedCameFrom(value: unknown): string | null {
  if (value === FROM_SITE || value === FROM_NONE) return value;
  return typeof value === "string" && isHost(value) ? value : null;
}
