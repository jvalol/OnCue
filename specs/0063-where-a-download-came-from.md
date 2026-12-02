---
title: Keep where a download came from, and show it
status: shipped   # draft → approved → shipped | abandoned
created: 2026-12-02
commits: f4b8dab (approval), 1c08e1b (implementation; deployed by the push), b8f7bed (the dashboard page restored)
---

## Problem
On 2 December the site served six zip downloads to five countries, three of which had no page
view that day. Before that the most on any day was two. The dashboard can't say whether six
people pressed the download button, whether the zip's link is posted on some other site, or
whether something fetched the file directly, because a download row keeps the version, the
channel, the time and the country and nothing else. A page view keeps the host that sent the
visitor. A download doesn't, though the request carries the same header. Spec 0062 left this out
on purpose; this is the case that needed it.

## Non-goals
- No full referring URL, on a download or anywhere. The host only, as page views keep it.
- Nothing that ties a download to a page view. Each row still stands alone.
- No reading back into the past. The six downloads of 2 December stay unexplained, and every
  row before this ships says so instead of guessing.
- No user-agent class (browser, script, download manager). That's the other half of "who is
  fetching this" and would be its own spec.
- No change to Homebrew counting. A brew fetch names no referrer and is already its own channel.
- Nothing in the app.

## Behaviour (acceptance criteria)
The site's functions have no test harness, so the pure part is run in Node by hand and the rest
is checked on the deployed site, both recorded in Verification.

