# TimeBridge project notes

These notes record why TimeBridge exists, what was decided along the way and why, and what has and hasn't been checked. They were kept while building the project, and the latest entries are at the bottom. For how to run and deploy the app, see the [README](../README.md).

## Why it exists

The owner works with a US company that runs on Mountain Time (MST/MDT). They constantly convert meeting times to Nigerian time (Africa/Lagos, WAT). TimeBridge makes that one tap, on a phone or on a Mac.

The two intended uses are:

- the installed web app (PWA) on a phone
- a Mac menu bar item

## Timeline and decisions

### 2026-07-07: first version

- **Two parts were built:**
  - a static PWA with no build step (plain HTML, CSS and JavaScript)
  - a SwiftBar/xbar menu bar plugin in `menubar/`
- **Any zone, not just Denver and Lagos.** The fixed Denver → Lagos converter was changed the same day to let you pick any IANA zone.
  - You can search by city, country or abbreviation, such as MST or PST. Searching by abbreviation was specifically requested.
  - Mountain Time → Nigeria stays the default, and the chosen zones are saved in `localStorage`.
- **Compact UI preferred.** The big Copy button was replaced by a two-way converter: one editable time field for each zone, plus a small copy icon. The owner prefers a compact, input-driven UI over large action buttons.
- **A native menu bar app.** The owner asked whether the menu bar could work without third-party tools. `menubar/native/` is a Swift `NSStatusItem` app, built by `build.sh` with Apple's own tools. The SwiftBar plugin is kept as the option that needs no compiling.

### 2026-07-07: native menu bar dropdown

- **Design source:** the dropdown layout comes from a Figma frame (402 × 856). That frame decides the native app's sizes and layout.
- **Features match the web app:**
  - editable date and time fields that convert both ways
  - a copy button that briefly shows a check mark
  - a reference table that follows the converter's direction
- **Core math:** the time math (`WallClock`, `instant(of:in:)`, `parseDateText`) is in `TimeBridgeCore.swift` and was checked in a compiled test harness.
- **NSPopover instead of NSMenu:** an `NSMenu` can't host editable fields, so the dropdown is an `NSPopover` (`.transient`, rebuilt each time it opens).
  - `presentMenuGuard` pauses the transient behaviour while inner menus are open, so they don't close the popover.
- **Pickers:** dates and times use `NSDatePicker`, with the dark appearance and a time zone for each picker.
  - All three pickers share one instant, so edits appear live in both directions without any text parsing.
  - The icons open drop-down lists: the next 14 days, and times every 30 minutes.
  - Because conversion is live, the Convert button became "Copy conversion".
- **How to check UI changes:** render `TimeBridgeMenuView` to a PNG with a small test harness. AppKit hides menu exceptions without any error. Once, a broken layout constraint stopped the dropdown from opening and left no crash log, so clicking around alone isn't enough.

### 2026-12-09: calendar and push notifications

- **The Mac app was paused** to focus on the PWA.
- **New features requested:**
  - push notifications of three kinds: one-off meeting reminders, repeating meetings and clock-change (DST) alerts
  - a calendar in the app
  - a Google Calendar subscription
- **No outside push services.** Web Push (RFC 8291 and 8292) is written by hand; there is no Firebase or OneSignal.
- **Google Calendar sync** uses the calendar's "secret address in iCal format", not Google sign-in (OAuth).
- **No accounts.** A random token for each device doubles as the sync code.
- **Not yet checked:** delivery through a real push service (Apple or Google) on a device. Unit tests, a local end-to-end run against a fake push service and a headless Chrome run all passed.

### 2026-12-09: hosting moved to the VM

- **Hosting:** the backend first targeted Cloudflare Workers with a D1 database. It moved to the owner's own VM, managed with **Aeroplane**.
  - Aeroplane is self-hosted. It builds GitHub repos with Railpack, and Caddy provides TLS, behind Cloudflare DNS.
- **Same setup as the other projects** (the portfolio site and Echobeam):
  - `npm start`, with Aeroplane providing `PORT`
  - secrets as Aeroplane environment variables, named in `.env.example`
  - Postgres as an Aeroplane database service (`DATABASE_URL=${db-name.POSTGRES_URL}`)
- **One server for everything:** `npm start` runs `worker/server/node.js`. It serves the app and the API from one address and runs the reminder scheduler every minute in the same process.
  - It uses Postgres when `DATABASE_URL` is set, and a SQLite file locally.
  - The Cloudflare and wrangler files were removed.
