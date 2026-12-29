import * as cocoSsd from '@tensorflow-models/coco-ssd';
import * as tf from '@tensorflow/tfjs';

let model = null;
let isLoading = false;

/**
 * Load COCO-SSD model — uses mobilenet_v2 for better accuracy (was lite_mobilenet_v2)
 */
export async function loadModel(onProgress) {
  if (model) return model;
  if (isLoading) {
    while (isLoading) await new Promise(r => setTimeout(r, 100));
    return model;
  }
  isLoading = true;
  try {
    await tf.ready();
    if (onProgress) onProgress(0.1);
    model = await cocoSsd.load({ base: 'mobilenet_v2' });
    if (onProgress) onProgress(1.0);
    return model;
  } finally {
    isLoading = false;
  }
}

/**
 * Basic single-pass detection (for live/panoramic modes where speed matters)
 */
export async function detectPeople(source, minScore = 0.3) {
  if (!model) throw new Error('Model not loaded');
  const predictions = await model.detect(source, 60, minScore);
  return predictions
    .filter(p => p.class === 'person')
    .map((p, i) => ({ bbox: p.bbox, score: p.score, id: i }));
}

// ─── Dense Crowd Detection ────────────────────────────────────────────────────
// Multi-scale tiled detection + canvas-based density estimation

/**
 * Detect people in dense crowds using tiled multi-scale approach + density estimation.
 * Returns { detections, densityInfo }
 */
export async function detectDenseCrowd(source, options = {}) {
  if (!model) throw new Error('Model not loaded');

  const {
    gridX = 3, gridY = 3,
    overlap = 0.25,
    minScore = 0.2,
    nmsThreshold = 0.45,
    maxPerTile = 100,
    onProgress = null,
  } = options;

  const srcW = source.videoWidth || source.width || source.naturalWidth;
  const srcH = source.videoHeight || source.height || source.naturalHeight;

  if (!srcW || !srcH) {
    const dets = await detectPeople(source, minScore);
    return { detections: dets, densityInfo: null };
  }

  const allDets = [];
  const totalPasses = gridX * gridY + 1; // +1 for full-image pass
  let pass = 0;

  // ── Pass 0: Full-image detection ──
  if (onProgress) onProgress({ phase: 'detecting', pass: 0, total: totalPasses, msg: 'Full-image scan…' });
  try {
    const fullDets = await model.detect(source, maxPerTile, minScore);
    for (const p of fullDets) {
      if (p.class === 'person') allDets.push({ bbox: p.bbox, score: p.score });
    }
  } catch (e) { console.warn('Full-image detection failed:', e); }
  pass++;

  // ── Pass 1–N: Tiled detection ──
  const tileCanvas = document.createElement('canvas');
  const tileCtx = tileCanvas.getContext('2d');
  const stepX = Math.floor(srcW / gridX);
  const stepY = Math.floor(srcH / gridY);
  const padX = Math.floor(stepX * overlap / 2);
  const padY = Math.floor(stepY * overlap / 2);

  for (let gy = 0; gy < gridY; gy++) {
    for (let gx = 0; gx < gridX; gx++) {
      const sx = Math.max(0, gx * stepX - padX);
      const sy = Math.max(0, gy * stepY - padY);
      const sw = Math.min(stepX + padX * 2, srcW - sx);
      const sh = Math.min(stepY + padY * 2, srcH - sy);

      tileCanvas.width = sw;
      tileCanvas.height = sh;
      tileCtx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

      if (onProgress) onProgress({
        phase: 'detecting', pass, total: totalPasses,
        msg: `Scanning region ${pass}/${totalPasses - 1}…`,
      });

      try {
        const preds = await model.detect(tileCanvas, maxPerTile, minScore);
        for (const p of preds) {
          if (p.class === 'person') {
            allDets.push({
              bbox: [p.bbox[0] + sx, p.bbox[1] + sy, p.bbox[2], p.bbox[3]],
              score: p.score,
            });
          }
        }
      } catch (e) { /* skip failed tile */ }
      pass++;
    }
  }

  // ── NMS to remove duplicates ──
  if (onProgress) onProgress({ phase: 'merging', msg: 'Merging detections…' });
  const merged = nonMaxSuppression(allDets, nmsThreshold);
  const detections = merged.map((d, i) => ({ ...d, id: i }));

  // ── Density estimation for ultra-dense regions ──
  if (onProgress) onProgress({ phase: 'density', msg: 'Estimating crowd density…' });
  const densityInfo = estimateCrowdDensity(source, srcW, srcH, detections);

  return { detections, densityInfo };
}

