# Awesome Sources (`awesome_sources`)

> Decoupled community playback source repository & multi-protocol addon service for AnimeSaga, Stremio, and modern web media players.

---

## 🌟 Overview

`awesome_sources` provides a standardized, zero-knowledge bridge for video stream resolution. By separating content scraping engines from the frontend catalog, platforms remain 100% legal metadata directories while giving users full control to connect their own preferred sources.

### Included Engines (Strictly Non-Adult):
* **HiAnime (Zoro):** English subbed and dubbed anime episodes via Megacloud.
* **AllWish (Goku):** Fast English subbed and dubbed mirror.
* **Megaplay:** English subbed and dubbed episodes, keyed by MAL id (the player KotoPlay embeds).
* **Miruro (KickAssAnime · Icarus):** English subbed and dubbed episodes via Miruro's provider API, keyed by Miruro id.
* **AniLibria (Anya):** Official Russian multi-voice anime voiceovers with direct HLS playback.
* **AniWorld (Sieg):** German dubbed and subbed anime episodes.

---

## 🚀 Quick Start (2 minutes)

### Option 1 — On your computer (easiest)
You need [Node.js](https://nodejs.org/en/download) 18 or newer. Then, in a terminal:

```bash
npx -y github:AlexNickk/awesome_sources
```

That's it: it runs on `http://localhost:3001`, and every start fetches the newest version.
Keep the terminal open while you watch.

### Option 2 — Host it (works on every device)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/AlexNickk/awesome_sources)

The free plan works. Copy the address Render gives you (`https://….onrender.com`).
Any machine with Node.js works too: `git clone`, `npm install`, `npm start`.

### Option 3 — From a clone
```bash
git clone https://github.com/AlexNickk/awesome_sources.git
cd awesome_sources
npm install
npm start
```
A clean clone updates itself on every `npm start` (`git pull --ff-only`, never over your own
changes; turn off with `AWESOME_SOURCES_AUTO_UPDATE=0`). `/health` says when an update is available.

## ➕ Add it to AnimeSaga (once)

1. Open **[animesaga.net/sources](https://animesaga.net/sources)** and press **Add Awesome Sources**
   — or paste any of these into **Add source**:
   * this repo's link: `https://github.com/AlexNickk/awesome_sources`
   * the address it runs at: `localhost:3001` or `https://….onrender.com`
2. Press **Add source**. Done: every episode page now asks it, and AnimeSaga re-checks it
   for updates by itself. Signed in, it is saved to your account on every device.

AnimeSaga reads [`animesaga.json`](animesaga.json) in this repo to know how to run and reach it.
Your browser may ask to let animesaga.net reach devices on your local network: choose **Allow**
(that is how it talks to `localhost`).

| Setting | Default | What it does |
| :--- | :--- | :--- |
| `PORT` | `3001` | Port to listen on (also `npx … 3002`) |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `ANIMESAGA_URL` | `https://animesaga.net` | Where the landing page's "Add to AnimeSaga" link points |
| `AWESOME_SOURCES_AUTO_UPDATE` | on | `0` stops a clone from pulling updates on start |

---

## 📡 Addon Endpoints

| Endpoint | Protocol | Description |
| :--- | :--- | :--- |
| `GET /repo.json` | AnimeSaga / Aniyomi Web | Repository index listing all available addons |
| `GET /manifest.json` | AnimeSaga / Stremio | Standard manifest defining capabilities & ID prefixes |
| `GET /stream/:animeId/:episode.json` | AnimeSaga | Resolves streams by anime ID, episode, title, and audio |
| `GET /stream/anime/:id.json` | Stremio | Resolves streams by AniList, MAL, or Kitsu ID |
| `GET /health` | Internal | Health, version, `updateAvailable`, engines |
| `animesaga.json` (repo file) | AnimeSaga | How to run and reach this source, read when its GitHub link is pasted |

---

## 🧪 Testing

Run automated unit and server integration tests:
```bash
npm test
```

---

## ⚖️ License & Disclaimer

MIT License. This project is a standalone development tool for research and interoperability. It does not host, store, or transmit video files. All stream resolution is performed on-demand directly by the client.
