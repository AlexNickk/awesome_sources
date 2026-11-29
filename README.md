# Awesome Sources (`awesome_sources`)

> Decoupled community playback source repository & multi-protocol addon service for AnimeSaga, Stremio, and modern web media players.

---

## 🌟 Overview

`awesome_sources` provides a standardized, zero-knowledge bridge for video stream resolution. By separating content scraping engines from the frontend catalog, platforms remain 100% legal metadata directories while giving users full control to connect their own preferred sources.

### Included Engines (Strictly Non-Adult):
* **HiAnime (Zoro):** English subbed and dubbed anime episodes via Megacloud.
* **AllWish (Goku):** Fast English subbed and dubbed mirror.
* **AniLibria (Anya):** Official Russian multi-voice anime voiceovers with direct HLS playback.
* **AniWorld (Sieg):** German dubbed and subbed anime episodes.

---

## 🚀 Quick Start

### 1. Installation
Clone and install dependencies:
```bash
git clone git@github.com:AlexNickk/awesome_sources.git
cd awesome_sources
npm install
```

### 2. Run Locally
```bash
npm start
# Server listens on http://localhost:3001
```

### 3. Connect to AnimeSaga
With AnimeSaga running on `http://localhost:3000`:
* **Option A (Settings Page):** Go to **Settings → Player Sources** and enter:
  ```text
  http://localhost:3001/repo.json
  ```
* **Option B (1-Click Link):** Open this URL in your browser:
  ```text
  http://localhost:3000/#add-repo=http://localhost:3001/repo.json
  ```

---

## 📡 Addon Endpoints

| Endpoint | Protocol | Description |
| :--- | :--- | :--- |
| `GET /repo.json` | AnimeSaga / Aniyomi Web | Repository index listing all available addons |
| `GET /manifest.json` | AnimeSaga / Stremio | Standard manifest defining capabilities & ID prefixes |
| `GET /stream/:animeId/:episode.json` | AnimeSaga | Resolves streams by anime ID, episode, title, and audio |
| `GET /stream/anime/:id.json` | Stremio | Resolves streams by AniList, MAL, or Kitsu ID |
| `GET /health` | Internal | Health status and engine availability |

---

## 🧪 Testing

Run automated unit and server integration tests:
```bash
npm test
```

---

## ⚖️ License & Disclaimer

MIT License. This project is a standalone development tool for research and interoperability. It does not host, store, or transmit video files. All stream resolution is performed on-demand directly by the client.
