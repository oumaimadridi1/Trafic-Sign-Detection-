// Everything that sends a picture to the model: webcam, upload, video, ESP32
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const express = require('express');
const multer = require('multer');
const ffmpegPath = require('ffmpeg-static') || 'ffmpeg';
const { settings, UPLOADS_DIR } = require('../config');
const detect = require('../detect');
const queue = require('../queue');
const db = require('../db');
const detector = require('../detector');

const router = express.Router();
const rawImage = express.raw({ type: () => true, limit: '30mb' }); // the body IS the picture
const upload = multer({ dest: UPLOADS_DIR });

// Webcam, image upload and compare all use this one
router.post('/api/frame', rawImage, async (req, res) => {
  res.json(await detect.detect(req.body, req.query.source || 'upload', req.query.mode || 'auto'));
});

// Lab-style endpoint: { image: "<base64>" } -> { objects, processing_time }
router.post('/detect', async (req, res) => {
  const start = Date.now();
  const buf = Buffer.from(String(req.body.image || '').split(',').pop(), 'base64');
  const r = await detect.detect(buf, 'upload', 'none');
  const objects = r.detections.map((d) => ({
    label: d.label,
    confidence: d.conf,
    bbox: [d.x1 * r.width, d.y1 * r.height, d.x2 * r.width, d.y2 * r.height].map(Math.round),
  }));
  res.json({ objects, processing_time: (Date.now() - start) / 1000 });
});

// ---------- ESP32-CAM ----------
let esp32 = { n: 0, ts: 0, jpeg: null, result: null };

router.post('/ingest', rawImage, async (req, res) => {
  const device = req.query.device || req.ip; // ?device=cam1 tells the cameras apart
  const r = await detect.detect(req.body, 'esp32', 'auto', { device });
  esp32 = { n: esp32.n + 1, ts: Date.now() / 1000, jpeg: req.body, result: r };
  const m = r.stable_speed && r.stable_speed.match(/\d+/);
  res.json({ // a small reply, easy to read on a microcontroller
    ok: true,
    count: r.detections.length,
    speed: m ? Number(m[0]) : null,
    alert: r.stable_speed !== null,
    ms: r.ms,
    objects: r.detections.slice(0, 3).map((d) => ({ label: d.label, conf: Math.round(d.conf * 100) / 100 })),
  });
});

router.get('/api/esp32/latest.json', (req, res) => {
  res.json({ n: esp32.n, age_s: esp32.ts ? Math.round((Date.now() / 1000 - esp32.ts) * 10) / 10 : null, result: esp32.result });
});

router.get('/api/esp32/latest.jpg', (req, res) => {
  if (!esp32.jpeg) return res.status(404).json({ detail: 'no frame received yet' });
  res.set('Cache-Control', 'no-store').type('jpeg').send(esp32.jpeg);
});

// ---------- video upload (analysed in the background) ----------
const jobs = {};

// Cuts the video into pictures with ffmpeg, then sends each one to the model
async function analyseVideo(job, file) {
  const dir = path.join(UPLOADS_DIR, job.id + '_pictures');
  try {
    fs.mkdirSync(dir, { recursive: true });
    job.status = 'running';
    await new Promise((resolve, reject) => {
      const p = spawn(ffmpegPath, ['-i', file, '-vf', `fps=${job.sample_fps}`, '-q:v', '3', path.join(dir, '%05d.jpg')]);
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Could not open this video file'))));
    });

    const pictures = fs.readdirSync(dir).sort();
    const tracker = detect.makeTracker();
    for (let i = 0; i < pictures.length && !job.cancel; i++) {
      const t = i / job.sample_fps; // time in the video, in seconds
      const r = await detect.detect(fs.readFileSync(path.join(dir, pictures[i])), 'video', 'auto', { tracker, now: t, videoT: t });
      job.processed++;
      if (r.detections.length) job.with_signs++;
      if (r.saved_frame_id) {
        job.last_frame_id = r.saved_frame_id;
        job.events.push({ t: Math.round(t * 10) / 10, label: r.detections[0].label, conf: r.detections[0].conf, frame_id: r.saved_frame_id });
      }
      job.progress = (i + 1) / pictures.length;
    }
    job.status = job.cancel ? 'cancelled' : 'done';
  } catch (e) {
    job.status = 'error';
    job.error = e.message;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(file, { force: true });
  }
}

router.post('/api/video', upload.single('file'), (req, res) => {
  const job = {
    id: path.basename(req.file.path), status: 'queued', progress: 0, processed: 0, with_signs: 0,
    events: [], last_frame_id: null, filename: req.file.originalname, sample_fps: Number(req.body.sample_fps) || 5,
  };
  jobs[job.id] = job;
  analyseVideo(job, req.file.path); // no await: it keeps running after we answer
  res.json({ job: job.id });
});

router.get('/api/video/:id', (req, res) => {
  const job = jobs[req.params.id];
  if (!job) return res.status(404).json({ detail: 'unknown job' });
  res.json(job);
});

router.post('/api/video/:id/cancel', (req, res) => {
  if (jobs[req.params.id]) jobs[req.params.id].cancel = true;
  res.json({ ok: true });
});

// ---------- settings and statistics ----------
router.post('/api/settings', (req, res) => {
  const { conf, cooldown, save } = req.body;
  if (conf !== undefined) settings.conf = Math.min(0.95, Math.max(0.05, Number(conf)));
  if (cooldown !== undefined) settings.cooldown = Math.min(60, Math.max(0, Number(cooldown)));
  if (save !== undefined) settings.save = Boolean(save);
  res.json(settings);
});

router.get('/api/stats', async (req, res) => {
  res.json({ session: detect.snapshot(), queue: queue.status(), db: await db.totals(), settings, model: detector.current.name, demo: detector.current.isDemo });
});

router.post('/api/stats/reset', (req, res) => {
  detect.reset();
  res.json({ ok: true });
});

module.exports = router;
