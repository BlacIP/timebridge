# TimeBridge: Time Zone Converter

TimeBridge is an installable web app (PWA) that converts times between **any two time zones** and plans meetings across them. By default it converts **Provo, Utah (Mountain Time, MST/MDT)** to **Nigerian time (WAT)**. It was built for scheduling meetings with US colleagues on Mountain Time.

It is built for phones first and also has a full desktop layout. After the first visit it works offline.

## Features

### Convert page

- **Live clocks** for both zones, with each zone's abbreviation (MST or MDT, for example) and UTC offset. The swap button switches the two zones.
- **Any zone, searchable.** Tap a clock to choose from about 400 IANA zones. Search by city (*Lagos*), country (*Nigeria*) or abbreviation (*MST*, *WAT*). *My location* picks the device's own zone. Your choices are saved on the device.
- **Two-way converter.** There is one date and one time field for each zone. Change either time and the other updates.
  - **Remind me** creates a calendar event for that time.
  - **Copy** copies the conversion as text.
  - **Share link** sends a link that opens TimeBridge at that time, in the recipient's own zone. It doesn't change their saved zones.
- **Add to calendar:** Google Calendar opens pre-filled in the browser. Apple Calendar, Outlook and Android calendars get an `.ics` file with a reminder and both zones' times.
- **Meeting fit** tells you whether the chosen time works for both sides.
  - It uses each zone's working hours (default 9 AM–5 PM, weekends off).
  - A 24-hour timeline shows working, awake and night hours. Tap an hour to choose it.
  - It suggests the best times, or the closest options when the workdays don't overlap.
- **Workday at a glance** shows each side's working hours in the other side's time, for example "Provo works 9:00 AM – 5:00 PM MST = 5:00 PM – 1:00 AM in Lagos". It also shows when both sides are at work, or the closest time when they never are.
- **Daylight saving is handled automatically.** Provo is 7 hours behind Lagos in summer (MDT) and 8 hours behind in winter (MST). The browser's time zone database handles the change, so the app never needs an update for it.

### Calendar page

- **Month view and agenda**, with every meeting in both zones.
- **Events** can happen once or repeat daily, on weekdays or weekly. Each event is fixed to the zone it was created in, so it keeps its time across daylight-saving changes.
- **Push notifications** arrive even when the app is closed:
  - meeting reminders, at the start time or 5 minutes to 1 day before
  - a **clock-change alert** 3 days before either zone changes its clocks, for example "Standup: 5:00 PM → 4:00 PM WAT"

### Settings page

- **Notifications:** turn push on or off, send a test, and turn clock-change alerts on or off.
- **Show in your calendar app:** one tap subscribes Apple Calendar (iPhone, iPad, Mac) to all your TimeBridge events through a private, read-only `webcal://` link.
  - Edits and deletions follow automatically; Apple re-reads the link about once an hour.
  - The same link works in Google Calendar ("From URL") and Outlook ("Subscribe from web").
  - You can replace the link if it leaks.
- **Subscribed calendars:** paste a Google Calendar secret iCal address, or an Outlook or iCloud ICS link. Your work meetings then appear in both zones, with reminders, and sync every 15 minutes.
- **Meeting planning:** set the working hours for each zone.
- **This device:**
  - install the app
  - choose the dark or light theme
  - use the **sync code** to open the same calendar on another device

### Phones and desktop

- **On phones:** a bottom tab bar, bottom sheets for dialogs and a button for a new event.
- **On screens 1024 px wide and wider:** a top navigation bar, cards side by side and a full month grid with event titles in each day.
- **Installs on computers too.** On a computer it opens in its own window and appears in the Dock, taskbar or Start menu. On Windows, right-clicking its taskbar icon jumps straight to the Calendar or Settings. Opening it again reuses the open window.
- **Floating install button** at the bottom right, until the app is installed. It opens a guide for iPhone, Android or a computer.

## How it fits together

```text
Phone / Mac  ──HTTPS──▶  Aeroplane on the VM  ──▶  TimeBridge server (npm start)  ──▶  Postgres (Aeroplane database)
                              Caddy + TLS             serves the app + /api,
                                                      runs the reminder scheduler every minute
     ◀──────────────────── Web Push (standard VAPID, no Firebase / OneSignal) ─────────────┘
```

