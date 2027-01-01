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
- **Achievements and XP**: 51 badges across Starter, Skilled, Expert and Legendary tiers. Expand a tier under **Dashboard → Achievements** to see progress and XP rewards. Challenges range from logging your first expense to earning 3 stars in 7 consecutive tracked sprints or logging expenses in 12 consecutive months. A tracked sprint is finished, lasts at least 7 days, and has expenses on at least 3 different days. Each badge grants XP once, on top of the usual XP for logging and sprint results. Existing badges and qualifying history count, and earned rewards are kept on this device and included in full backups.
- **Sprint results**: savings streaks, 3-star ratings for finished sprints ("stages"), and full-screen *Level up!* / *New badge!* moments.
- **Game feel**: a rounded game font, chunky 3D buttons, a slot-machine "left to spend" counter, striped HP-style progress bars, XP orbs that fly into your level badge, damage numbers when you spend, screen flashes when you go over budget, confetti cannons, touch ripples, a starfield background, a splash screen, and haptic feedback.
- **Mobile navigation**: on touch devices and in the installed app, bottom tabs switch without scaling the page or tab icons.
- **Sound effects**: tiny chiptune sounds synthesised in the browser (no audio files). Turn them off in **Settings → Sound effects**.
- **Accessibility**: honours the system *Reduce motion* setting, which turns off the decorative animations and shows final values immediately.
- **Storage**: data is kept in IndexedDB, and the app asks the browser to keep it from being cleared automatically. You can export and import JSON backups.
- **Reset this device**: use **Settings → Your data → Clear local data (IndexedDB)** to erase local data, including unsynced edits. This disconnects the app from Firebase on this device without deleting cloud data. Export a backup first if needed; backups do not include unsynced shared edits.
- **Offline use**: the personal app is fully cached by a service worker (the font is bundled too). The optional Firebase connection loads Google's SDK when used.

## Optional shared sprints on Firebase

The personal app remains usable without a Firebase project. For a trusted group of a few people:

1. Create a Firebase project on the **Spark** plan. Enable **Authentication → Sign-in method → Anonymous**, create the default **Cloud Firestore** database in **Production mode**, and register a Firebase **Web app**.
2. Publish [`firestore.rules`](firestore.rules) and the index exemptions in [`firestore.indexes.json`](firestore.indexes.json) using `npx firebase-tools deploy --only firestore --project YOUR_PROJECT_ID`. Use the explicit project ID; no project configuration or secrets belong in this repository. Do not use Firestore test-mode rules.
3. On each device, save a **name and profile emoji** in Settings, and match the workspace currency. Type or paste one emoji into **Your emoji**, or choose one from the **Emoji library**. Open **Settings → Firebase connection**, and paste the web app fields in JSON format (double-quoted keys and values): `{"apiKey":"…","projectId":"…","appId":"…"}`. Realtime Database is no longer needed; older saved configurations with `databaseURL` still work. Do not paste keys from a service account. The web configuration is saved in the browser, not in backup files.
4. Reopen the Firebase sheet, copy the displayed **Device ID**, and send it privately to the project owner. In Firestore, the owner adds a document named exactly that ID in the `members` collection, with a string `role` field: `owner` for a device allowed to manage the sprint, or `member` for a device that can read the sprint and log/edit its own expenses. Approval is per browser profile; clearing site data generally requires reapproval.
5. The app syncs automatically after connection. With Firebase configured, **Sprints → New sprint** creates a shared sprint after owner authorization. To publish an existing sprint, open its menu and choose **Activate as current shared sprint**. An owner can activate it only when today falls within its dates. Activation keeps those dates, publishes the plan as a shared sprint, and leaves existing expenses and the original sprint on this device.

The app watches the current sprint directly in Firestore. Expense edits are saved locally immediately, then grouped into one cloud update after about five seconds while the app is open. After each batch, the app performs a server-read verification before clearing the queue. Closing early or losing your connection leaves edits in the local queue. On reconnect or app foreground, the app automatically retries the current sprint. Devices write only their own expense fields, so concurrent entries on different phones do not overwrite each other. Shared sprints are capped at 1,000 expenses or approximately 750 KB per device's latest view, with Firestore's document limits also applying.