// ─── Non-Maximum Suppression ──────────────────────────────────────────────────

function nonMaxSuppression(detections, iouThreshold) {
  if (detections.length === 0) return [];
  const sorted = [...detections].sort((a, b) => b.score - a.score);
  const keep = [];
  const suppressed = new Set();

  for (let i = 0; i < sorted.length; i++) {
    if (suppressed.has(i)) continue;
    keep.push(sorted[i]);
    for (let j = i + 1; j < sorted.length; j++) {
      if (suppressed.has(j)) continue;
      if (computeIou(sorted[i].bbox, sorted[j].bbox) >= iouThreshold) {
        suppressed.add(j);
      }
    }
  }
  return keep;
}

// ─── Density Estimation ───────────────────────────────────────────────────────
// Analyzes image texture to estimate people in regions where individual detection fails

function estimateCrowdDensity(source, width, height, detections) {
  if (detections.length < 3) {
    return { detected: detections.length, estimated: 0, total: detections.length, confidence: 1 };
  }

  try {
    // Get image data
    const tmpCanvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(width, height)); // downscale for performance
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    tmpCanvas.width = w;
    tmpCanvas.height = h;
    const ctx = tmpCanvas.getContext('2d');
    ctx.drawImage(source, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h).data;

    // Compute edge density
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      gray[i] = Math.round(imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114);
    }

    const edges = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const gx = -gray[(y - 1) * w + x - 1] + gray[(y - 1) * w + x + 1]
                  - 2 * gray[y * w + x - 1] + 2 * gray[y * w + x + 1]
                  - gray[(y + 1) * w + x - 1] + gray[(y + 1) * w + x + 1];
        const gy = -gray[(y - 1) * w + x - 1] - 2 * gray[(y - 1) * w + x]
                  - gray[(y - 1) * w + x + 1] + gray[(y + 1) * w + x - 1]
                  + 2 * gray[(y + 1) * w + x] + gray[(y + 1) * w + x + 1];
        edges[y * w + x] = Math.sqrt(gx * gx + gy * gy);
      }
    }

    // Grid-based analysis
    const cellSize = Math.max(8, Math.round(16 * scale));
    const gw = Math.ceil(w / cellSize);
    const gh = Math.ceil(h / cellSize);
    const cellEdgeDensity = new Float32Array(gw * gh);

    for (let cy = 0; cy < gh; cy++) {
      for (let cx = 0; cx < gw; cx++) {
        let sum = 0, cnt = 0;
        for (let y = cy * cellSize; y < Math.min((cy + 1) * cellSize, h); y++) {
          for (let x = cx * cellSize; x < Math.min((cx + 1) * cellSize, w); x++) {
            sum += edges[y * w + x];
            cnt++;
          }
        }
        cellEdgeDensity[cy * gw + cx] = cnt > 0 ? sum / cnt : 0;
      }
    }

    // Calibrate from detected people
    const detCells = new Set();
    const crowdEdgeDensities = [];
    const areas = [];

    for (const det of detections) {
      const bx = Math.floor(det.bbox[0] * scale / cellSize);
      const by = Math.floor(det.bbox[1] * scale / cellSize);
      const bx2 = Math.floor((det.bbox[0] + det.bbox[2]) * scale / cellSize);
      const by2 = Math.floor((det.bbox[1] + det.bbox[3]) * scale / cellSize);
      areas.push(det.bbox[2] * det.bbox[3] * scale * scale);
      for (let cy = Math.max(0, by); cy <= Math.min(by2, gh - 1); cy++) {
        for (let cx = Math.max(0, bx); cx <= Math.min(bx2, gw - 1); cx++) {
          detCells.add(cy * gw + cx);
          crowdEdgeDensities.push(cellEdgeDensity[cy * gw + cx]);
        }
      }
    }

    if (crowdEdgeDensities.length === 0 || areas.length === 0) {
      return { detected: detections.length, estimated: 0, total: detections.length, confidence: 1 };
    }

    // Compute threshold: cells with edge density >= 40% of avg crowd cell are "crowd-like"
    const avgCrowdEdge = crowdEdgeDensities.reduce((a, b) => a + b, 0) / crowdEdgeDensities.length;
    const threshold = avgCrowdEdge * 0.4;
    const avgPersonArea = areas.reduce((a, b) => a + b, 0) / areas.length;
    const cellArea = cellSize * cellSize;

    // Count undetected crowd cells
    let undetectedCrowdCells = 0;
    for (let i = 0; i < gw * gh; i++) {
      if (!detCells.has(i) && cellEdgeDensity[i] >= threshold) {
        undetectedCrowdCells++;
      }
    }

    // Estimate additional people: crowd_area / avg_person_area * packing_factor
    const packingFactor = 0.55; // typical for moderately dense crowds
    const additionalPeople = Math.round(
      (undetectedCrowdCells * cellArea) / Math.max(avgPersonArea, 100) * packingFactor
    );

    const total = detections.length + additionalPeople;
    const confidence = additionalPeople === 0
      ? 1
      : Math.max(0.3, Math.min(0.9, detections.length / total));

    return {
      detected: detections.length,
      estimated: additionalPeople,
      total,
      confidence,
      avgPersonArea: Math.round(avgPersonArea),
    };
  } catch (e) {
    console.warn('Density estimation failed:', e);
    return { detected: detections.length, estimated: 0, total: detections.length, confidence: 1 };
  }
}

