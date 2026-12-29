# CrowdCount AI

**AI-powered crowd counting PWA — runs entirely in your browser with TensorFlow.js.**

CrowdCount AI estimates how many people are in an image or a live camera feed, with no server, no account, and no data leaving your device. It's built for event organizers, venue staff, researchers, and anyone who needs a quick headcount.

## Features

- **Static Count** — multi-scale AI detection with density estimation. Works on dense crowds, aerial views, and uploaded photos.
- **Panoramic Crowd** — sweep the camera across a large area; unique-person tracking avoids double-counting (stadiums, auditoriums, halls).
- **Live Continuous** — real-time tracking at entrances and exits, counting people as they move through a queue or passageway.
- **Runs offline** — everything is client-side: COCO-SSD (MobileNet v2) via TensorFlow.js. No uploads, no API keys.
- **History & Reports** — saved counts with timestamps, plus reports you can review and export.
- **Installable PWA** — add it to your home screen and use it without a browser.

## Tech stack

| Piece | What it does |
| --- | --- |
| [React 19](https://react.dev) + [Vite](https://vite.dev) | UI and build tooling |
| [TensorFlow.js](https://www.tensorflow.org/js) + `@tensorflow-models/coco-ssd` | On-device person detection |
| [Tailwind CSS](https://tailwindcss.com) | Styling |
| `lucide-react` | Icons |
| [localforage](https://localforage.github.io/localForage/) | Local storage for history/reports |
| `react-router-dom` | Routing (HashRouter, works on GitHub Pages) |

## Run locally

```bash
git clone https://github.com/innovationguruindia-max/crowd-counter.git
cd crowd-counter
npm install
npm run dev        # start dev server
```

Then open the URL Vite prints (usually http://localhost:5173). The camera requires a secure context — `localhost` is fine; for a phone on your LAN you'll need HTTPS (the repo includes `@vitejs/plugin-basic-ssl` for this).

### Scripts

```bash
npm run dev        # dev server with HMR
npm run build      # production build to dist/
npm run preview    # preview the production build
npm run lint       # ESLint
```

## How it works

1. **Model load** — COCO-SSD with a MobileNet v2 backbone is fetched once and cached by the browser.
2. **Dense crowd detection** — the image is split into a grid of overlapping tiles (`gridX`, `gridY`, `overlap`); each tile is run through the detector, then results are merged with non-max-suppression (`nmsThreshold`) to remove duplicates.
3. **Density estimation** — a canvas-based density pass estimates people in areas too dense for bounding boxes to resolve, and feeds into the final count.
4. **Tracking** — panoramic and live modes track detections across frames to count each person once.

Tuning options live in `src/utils/detection.js` (`detectDenseCrowd` accepts `gridX`, `gridY`, `overlap`, `minScore`, `nmsThreshold`, `maxPerTile`).

## Project structure

```
src/
  pages/          ModeSelect, Camera, History, Reports
  store/          app state (reducer-based)
  utils/          detection.js (model + tiling), db.js (localforage)
  App.jsx         routes
public/           manifest.json, icons, favicon
```

## Limitations

- Accuracy depends on image quality, occlusion, and crowd density. Very dense or heavily occluded crowds will be undercounted.
- The COCO-SSD model counts "person" detections — it does not distinguish adults from children, and reflections/mannequins can confuse it.
- Everything runs on-device, so performance scales with the device's CPU/GPU.

## License

[MIT](LICENSE) © 2026 innovationguruindia-max