Approved users join automatically when they open the live shared sprint. **Dashboard → Sprint participation** shows names, how many people joined, how many logged expenses, and each person's entry count and spending. Users are identified by their approved browser profile. **Team Player**, **Shared Ledger**, and **Regular Contributor** reward joining and logging in shared sprints.

When Firebase is connected, `sharedCatalog/items` in Cloud Firestore is the source of truth for the Items list and default amounts. If the document does not exist, the shared list is empty; device-only items and starter items are not uploaded. Firestore pushes catalog changes to connected devices automatically, including items removed directly in Firebase. Offline devices show their last synced list plus pending edits until they reconnect. Adding, editing, archiving, deleting, restoring, or changing defaults is saved on the device immediately and uploaded after a short batch interval. Only an explicit Add item action can create a missing record; queued edits to records that no longer exist do not restore them. Catalog sync rejects duplicate names, including archived items, ignoring capitalization and surrounding spaces. If another device already saved the name, rename the conflicting local item to sync it. Catalog data is retained across sprint rollover and does not affect sprint history. Update all connected apps so older clients do not upload device-only items.

When an owner starts or activates a shared sprint, Firestore switches the current sprint and archives the outgoing one in the same transaction. Connected devices with the workspace currency pick up the new sprint and save the outgoing sprint and its roster in IndexedDB; queued edits to the outgoing sprint are kept in a separate local copy. Users can also import available archives from the Firebase sheet. After 30 days Firestore rules stop serving the archive and the Firebase sheet marks it for owner deletion. Cleanup is **manual** so it works on Spark without paid TTL or a scheduled function. A device that missed this window can keep its last cached copy, which may be incomplete. Publish the updated Firestore rules and update all connected apps before using activation.

The regular **New sprint** flow still requires the running sprint to finish first. **Activate as current shared sprint** can replace a running sprint: it closes the outgoing sprint immediately, without changing the selected sprint’s dates. If the outgoing sprint already contains future-dated expenses, its history retains them and shows a date range that includes them.

If the current sprint is deleted directly in Firestore, reopen the app online so it can confirm the deletion. Use **Settings → Firebase connection → Remove missing sprint from this device** to clear the cached sprint without disconnecting. Any queued expense edits are kept in a separate local copy. You can also disconnect with queued edits; the app saves them locally before disconnecting, without writing to Firebase.

Use **Settings → Clear current sprint** to permanently remove the sprint and its expenses, including unsynced edits, from this device. For a shared sprint, only an approved owner can also choose **Clear Firebase and this device**. This removes the live sprint without archiving it; other archives, the catalog, and the Firebase connection are kept. A device-only clear does not change Firebase or re-download the sprint unless you open it again. Publish the updated Firestore rules and update connected apps before using the owner option.

To share a saved sprint, use **Sprints → sprint menu → Share sprint history** and select WhatsApp. If file sharing isn't supported, the app downloads a JSON file to attach manually. The recipient saves that file and chooses **Settings → Import shared sprint history**. This adds one sprint, not a full replacement. The file includes amounts, dates, notes, and the authors' chosen names/emojis; send it only to intended recipients.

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

Run the tests with `node --test` (Node.js 22+). To exercise the actual security rules, start the Auth and Firestore emulators with `npx firebase-tools emulators:start --only auth,firestore --project demo-sprintsaver`, open the local app with `?firebase-emulator`, and use a dummy web configuration with `projectId` set to `demo-sprintsaver`. The emulator requires Java.

## Structure

```
index.html            App shell
manifest.webmanifest  PWA manifest
sw.js                 Service worker (offline cache and update flow)
css/styles.css        All styles and animations
js/app.js             State, views and sheets
js/game.js            Achievement goals, XP, levels and sprint stars
js/db.js              IndexedDB wrapper and migrations
js/charts.js          Dependency-free SVG charts
js/fx.js              Confetti, odometer numbers, XP orbs, level-up overlays, sounds, ripples
fonts/                Fredoka font (SIL Open Font License, see fonts/OFL.txt)
icons/                App icons (PNG and maskable, plus SVG)
```
