# SprintSaver 💰

A gamified, offline-first budget tracker built as an installable PWA, using only plain HTML, CSS and JavaScript. There is no build step and nothing to install.

## Features

- **Sprints**: set a start and end date (for example the 25th to the 24th), or leave the end date blank for an open-ended sprint. Once it starts, choose **End sprint** on Home or in the sprint menu to finish today and see your animated results. Sprint dates can't overlap, so end an open sprint or give it an end date before scheduling another one after it.
- **Budget split**: divide each sprint's budget across items (for example ₹500 chocolates and ₹500 drinks). You get warnings when an item or the whole sprint goes over its limit.
- **Unplanned expenses**: log surprise spending with a free title, such as "Birthday gift". It counts toward the sprint total but isn't treated as an error. Spending on a global item that isn't in the sprint's plan also lands here. The part of the budget you leave unsplit acts as your unplanned buffer.
- **Recurring unplanned tracking**: the dashboard shows unplanned spending per sprint with a "piling up / easing" trend, and lists every unplanned title with how many sprints it appeared in. One tap turns a recurring title into a planned item.
- **Global items list**: one list of items, each with an emoji, a colour and a default amount, shared by every sprint.
- **Emoji library**: open **Items → Emoji library** or open it from the item editor. Save emoji from your keyboard, paste them, or enter Unicode code points (for example `U+1F98A` for 🦊). Saved emoji appear in the item picker and are included in backups. Removing one from the library doesn't change items that already use it.
- **Reuse plans**: copy a plan from another sprint, start a new sprint from an existing one, apply one sprint's plan to another, or save a plan as the item defaults.
- **Dashboard**: a 300–900 Saver Score, lifetime savings, charts for budget vs spent, savings per sprint, spending by item and spending pace, plus a sprint table.
- **Game elements**: XP and levels, savings streaks, 12 collectible badge medals, 3-star ratings for finished sprints ("stages"), and full-screen *Level up!* / *New badge!* moments.
- **Game feel**: a rounded game font, chunky 3D buttons, a slot-machine "left to spend" counter, striped HP-style progress bars, XP orbs that fly into your level badge, damage numbers when you spend, screen flashes when you go over budget, confetti cannons, touch ripples, a starfield background, a splash screen, and haptic feedback.
- **Sound effects**: tiny chiptune sounds synthesised in the browser (no audio files). Turn them off in **Settings → Sound effects**.
- **Accessibility**: honours the system *Reduce motion* setting, which turns off the decorative animations and shows final values immediately.
- **Storage**: data is kept in IndexedDB, and the app asks the browser to keep it from being cleared automatically. You can export and import JSON backups.
- **Offline use**: the app is fully cached by a service worker and loads nothing from a CDN (the font is bundled too).

## Deploy to GitHub Pages

1. Push these files to the root of a GitHub repository.
2. In the repository, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then select `main` and `/ (root)`.
3. Open `https://<user>.github.io/<repo>/` on your phone and choose **Install app** (Android/Chrome) or **Share → Add to Home Screen** (iOS/Safari).

All paths are relative, so the app works from any sub-path.

## Releasing an update (important)

1. Make your changes.
2. **Increase `VERSION` in [`sw.js`](sw.js)**, for example from `1.0.0` to `1.0.1`. If you don't, installed apps won't detect the update.
3. If you added a new file, add it to the `ASSETS` list in `sw.js`.
4. Push to GitHub.

Installed apps check for updates when opened or brought back to the foreground, and every hour. When a new version is found they show a **"New version ready — Update"** banner. Your data lives in IndexedDB and is never touched by an update.

If you change the IndexedDB schema, bump `DB_VERSION` in [`js/db.js`](js/db.js) and add a new `if (oldVersion < N)` migration step. Never delete stores in a migration.

## Run locally

Service workers need `http://localhost` or HTTPS, so serve the folder with any static server, for example:

```sh
npx serve .
```

## Structure

```
index.html            App shell
manifest.webmanifest  PWA manifest
sw.js                 Service worker (offline cache and update flow)
css/styles.css        All styles and animations
js/app.js             State, views, sheets, gamification
js/db.js              IndexedDB wrapper and migrations
js/charts.js          Dependency-free SVG charts
js/fx.js              Confetti, odometer numbers, XP orbs, level-up overlays, sounds, ripples
fonts/                Fredoka font (SIL Open Font License, see fonts/OFL.txt)
icons/                App icons (PNG and maskable, plus SVG)
```
