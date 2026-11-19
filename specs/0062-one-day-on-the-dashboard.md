---
title: One day on the dashboard, with what sent its visitors
status: shipped   # draft → approved → shipped | abandoned
created: 2026-11-18
commits: 065ba0b (approval), 412091a (implementation; deployed by the push)
---

## Problem
The dashboard answers "how many" for a range and can't answer "what happened on the 17th". Its
Referrers, Pages and Countries cards add up the whole range, so a spike of 70 views on one day
and three Homebrew downloads on the next sit in a 30-day list with everything else. The rows
already carry a timestamp. Nothing lets Jake ask for one day's worth of them, which is the closest
the stored data comes to saying how the people who downloaded found the site.

## Non-goals
- Nothing new is counted or stored. No referrer on a download row, no change to `count.ts`, no
  schema change. A Homebrew fetch never visits a page and still says only version, time and
  country.
- No attribution of a download to a visit. The view puts one day's downloads beside that day's
  visits and the reading is Jake's. The privacy page says the site "stores nothing that ties one
  visit to another", and the dashboard doesn't start guessing at ties either.
- Nothing finer than a day. No hourly chart, no list of single rows with their times.
- No change for a visitor, and no change to the privacy page: the same counts, read differently.

## Behaviour (acceptance criteria)
The site's functions have no test harness here and `scripts/check` doesn't cover them, so each
of these is a manual check on the deployed dashboard, recorded in Verification.

- [x] Clicking a day's column in either chart selects that day. So does Enter or Space on the
      column the arrow keys have moved to.
- [x] With a day selected, the Downloads by version, Pages, Referrers and Countries cards show
      that day alone, and their sub-headings no longer say "in the range".
- [x] A line above those cards names the selected day, gives its downloads by channel and its
      page views, and has a control that goes back to the range. Escape does the same.
- [x] The charts and the four tiles keep showing the range, with the selected day's column
      marked in both charts.
- [x] The Referrers card has a row for views that named no outside site, in the range view and
      the day view both. Its count plus the named hosts' counts equals the day's page views
      when ten or fewer hosts sent visitors. (Check on a day: the rows add up to the views bar.)
- [x] The day is in the address (`?range=30&day=2026-11-17`), so a reload shows the same day.
      Choosing another range clears it.
- [x] `/api/stats?day=` with anything that isn't a real `YYYY-MM-DD` date answers 400. A day
      with nothing counted answers zeros, and the cards show their empty lines.
- [x] A day is a Salt Lake City day, the same day the chart's column stands for: a selected
      day's Pages card sums to that column's height.
- [x] `/api/stats?day=` refuses without the password, as `?range=` does.
- [x] No `[COPY - Jake]` marker remains in shipped copy.

## Design
- **The endpoint.** A day is a range one day long, so `stats.mts` gains an end to its window
  rather than a second set of queries. `?day=YYYY-MM-DD` sets the window's start and end to that
  day and returns the same shape as `?range=`; when both are present the day wins. `inWindow`
  becomes "on or after the start and on or before the end", and the zero-fill loop runs to the
  window's end instead of today.
- **Views with no referrer.** One more number in every response, `unreferred`: page views in the
  window whose `referrer_host` is null. The counter writes null when the request named no
  referrer, and also when the referrer was the site itself or its old hostname
  (`count.ts`, `referrerHost`). So the row's label has to cover both: a typed address, a
  bookmark, a link in an app or a chat that strips the referrer, and a move from one OnCue page
  to another. Calling it "direct" would overstate it.
- **The page.** `site/dashboard/index.html` keeps the range response for the tiles and charts
  and makes a second request for the selected day, which feeds the four cards through the
  `barList` and country-table code they already use. `columnChart` gets a click handler on its
  hit rects, Enter and Space beside the arrow keys it already handles, and a class on the
  selected column. The day line's numbers come from the range response's `daily` row, so it
  appears before the day's request returns.
- **Strings.** The day line, the control back to the range, the changed sub-headings and the
  no-referrer row are new strings on a page only Jake reads. They arrive marked like any other.