// ─── Panoramic Tracker ────────────────────────────────────────────────────────

const trackedPeople = [];
let uniqueCount = 0;
let panoramicActive = false;

export function resetPanoramicTracker() {
  trackedPeople.length = 0;
  uniqueCount = 0;
  panoramicActive = true;
}

export function stopPanoramicTracker() {
  panoramicActive = false;
}

export function updatePanoramicCount(detections) {
  const IOU_THRESHOLD = 0.3;
  const DISAPPEAR_FRAMES = 8;

  for (const t of trackedPeople) t.age++;

  for (const det of detections) {
    let matched = false;
    let bestIou = 0;
    let bestTrack = null;

    for (const track of trackedPeople) {
      const iou = computeIou(det.bbox, track.bbox);
      if (iou > bestIou) { bestIou = iou; bestTrack = track; }
    }

    if (bestIou >= IOU_THRESHOLD && bestTrack) {
      bestTrack.bbox = det.bbox;
      bestTrack.age = 0;
      matched = true;
    }

    if (!matched) {
      uniqueCount++;
      trackedPeople.push({ bbox: det.bbox, age: 0, uid: uniqueCount });
    }
  }

  for (let i = trackedPeople.length - 1; i >= 0; i--) {
    if (trackedPeople[i].age > DISAPPEAR_FRAMES) trackedPeople.splice(i, 1);
  }
  return uniqueCount;
}

// ─── Live Continuous Tracker ──────────────────────────────────────────────────

let continuousTracks = [];
let entryCount = 0;
let exitCount = 0;

export function resetContinuousTracker() {
  continuousTracks = [];
  entryCount = 0;
  exitCount = 0;
}