- [x] A zip download whose request names this site as its referrer is recorded as coming from
      the site. (Node: the classifier, given the site's own host and the old hostname.)
- [x] One whose request names another site is recorded with that site's host, lowercased, without
      a leading `www.`, and nothing else from the URL. (Node: the classifier.)
- [x] One whose request names no referrer, or one that can't be read as a URL, is recorded as
      naming none. (Node: the classifier.)
- [x] Rows from before this shipped are shown as not recorded, never as "no referrer".
      (Live: the 30-day range still holds such rows on the day it ships.)
- [x] The dashboard has a card that splits the range's downloads, or the selected day's, into
      Homebrew, this site, each outside host, no referrer, and not recorded. The rows sum to the
      Downloads figure for the same range or day. (Live.)
- [x] `/api/count` refuses to store anything in that column but the two fixed values or a
      well-formed host; a download row sent without the field is stored as not recorded.
      (Node: the storage rule. A live request by hand would have added a second test row with
      no label on it.)
- [x] A download is served exactly as before whether or not the row is stored. (Live: fetch the
      zip, compare its size and checksum with `scripts/check-tap`'s.)
- [x] One real download with a made-up referring host appears in the card under that host.
      (Live: a single fetch naming `check.oncue.invalid`, which stays in the table as a
      self-labelled test row and adds one to the count.)
- [x] The privacy page agrees with what is kept (see Open questions).
- [x] No `[COPY - Jake]` marker remains in shipped copy.

## Design
- **What a browser sends.** A click on the site's own download link carries the site's URL as
  the referrer. A click on a link from another site carries, by the browsers' default policy,
  that site's origin. A pasted address, a download manager, a script, a link in an app, and a
  link from a site that asks browsers to send nothing all carry none. The site sets no referrer
  policy of its own and the download link is a plain anchor (`site/index.html`), so nothing here
  strips it.
- **The column.** `downloads` gains `came_from text`, nullable. Its values say what they mean:
  `site` for this site's own pages, `none` when the request named no referrer, otherwise the
  outside host. Null means the row was written before this shipped. It isn't named
  `referrer_host` like the page views' column because the two don't mean the same: there, this
  site and no referrer are both null, and here telling those two apart is the point.
- **The counter.** `count.ts` gets one small function beside `referrerHost` that returns `site`,
  `none` or a host, and the download row carries it. `count.mts` accepts `site`, `none`, or a
  host that matches the existing pattern and contains a dot (so a host can never be read as one
  of the fixed words), and stores null for anything else.
- **The migration.** `drizzle-kit generate` writes a second folder under
  `netlify/database/migrations`; Netlify applies it on deploy. Adding a nullable column is safe
  whichever of the migration and the functions goes live first: a failed insert is dropped, as
  every counting failure is, and the download is still served.
- **The dashboard.** `stats.mts` returns the window's downloads grouped by `came_from`, for the
  range and for a day alike. One new card renders them with the bar list the other cards use.
  It makes five cards in a two-column grid; where the odd one sits is decided while building.
- **Strings.** The card's title and sub-heading and the row labels for this site, no referrer
  and not recorded are new and arrive marked. "Homebrew" is already on the page.
- **What it will and won't settle.** For a day like 2 December it would say one of three things.
  "This site" means the downloads came through the page and the page views are being missed.
  A host names where the link is posted. "No referrer" means the zip was fetched directly,
  which rules the other two out and still doesn't say by whom.
- **Rejected:** reusing `referrer_host` with null for both this site and nothing (loses the
  distinction this exists for); a cutoff date in the code to tell old rows from new ones (a
  hand-written date that has to match a deploy); three live test downloads, one per case (the
  classifier is checked in Node, so one live row proves the plumbing).

### Decided while building (2026-12-02)
- The classifier and the storage rule are one small file, `netlify/lib/came-from.ts`, used by
  both halves of the counter, the way `dashboard-auth.ts` is shared. The page views'
  `referrerHost` is now derived from it, so the referer header is read in one place.
- A referring host with no dot in it (`localhost`, an intranet name) counts as naming none. It
  isn't a public site, and without a dot it couldn't be told from the two fixed words.
- The card sits beside Downloads by version, and Countries spans the bottom row: two cards
  about downloads, two about views, one about both.
- The changelog entry is the first that isn't a release. The parser in `scripts/store` skips a
  heading that isn't a version number, and `scripts/release` greps for the version it ships, so
  neither minds. The counting that began on 25 September never got an entry of its own.
- The privacy line, the changelog entry and the feed item all say 2 December 2026. They need
  changing if the push lands on another day.

## Gates
- [x] `scripts/check` passes (no copy markers, clean build, unit tests green)
- [x] `node_modules/.bin/tsc --noEmit -p .` is clean (with `ASDF_NODEJS_VERSION` named)
- [x] The Node run of the classifier and the live checks, recorded in Verification

> Any user-facing string Claude proposes carries `[COPY - Jake]` until Jake rewrites or edits it
> and removes the marker himself. In a spec, describe what the copy must convey.

## Tasks
- [x] `db/schema.ts` and the generated migration
- [x] `count.ts`: classify the referrer on a download; `count.mts`: validate and store it
- [x] `stats.mts`: downloads grouped by where they came from
- [x] Dashboard: the card, for the range and for a day
- [x] Privacy page line (marked) and the changelog entry with its feed item
- [x] The Node run and the live checks

## Verification
2026-12-02, before any push:
- Node, importing `netlify/lib/came-from.ts` itself: 16 referrers classified as expected (this
  site under both its names and in capitals, an outside host lowercased and without `www.`,
  nothing, a string that isn't a URL, hosts without a dot) and 14 values put to the storage
  rule (the two fixed words and a host kept; a missing field, a number, capitals, a space, a
  full URL, a dotless word and an over-long host stored as nothing).
- Node, the real `count.ts` handler with the next handler, the country and the hand-off to
  `/api/count` faked: a download row carried `site`, an outside host and `none` in turn; a brew
  fetch carried `none` on the brew channel; `oncue-check-tap` still posted nothing; the response
  body came back untouched. Page-view rows were the same as before the change.
- `drizzle-kit generate` wrote one statement: `ALTER TABLE "downloads" ADD COLUMN "came_from" text;`
- `tsc --noEmit` clean (it covers the functions and the lib, not the edge function).
- The dashboard served by `scripts/site` with made-up numbers: the card's rows summed to the
  Downloads tile for the range and to the day's downloads with a day selected, five cards laid
  out with Countries across the bottom.
- `scripts/store --self-test` passes with the non-release changelog entry in place, and the feed
  is well-formed XML.
- `scripts/check` passed once Jake had signed the privacy page and struck the dashboard's five
  markers. Its first run failed on the app build alone: Xcode 27.2 had arrived without the Metal
  Toolchain component, which Jake downloaded.

2026-12-02, on the deployed site:
- The migration ran and the query answers: the 30-day range, all time, today and 17 November
  each returned the split, and each split summed to that window's downloads.
- One zip fetched with `check.oncue.invalid` as its referrer: 200, 2,244,304 bytes, the same
  sha256 as the release file and as `scripts/check-tap` reports. It is in the table as the one
  test row, under that name, and today's count includes it.
- Every earlier row came back as not recorded: 13 of the 30-day range's 14 website downloads,
  6 of today's 7.
- The privacy line, the changelog entry and the feed item are served.
- The card on the dashboard: Homebrew 6, check.oncue.invalid 1, before this was kept 13, against
  a Downloads tile of 20. With today selected: 1 and 6, against 7. Escape put the range back.

What went wrong on the way. The command that struck the dashboard's five markers was handed
over as plain text, lost its backslashes, and as `s/[COPY - Jake] //g` deleted a character and
the space after it all through `site/dashboard/index.html`. The marker check passed because the
token was gone, the diff wasn't read, and 1c08e1b shipped a dashboard that loaded with nothing
in it. Only the private page was affected; the counter, the migration and the public pages were
checked working while it was broken. b8f7bed is the last clean page plus this spec's card,
compared byte for byte with a rebuild before it was committed. The first load after that deploy
sat on dashes for some seconds and the next drew at once, which looked like a cold function and
wasn't looked into further.

## Open questions
1. Resolved (Jake, 2026-12-02): add the dated line to the privacy page, with a changelog entry.
2. Resolved (Jake, 2026-12-02): the one test row is fine.
3. Resolved by approval as drafted (Jake, 2026-12-02): the migration and the query are checked
   on the live site after the push.