- **Rejected:** a `from`/`to` pair on the endpoint (a general window nobody has asked for, and
  two more things to validate); showing the day in place of the whole page (the charts are what
  say which day is worth a click); listing the day's downloads one by one with their times
  (three rows with times and countries next to that day's views is the tie the privacy page
  says isn't kept).

### Decided while building (2026-11-18)
- The window didn't need an end. A day is asked for with `= day`, the range with `>= start` as
  before, and with a day the `range` parameter isn't read at all.
- A selected day is always one of the charts' columns. A day in the address that the loaded
  range doesn't contain, or that isn't a date, is dropped and the address rewritten.
- The no-referrer row is a plain line under the bars, not a bar. Most views name no site, and
  one long bar would flatten the hosts that did.
- The day line reuses the words the page already has (Downloads, Homebrew, Website, Page views)
  as labelled figures rather than a sentence, so it has no plurals to get wrong and adds no copy.
- Choosing a day from a chart scrolls the cards into view, since they sit below the charts.
  A day restored from the address doesn't scroll.
- The endpoint's 400 text for a bad day follows the one for a bad range. The page never sends a
  bad day, so nobody reads it there.

## Gates
- [x] `scripts/check` passes (no copy markers, clean build, unit tests green)
- [x] `node_modules/.bin/tsc --noEmit -p .` is clean. No Node version is set for this folder, so
      it runs with one named: `ASDF_NODEJS_VERSION=24.18.0`. Clean on 2026-11-18 before any
      change.
- [x] The manual checks above, done on the deployed dashboard and recorded in Verification

> Any user-facing string Claude proposes carries `[COPY - Jake]` until Jake rewrites or edits it
> and removes the marker himself. In a spec, describe what the copy must convey.

## Tasks
- [x] `stats.mts`: the `day` parameter, `unreferred`
- [x] Dashboard: selecting a day from either chart, by pointer and by keyboard
- [x] Dashboard: the day line, the cards on the day's response, the way back, the address
- [x] Dashboard: the no-referrer row in the Referrers card
- [x] The manual checks, on the deployed page

## Verification
2026-11-18, before any push, with the page served by `scripts/site` and `/api/stats` replaced in
the browser by made-up numbers (the query itself has not run anywhere yet):
- A click on a column selected its day in both charts, asked for `?day=` once, put the day in
  the address, showed the day line and filled the four cards from the day's response while the
  tiles stayed on the range.
- Arrow keys then Enter selected a day and kept focus on the chart. Escape, the day line's
  control and a change of range each cleared it.
- A reload with `?range=30&day=2026-11-17` came back with that day selected. A day outside the
  range and a day that wasn't a date were dropped. A failed load kept the day in the address.
- A day whose response was empty showed the cards' empty lines. No sideways scroll at 375px.
- `isRealDay` run in Node: 2026-11-17 and 2024-02-29 pass; 2026-02-30, 2026-02-29, 2026-13-01,
  2026-11-7, an empty string and a trailing space are refused.
- `tsc --noEmit` clean, and `scripts/check` passed once Jake had approved the four strings with
  the lines on screen and struck their markers.

2026-11-18, on the deployed dashboard after the push, in a browser already signed in:
- The query's first real run. For the 12 days of the 30-day range that had a download or 25
  views or more, `?day=` was asked and compared with that day's column: downloads by channel
  and page views agreed, the day's Pages rows summed to the column, and the named referrers
  plus the no-referrer count summed to the day's views. All 12 agreed. Each answer held one day,
  with `from` and `to` both that day.
- Range view: the named referrers (148) and the no-referrer row (375) sum to the 523 views.
- `?day=nonsense` and `?day=2026-02-30` answered 400. `?day=2026-11-17&range=bogus` answered
  for the day. `?day=2026-09-01`, before counting began, answered zeros.
- `/api/stats?day=` and `/dashboard/` without the password: 401.
- A click on the 17th's column marked it in both charts, put the day in the address, showed
  the day line (3 downloads, all Homebrew, 18 views) and the day's cards, and left the tiles on
  the range. Arrow keys with Enter, and with Space, selected a day and kept focus. Escape, the
  day line's control and a change of range each cleared it. Opening
  `?range=30&day=2026-11-16` came back with the 16th selected, and its empty version card read
  "No downloads on this day."
- The clicks and keys were sent to the page as events from a script, not from a hand on a
  mouse. They go through the same listeners.

## Open questions
1. Resolved (Jake, 2026-11-18): push and check on the live dashboard. No PGlite run.
2. Open, and separate from this spec: whether `scripts/check` should run the type check. It
   doesn't today, so a type error in a site function is found by Netlify's build. It would need
   a Node version pinned for this folder (a `.tool-versions` file).
3. Resolved by approval as drafted (Jake, 2026-11-18): one day at a time. Views on the 16th and
   downloads on the 17th are two clicks.
