# DemonGacha Auto Opener — Chrome & Chromium Extension

**DemonGacha Auto Opener** is a Manifest V3 browser extension for **Extreme Demon Gacha** ([demongacha.com](https://demongacha.com/#/)) compatible with **Google Chrome, Brave, Microsoft Edge, Vivaldi, and Opera**. It automates pack opening without animations, claims holiday quests and reindeer presents automatically, favorites Top Rank and Holo cards by customizable ranges, and sends rich Discord notifications for Legendary, Mythic, and Apex pulls.

> **Download Latest Release (`v1.5.0`):** [Download `demongacha-auto-opener-v1.5.0.zip`](https://github.com/HenriqueFilinto/demongacha-auto-opener/releases/latest)

---

## Features

- **In-Site `Extension` / `Extensão` Tab (`#/ext-settings`):** Injects a native-styled settings view directly inside `demongacha.com`'s header navigation bar using the extension accent color alongside the site's dark theme.
- **10 min (`single`) & 100 min (`full`) Auto Pack Opener:** Opens packs immediately as they regenerate or waits until reaching the `10/10` storage cap, synchronized to `serverNow` / `nextPackAt` via `chrome.alarms` with optional `5–35s` human jitter and bonus pack inclusion.
- **Holiday Quest Auto-Claimer (`/api/holiday` + `/api/holiday/claim`):** Inspects quest stages before and after opening packs and claims completed bonus-pack rewards automatically.
- **Reindeer Present Auto-Claimer (`/api/holiday/gift`):** Polls `/api/holiday/gift` every 4 minutes via `chrome.alarms` and watches `#giftSprite` in the active DOM, claiming presents even when the `demongacha.com` tab is in the background.
- **Top Rank & Holo Auto-Favorites (`/api/collection/favorite`):** Automatically favorites newly pulled cards and/or Holos within customizable rank bounds (for example Top `1–150` or Top `1–25`), plus an on-demand scanner to favorite matching cards already in your collection.
- **Discord Webhook Alerts (Legendary+):** Posts color-coded embeds with tier, rank, odds, holo status, and thumbnail for **Legendary**, **Mythic**, and **Apex** pulls. Discord webhook failures never pause pack automation.
- **Secret Isolation:** Your Discord webhook URL is stored exclusively in `chrome.storage.local`, stripped from content-script snapshots, and managed through a closed Shadow DOM panel so page scripts on `demongacha.com` cannot read the token.
- **Bilingual UI (English & Português-BR):** Defaults to English and persists your selected language across popup, in-site settings, error notices, and Discord embeds.
- **Maintenance Backoff & Safety Guards:** Enters progressive retry backoff (`2m → 5m → 10m`) during `5xx` server maintenance or network outages and pauses safely on `401`, `403`, or `429` responses.

---

## Installation (Chromium Developer Mode)

### Option 1 — Pre-built Release Package (Recommended)
1. Download `demongacha-auto-opener-v1.5.0.zip` from the [**Releases page**](https://github.com/HenriqueFilinto/demongacha-auto-opener/releases/latest).
2. Extract the `.zip` archive into a permanent folder.
3. Open `chrome://extensions` (or `brave://extensions`, `edge://extensions`, `vivaldi://extensions`).
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
6. Open `https://demongacha.com/#/` in one tab, log in, and click **Extension** in the navbar.

### Option 2 — Build from Source
1. Clone this repository and generate the PNG icons (required once, since PNG binaries are built locally):
   ```bash
   python scripts/generate_icons.py
   ```
2. Optional — build the clean distributable `.zip` archive into `dist/`:
   ```bash
   npm run package
   ```
3. Load the repository folder in `chrome://extensions` via **Load unpacked**.

---

## Architecture & Security

- **Service Worker (`src/background/service-worker.js`):** Owns scheduling (`chrome.alarms`), concurrency locking (`chrome.storage.session`), quest/gift/pack orchestration, Discord webhook delivery, and settings persistence.
- **Content Script (`src/content/content.js` & `src/content/in-site-ui.js`):** Executes same-origin `fetch()` calls with `credentials: 'same-origin'` inside one open `demongacha.com` tab and renders the `#/ext-settings` control panel.
- **Core Pure Modules (`src/core/`):** Deterministic, unit-tested logic for scheduling (`scheduler.js`), quest state (`quests.js`), gift windows (`gifts.js`), rank-range favorite rules (`favorites.js`), webhook validation/formatting (`discord.js`), and localization (`i18n.js`).

---

## FAQ

### Which browsers are supported?
Any Chromium browser supporting Manifest V3 extensions: **Google Chrome**, **Brave**, **Microsoft Edge**, **Vivaldi**, and **Opera**.

### Does it work if `demongacha.com` is in a background tab?
Yes. Keep at least one `demongacha.com` tab open so the service worker can send same-origin session requests. While automation is enabled, the extension disables automatic tab discarding (`autoDiscardable: false`) where supported.

### Can `demongacha.com` page scripts see my Discord webhook token?
No. The webhook URL lives only in extension storage (`chrome.storage.local`), is sanitized out of responses sent to tabs (`hasDiscordWebhook` + masked `••••XXXX` preview only), and the input lives inside a closed Shadow DOM (`attachShadow({ mode: 'closed' })`).

### How do I run the automated tests?
Requires Node.js (with native `node:test` runner):
```bash
npm test
```

---

## Disclaimer

Unofficial open-source Chromium extension built for educational and personal quality-of-life use. Automating third-party sites may violate site terms of service; use responsibly.
