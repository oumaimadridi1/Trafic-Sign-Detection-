// The shared "brain": every source (webcam, upload, video, ESP32) goes through detect()
const path = require('path');
const sharp = require('sharp');
const { settings, FRAMES_DIR } = require('./config');
const db = require('./db');
const detector = require('./detector');
const queue = require('./queue');

// ---------- memory (lost when the server restarts) ----------
let stats;
const trackers = {};

function reset() {
  stats = { sources: {}, classes: {}, latency: [], times: [] };
  Object.keys(trackers).forEach((k) => delete trackers[k]);
}
reset();

function makeTracker() {
  return { lastSaved: {}, recent: [] };
}

// Save a frame only if a sign is new, or was last saved more than `cooldown` seconds ago
function shouldSave(tracker, labels, now) {
  const fresh = labels.filter((l) => now - (tracker.lastSaved[l] ?? -1e9) >= settings.cooldown);
  if (fresh.length) labels.forEach((l) => (tracker.lastSaved[l] = now));
  return fresh.length > 0;
}

// A speed limit counts only when it was seen in 3 of the last 5 frames
function stableSpeed(tracker, dets) {
  const speed = dets.find((d) => d.label.toLowerCase().includes('speed'));
  tracker.recent.push(speed ? speed.label : null);
  if (tracker.recent.length > 5) tracker.recent.shift();
  const counts = {};
  tracker.recent.forEach((l) => l && (counts[l] = (counts[l] || 0) + 1));
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  return best && counts[best] >= 3 ? best : null;
}

function addStats(source, dets, ms, saved) {
  const s = (stats.sources[source] ||= { total: 0, with_det: 0, saved: 0 });
  s.total++;
  if (dets.length) s.with_det++;
  if (saved) s.saved++;
  dets.forEach((d) => {
    const c = (stats.classes[d.label] ||= { n: 0, confSum: 0 });
    c.n++;
    c.confSum += d.conf;
  });
  stats.latency.push(ms);
  stats.times.push(Date.now() / 1000);
  if (stats.latency.length > 300) stats.latency.shift();
  if (stats.times.length > 60) stats.times.shift();
}

function snapshot() {
  const list = Object.values(stats.sources);
  const sum = (key) => list.reduce((total, s) => total + s[key], 0);
  const total = sum('total');
  const t = stats.times;
  let fps = 0;
  if (t.length > 1 && Date.now() / 1000 - t[t.length - 1] < 3) fps = (t.length - 1) / (t[t.length - 1] - t[0]);
  const lat = [...stats.latency].sort((a, b) => a - b);
  const avg = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : 0;
  return {
    frames_total: total,
    frames_with_signs: sum('with_det'),
    frames_ignored: total - sum('with_det'),
    frames_saved: sum('saved'),
    fps: Math.round(fps * 10) / 10,
    latency_avg_ms: Math.round(avg * 10) / 10,
    latency_p95_ms: lat.length ? Math.round(lat[Math.ceil(lat.length * 0.95) - 1] * 10) / 10 : 0,
    by_source: stats.sources,
    classes: Object.entries(stats.classes)
      .map(([label, c]) => ({ label, n: c.n, avg_conf: Math.round((c.confSum / c.n) * 1000) / 1000 }))
      .sort((a, b) => b.n - a.n),
  };
}

// ---------- detection ----------
// mode: 'auto'   = save when a sign is new (uses the cooldown)
//       'dets'   = save when there is a sign
//       'always' = save every frame
//       'none'   = never save
async function detect(buf, source, mode = 'auto', extra = {}) {
  let size;
  try { size = await sharp(buf).metadata(); }
  catch {
    const err = new Error('Could not read the image (send a JPEG or PNG)');
    err.status = 400;
    throw err;
  }
  if (size.orientation > 1) { // a phone photo saved sideways: turn it the right way up once
    buf = await sharp(buf).rotate().jpeg({ quality: 95 }).toBuffer();
    size = await sharp(buf).metadata();
  }

  // one tracker per source, and per device (so two ESP32 do not mix their speed signs)
  const key = source + (extra.device ? ':' + extra.device : '');
  const tracker = extra.tracker || (trackers[key] ||= makeTracker());
  const now = extra.now ?? Date.now() / 1000;
  const model = detector.current;

  // the analysis waits for its turn, and is done together with the other images that arrived at the same time
  // (ms = the time the model needed for that whole group)
  const { dets, ms, batch } = await queue.analyse(model, buf, settings.conf);

  let save = mode === 'always' || (mode === 'dets' && dets.length > 0);
  if (mode === 'auto') {
    save = dets.length > 0 && settings.save && shouldSave(tracker, dets.map((d) => d.label), now);
  }

  let frameId = null;
  if (save) {
    const file = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
    await sharp(buf).jpeg({ quality: 90 }).toFile(path.join(FRAMES_DIR, file));
    frameId = await db.addFrame(
      { source, model: model.name, width: size.width, height: size.height, path: file, video_t: extra.videoT },
      dets
    );
  }

  const stable = stableSpeed(tracker, dets);
  addStats(source, dets, ms, frameId !== null);

  return {
    width: size.width,
    height: size.height,
    detections: dets,
    ms: Math.round(ms * 10) / 10,
    batch,
    saved_frame_id: frameId,
    stable_speed: stable,
    model: model.name,
  };
}

module.exports = { detect, makeTracker, snapshot, reset };