export function updateContinuousCount(detections, frameHeight) {
  const MIDLINE = frameHeight / 2;
  const IOU_THRESHOLD = 0.25;
  const DISAPPEAR_FRAMES = 10;
  // A person moving towards the camera shrinks/slides faster than IoU alone can
  // follow (a 40px-tall box moving 30px per frame drops to ~0.14 overlap), which
  // used to fragment the track and lose the crossing. Fall back to matching the
  // nearest centroid within a distance proportional to the box size.
  const MAX_CENTROID_DIST_FACTOR = 1.5;

  for (const t of continuousTracks) t.age++;

  for (const det of detections) {
    const cy = det.bbox[1] + det.bbox[3] / 2;
    const cx = det.bbox[0] + det.bbox[2] / 2;
    let bestIou = 0;
    let bestTrack = null;
    let bestDist = Infinity;

    for (const track of continuousTracks) {
      const iou = computeIou(det.bbox, track.bbox);
      if (iou > bestIou) { bestIou = iou; bestTrack = track; }
    }

    // Centroid fallback for fast movers
    if (bestIou < IOU_THRESHOLD) {
      for (const track of continuousTracks) {
        const tcx = track.bbox[0] + track.bbox[2] / 2;
        const tcy = track.bbox[1] + track.bbox[3] / 2;
        const dist = Math.hypot(cx - tcx, cy - tcy);
        const scale = Math.min(det.bbox[2], det.bbox[3]) || 1;
        if (dist <= scale * MAX_CENTROID_DIST_FACTOR && dist < bestDist) {
          bestDist = dist;
          bestTrack = track;
        }
      }
    }

    if ((bestIou >= IOU_THRESHOLD || bestDist < Infinity) && bestTrack) {
      const mid = MIDLINE;
      const prevCy = bestTrack.prevCy ?? (bestTrack.bbox[1] + bestTrack.bbox[3] / 2);
      // Count a crossing only when the person has moved to the other side of the
      // midline since the last frame. `crossed` records the side they are now on,
      // so the same person can be counted again if they turn around and re-cross.
      if (prevCy < mid && cy >= mid && bestTrack.crossed !== 'entry') {
        entryCount++; bestTrack.crossed = 'entry';
      } else if (prevCy >= mid && cy < mid && bestTrack.crossed !== 'exit') {
        exitCount++; bestTrack.crossed = 'exit';
      }
      bestTrack.prevCy = cy;
      bestTrack.bbox = det.bbox;
      bestTrack.age = 0;
    } else {
      continuousTracks.push({ bbox: det.bbox, age: 0, crossed: null, prevCy: null });
    }
  }

  continuousTracks = continuousTracks.filter(t => t.age <= DISAPPEAR_FRAMES);
  return { entryCount, exitCount, total: entryCount, inFrame: detections.length };
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

export function drawDetections(canvas, detections, videoWidth, videoHeight, densityInfo = null) {
  const ctx = canvas.getContext('2d');
  const scaleX = canvas.width / videoWidth;
  const scaleY = canvas.height / videoHeight;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Draw detection boxes
  detections.forEach((det, i) => {
    const [x, y, w, h] = det.bbox;
    const sx = x * scaleX;
    const sy = y * scaleY;
    const sw = w * scaleX;
    const sh = h * scaleY;

    // Glow box
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 8;
    ctx.strokeRect(sx, sy, sw, sh);
    ctx.shadowBlur = 0;

    // Corner accents
    const corner = Math.min(12, sw / 3, sh / 3);
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sx, sy + corner); ctx.lineTo(sx, sy); ctx.lineTo(sx + corner, sy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + sw - corner, sy); ctx.lineTo(sx + sw, sy); ctx.lineTo(sx + sw, sy + corner); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy + sh - corner); ctx.lineTo(sx, sy + sh); ctx.lineTo(sx + corner, sy + sh); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + sw - corner, sy + sh); ctx.lineTo(sx + sw, sy + sh); ctx.lineTo(sx + sw, sy + sh - corner); ctx.stroke();

    // Label
    const label = `#${i + 1} ${Math.round(det.score * 100)}%`;
    ctx.fillStyle = '#10b981';
    ctx.font = 'bold 11px Inter, sans-serif';
    const tw = ctx.measureText(label).width;
    const lx = Math.max(0, sx);
    const ly = Math.max(16, sy - 4);
    ctx.fillRect(lx, ly - 14, tw + 8, 16);
    ctx.fillStyle = 'white';
    ctx.fillText(label, lx + 4, ly);
  });

  // Density estimation overlay indicator
  if (densityInfo && densityInfo.estimated > 0) {
    const barW = 200;
    const barH = 6;
    const bx = canvas.width - barW - 16;
    const by = canvas.height - 40;

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(bx - 8, by - 24, barW + 16, 56, 8);
    ctx.fill();

    ctx.fillStyle = '#a855f7';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.fillText(`~${densityInfo.total} estimated (${densityInfo.detected} detected)`, bx, by - 8);

    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.roundRect(bx, by + 4, barW, barH, 3);
    ctx.fill();

    const detRatio = densityInfo.detected / densityInfo.total;
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(bx, by + 4, barW * detRatio, barH, 3);
    ctx.fill();

    ctx.fillStyle = '#a855f7';
    ctx.beginPath();
    ctx.roundRect(bx + barW * detRatio, by + 4, barW * (1 - detRatio), barH, 3);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '9px Inter, sans-serif';
    ctx.fillText(`confidence: ${Math.round(densityInfo.confidence * 100)}%`, bx, by + 24);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function computeIou(a, b) {
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  const ix = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
  const iy = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
  const intersection = ix * iy;
  if (intersection === 0) return 0;
  return intersection / (aw * ah + bw * bh - intersection);
}