- **Secrets rule** (from Echobeam's `AGENTS.md`, which applies here too): never commit secrets, print them or ask for them in chat. They go only in Aeroplane environment variables or a local `.env`.

### 2026-12-09: new front end in Next.js

- **What changed:** the PWA front end was rebuilt in **Next.js** (App Router, TypeScript, Tailwind). The aim was a mobile-first UI revamp plus a proper desktop layout.
  - The other options were to restyle the plain-JS app or to use Vite + Preact.
- **Constraints agreed before building:**
  - **Static export** (`output: 'export'`), served by the existing Node server, so offline use keeps working.
  - **The backend is unchanged:** API, database and links stay the same.
  - **Same `localStorage` keys and the same `/sw.js` path,** so existing users keep their zones, working hours, sync code and push subscriptions.
  - **Speed and offline:** the owner was worried about both, and both were promised to stay. The only cost is a larger first download.
- **What was built:**
  - Pages `/`, `/calendar` and `/settings`, with a bottom tab bar on phones and a top navigation bar at 1024 px and wider.
  - `npm run build` runs `next build web`, then `web/scripts/build-sw.mjs`. That script reads the built files and writes `out/sw.js` with the list of files to store for offline use. Serwist was deliberately not used.
  - The server now:
    - serves `web/out` compressed with Brotli or gzip
    - answers `HEAD` requests. Next.js prefetching sends `HEAD`, which used to reach the API's authentication check and return 401.
- **First download:** about 174 KB, against about 44 KB before. The estimate had been about +100 KB; the measured increase was about +130 KB, and it was reported as such.
- **Workday at a glance:** the Quick reference card (a table of hours) was confusing, so it was replaced.
  - The new card says when each side's workday falls in the other side's time, and whether the two overlap.
  - It uses the same working-hours settings as Meeting fit (`glance()` in `web/lib/planner.ts`).
- **Cleanup:** the old plain-JS files at the repo root were removed (`index.html`, `app.js`, `styles.css`, `sw.js`, `tz.js`, `zones.js`, `icons/` and others).
  - The server's time zone helpers moved to `worker/src/tz.js`.
  - `tools/make-icons.py` now writes to `web/public/icons`.
  - GitHub Pages, which served the old version, should be turned off.

### 2026-12-09: desktop install

- **Request:** make TimeBridge installable as a desktop app. The PWA could already be installed on a computer, but the app didn't help with it.
- **Install guide:** it now offers iPhone, Android and **Computer**. The computer guide has a card for each browser (Chrome, Edge, Safari on a Mac), with your current browser first, plus a one-tap **Install now** where the browser allows it.
- **Floating install button brought back.** The first version had a round orange button at the bottom right that opened the install guide. The Next.js rebuild had moved it into a small header button, and the owner asked for the floating one back.
  - It's round on phones, above the tab bar, and sits above the **New** button on the Calendar page.
  - On desktop it's an **Install app** pill.
  - It hides once the app is installed. The header button was removed, so there is only one install button.
- **Manifest additions:**
  - `id`
  - `launch_handler: navigate-existing`, so opening the app again reuses the open window
  - right-click shortcuts (Convert, Calendar, Settings)
  - `categories`
  - four screenshots: wide and narrow. Chrome shows its richer install window only when wide screenshots are present.
  - The screenshots are left out of the offline file list.
- **Not done:** Window Controls Overlay, which puts the header in the window's title bar. It can't be tested without a real installed window, so it was left for later.
- **Checked in headless Chrome:** the manifest has no errors and no installability errors; all three shortcuts, four screenshots and the launch handler are read correctly; and the computer guide opens from the floating button.

## Checks before release

Last full run: 2026-12-09.

- **Code checks:** `npm run typecheck` is clean and `npm run build` succeeds, storing 37 files for offline use.
- **Server unit tests** (`npm test`): 11 of 11 pass.
- **End-to-end browser run:** 32 of 32 checks pass. They cover:
  - conversions both ways, swapping zones, and zone search and saving
  - share links
  - the Meeting fit timeline and suggestions
  - checking that a working-hours end time comes after its start
  - creating, editing and deleting events
  - the `webcal://` link and replacing it
  - clock-change alerts staying off after a restart
  - the sync code carrying over
  - old notification links
  - the service worker taking control, and offline use of all three pages
- **Screenshots** were checked on a phone-sized and a desktop-sized screen, in dark and light themes, plus the Android wording, a tablet width, the event sheet, the install guide and the floating install button.
- **Not yet checked on a real phone:**
  - installing the app on an iPhone, or on a computer from Chrome, Edge or Safari
  - push delivery through Apple's and Google's push services
  - switching over from the old service worker
