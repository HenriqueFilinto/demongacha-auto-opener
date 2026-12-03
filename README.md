# DemonGacha Auto Opener (Chromium MV3)

Chromium (Manifest V3) extension for `https://demongacha.com/#/` that automates pack opening without animations, auto-claims quests and reindeer presents, auto-favorites cards/holos by rank range, and sends Discord alerts for Legendary+ pulls.

## Features

1. **In-site "Extension" / "Extensão" Tab (`#/ext-settings`):** injects a native-styled tab into `demongacha.com`'s header navigation bar (with extension-theme text color) to manage all settings directly inside the site.
2. **Bilingual Support (English default + Português-BR):** defaults to English and persists your chosen language (`en` / `pt`) in `chrome.storage.local`.
3. **10 min (`single`) or 100 min (`full`) Auto-Open:** opens packs immediately as they recharge or waits until the `10/10` cap is reached, synced with `serverNow` / `nextPackAt` via `chrome.alarms`.
4. **Quest Auto-Claimer (`/api/holiday` + `/api/holiday/claim`):** checks and claims completed quest stages before and after pack openings.
5. **Reindeer Present Auto-Claimer (`/api/holiday/gift`):** polls every 4 minutes via `chrome.alarms` and watches `#giftSprite` in the active DOM, working even when the tab is in the background.
6. **Rank-Range Auto-Favorites (`/api/collection/favorite`):** automatically favorites newly pulled cards and/or holos within customizable Top Rank ranges (e.g. `1–150` or `1–25`), with an on-demand action to scan and favorite your existing collection.
7. **Discord Webhook Alerts (Legendary+):** sends rich embeds for **Legendary**, **Mythic**, and **Apex** pulls. The webhook token is isolated from page scripts inside `chrome.storage.local` and managed via a closed Shadow DOM.
8. **Maintenance Backoff & Safety Guards:** retries `5xx` maintenance and network outages with progressive backoff (`2m → 5m → 10m`) and auto-pauses on `401`, `403`, or `429`.

## Install / Reload (Developer Mode)

1. If cloning fresh from GitHub without pre-built icons, generate the PNG icon files first:
   ```bash
   python scripts/generate_icons.py
   ```
2. Open `chrome://extensions` (or `brave://extensions`, `edge://extensions`, `vivaldi://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select `demongacha-auto-opener` (or click **Reload ↻** if updating).
5. Open `https://demongacha.com/#/` in one tab, log in, and click the **Extension** tab in the navbar.

## Tests

```bash
npm test
```