- **The app** (in [`web/`](web/)) is a Next.js app built as plain static files (`output: 'export'`). It has no server-side rendering. The same Node server serves the app and the API from one address.
- **The converter, Meeting fit and Workday at a glance** run entirely on the device.
- **The calendar, reminders and calendar subscriptions** need the server in [`worker/`](worker/). A closed app can't wake itself up, so only a server can send a reminder at 3:45 PM.
- **Offline:** a custom service worker stores every built file on the first visit. The app then opens with no connection, including your last copy of the calendar.

**No accounts.** Each device creates a random **sync code** the first time it uses the calendar. To share one calendar, paste that code on another device (Settings → This device). Subscribed calendar links are stored on the server and never sent back to the app.

**Data stays on the device.** Zones, working hours, theme and the sync code are kept in `localStorage` under `timebridge-*` keys. These are the same keys the earlier plain-JS version used, so existing users keep their settings.

## Tech stack

| Part | Uses |
| --- | --- |
| App | Next.js 16 (App Router, static export), React 19, TypeScript, Tailwind CSS 4, lucide-react icons |
| Time zone math | The browser's `Intl` API only, no date libraries: [`web/lib/tz.ts`](web/lib/tz.ts) in the app, [`worker/src/tz.js`](worker/src/tz.js) on the server |
| Offline | A custom service worker ([`web/sw/sw.js`](web/sw/sw.js)). Its list of files to store is made at build time by [`web/scripts/build-sw.mjs`](web/scripts/build-sw.mjs) |
| Server | Node 22+, no framework ([`worker/server/node.js`](worker/server/node.js)). It serves the app compressed with Brotli or gzip, plus the API and the reminder scheduler |
| Database | Postgres in production, or a SQLite file locally |
| Push | Web Push with VAPID, written by hand (RFC 8291 and 8292). No Firebase or OneSignal |

## Run locally

You need Node 22 or later (see [`.nvmrc`](.nvmrc)).

```sh
npm install
cp .env.example .env      # fill in the VAPID keys (npm run vapid); PORT=8787, HOST=127.0.0.1
npm run build             # builds the app (Next.js static export) into web/out
npm run dev               # app + API on http://localhost:8787, SQLite in worker/data/
```

Without `DATABASE_URL`, data goes to a local SQLite file (needs Node 22.13 or later). To use Postgres, set `DATABASE_URL`.

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the app into `web/out`, then writes the service worker that stores those files for offline use |
| `npm run dev` | Starts the server with your local `.env` on port 8787 |
| `npm run dev:web` | Runs Next.js with live reload on <http://localhost:3000>. It passes `/api`, `/cal` and `/ics` to the server on port 8787, so keep `npm run dev` running too |
| `npm run typecheck` | Checks the TypeScript |
| `npm test` | Server unit tests: Web Push encryption against the RFC 8291 test vector, repeating events across DST switches, calendar-feed parsing and `.ics` export |
| `npm run vapid` | Creates a new pair of VAPID keys for push notifications |
| `npm start` | Starts the server in production (Aeroplane runs this) |

The service worker only runs in the built app on port 8787, so offline use and notifications only work there. The live-reload server on port 3000 doesn't have them.

## Deploy on Aeroplane (VM)

This deploys the same way as the Echobeam and portfolio sites. Aeroplane builds the GitHub repo (`npm install`, then `npm run build`) and runs `npm start` on the port it provides.

1. **Database:** in the Aeroplane project, add a **Postgres** database service (e.g. `timebridge-db`). Keep public access off.
2. **App:** add a **Git Repository** service from `BlacIP/timebridge`, branch `main`, root directory `/`, runtime mode `web`. Check that the build step runs `npm run build`. Without it there is no `web/out` folder and the server won't start.
3. **Variables** (names are in [`.env.example`](.env.example)):
   - `DATABASE_URL=${timebridge-db.POSTGRES_URL}`
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: copy them from your local `.env`. Never commit them or paste them in chat.
   - `VAPID_SUBJECT=https://<your TimeBridge domain>`
4. **Domain:** add one in the service's Domains tab, e.g. `timebridge.echobeamdigital.com`. The `*.echobeamdigital.com` wildcard already points to Aeroplane. Then deploy.
5. **Open the domain.** The tables are created automatically on the first start.

Run **one** instance only, because the scheduler runs inside the server process. If you create new VAPID keys, every device has to turn notifications on again.

**GitHub Pages:** the earlier plain-JS version was removed from this repo. Turn Pages off in the repo's Settings → Pages, and install TimeBridge from the new domain. The new domain gives the app a new sync code. If you made events in the old copy, copy its sync code into the new one (Settings → This device).

## Install the app (PWA)

Open your deployed URL, then:

- **iPhone (Safari):** Share button → **Add to Home Screen**
- **Android (Chrome):** menu (⋮) → **Install app**
- **Chrome on a computer:** the install icon at the right end of the address bar → **Install**. Or menu (⋮) → **Cast, save, and share** → **Install page as app**
- **Microsoft Edge:** the **App available** icon in the address bar → **Install**. Or menu (…) → **Apps** → **Install this site as an app**
- **Safari on a Mac** (macOS Sonoma or later): **File** → **Add to Dock**

Until it's installed, the app shows a floating install button at the bottom right that walks you through these steps. In Chrome and Edge the guide also offers a one-tap **Install now**. The installed app opens full screen on a phone and in its own window on a computer, and works with no connection. Firefox can't install web apps on most computers.

**Install previews:** `web/public/manifest.webmanifest` lists screenshots from `web/public/screenshots/`, which Chrome shows in its install window. They aren't stored for offline use. Retake them if the design changes a lot.

**Notifications on iPhone** need iOS 16.4 or later. They only work in the **Home Screen app**, not in a Safari tab. Open TimeBridge from the Home Screen, go to Settings → Notifications → *Turn on*, then allow notifications. Turn notifications on separately on each device that should get reminders.

## Mac menu bar (paused)

Work on the Mac app is paused while the PWA gets the focus. It still builds and runs. Both options show live times in the menu bar, with a dropdown converter:

```text
🏔 9:00am · 🇳🇬 4:00pm
```

### Option A: native app, nothing third-party

[`menubar/native/`](menubar/native/) contains a small Swift menu bar app that you compile on your own Mac with Apple's tools. It needs Xcode or the free Command Line Tools.

```sh
cd menubar/native
./build.sh
open "TimeBridge Bar.app"
```

- **To start it at login:** System Settings → General → **Login Items** → **+** → select the app.
- **To change zones or the converter URL:** edit the constants at the top of `TimeBridgeBar.swift`, then run `./build.sh` again.

### Option B: SwiftBar/xbar plugin

If you'd rather not compile anything, [`menubar/denver-lagos.1m.sh`](menubar/denver-lagos.1m.sh) does the same job in **SwiftBar** (free and open source; [xbar](https://xbarapp.com) works the same way):

```sh
brew install swiftbar
```

1. Open SwiftBar. It asks you to choose a plugin folder (e.g. `~/Documents/SwiftBar`).
2. Copy the plugin into that folder:

   ```sh
   cp menubar/denver-lagos.1m.sh ~/Documents/SwiftBar/
   chmod +x ~/Documents/SwiftBar/denver-lagos.1m.sh
   ```

3. Optional: edit the variables at the top of the script.
   - `FROM_TZ` / `TO_TZ`: any IANA zones (defaults: `America/Denver`, `Africa/Lagos`)
   - `APP_URL`: your deployed URL, which adds an "Open converter" item to the dropdown

## Project layout

```text
web/                  the app (Next.js App Router, TypeScript, Tailwind), built as static files into web/out
  app/                pages: / (convert), /calendar, /settings; layout and design tokens (globals.css)
  components/         app shell and navigation, convert cards, calendar, settings, sheets (dialogs)
  lib/                tz.ts (time zone math), zones.ts (zone search), planner.ts (Meeting fit, Workday at a glance),
                      api.ts (API, sync code, push), storage.ts (saved settings)
  sw/sw.js            service worker template (offline cache, push notifications)
  scripts/build-sw.mjs  runs after `next build`: lists every built file for offline use and versions the cache
  public/             manifest, icons and the install-window screenshots
worker/               server
  src/                API, scheduler, calendar feeds, .ics export, Web Push, time zone math (tz.js)
  server/             Node runner: serves web/out and the API; Postgres and SQLite adapters
  test/               unit tests (npm test)
  schema.sql          database tables
menubar/              Mac menu bar: native Swift app (native/) and SwiftBar/xbar plugin
tools/make-icons.py   recreates the icons in web/public/icons (Python standard library only)
docs/                 project notes: background, decisions and how things were checked
package.json          npm scripts for building, running and testing (see Run locally)
```

## Project notes

[`docs/project-notes.md`](docs/project-notes.md) records why TimeBridge exists, the decisions made along the way (hosting, the move to Next.js, offline, push) and what was checked before each release.
