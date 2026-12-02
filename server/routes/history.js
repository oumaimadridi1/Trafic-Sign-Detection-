// Saved frames: list, open, mark as wrong/missed, compare, and export
const fs = require('fs');
const path = require('path');
const express = require('express');
const AdmZip = require('adm-zip');
const { FRAMES_DIR } = require('../config');
const db = require('../db');
const detector = require('../detector');
const detect = require('../detect');
const { annotate } = require('../draw');

const router = express.Router();

// The filters of the History page arrive in the URL: ?label=...&source=...
const filtersOf = (q) => ({
  label: q.label, source: q.source, model: q.model, flag: q.flag,
  min_conf: q.min_conf, date_from: q.date_from, date_to: q.date_to,
});

async function frameOr404(req, res) {
  const frame = await db.getFrame(Number(req.params.id));
  if (!frame) res.status(404).json({ detail: 'frame not found' });
  return frame;
}

router.get('/api/history', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 40, 200);
  res.json(await db.history(filtersOf(req.query), limit, Number(req.query.offset) || 0));
});

router.get('/api/frame/:id', async (req, res) => {
  const frame = await frameOr404(req, res);
  if (frame) res.json(frame);
});

router.get('/api/frame/:id/image', async (req, res) => {
  const frame = await frameOr404(req, res);
  if (frame) res.sendFile(path.join(FRAMES_DIR, frame.path));
});

router.get('/api/frame/:id/annotated', async (req, res) => {
  const frame = await frameOr404(req, res);
  if (!frame) return;
  const img = await annotate(path.join(FRAMES_DIR, frame.path), frame.detections, Number(req.query.w) || 640);
  res.type('jpeg').send(img);
});

router.post('/api/frame/:id/flag', async (req, res) => {
  const { flag } = req.body; // 'ok', 'missed' or null
  if (![null, 'ok', 'missed'].includes(flag)) return res.status(400).json({ detail: 'flag must be ok, missed or null' });
  await db.setFlag(Number(req.params.id), flag);
  res.json({ ok: true });
});

router.post('/api/detection/:id/wrong', async (req, res) => {
  await db.setWrong(Number(req.params.id), req.body.wrong);
  res.json({ ok: true });
});

router.delete('/api/frame/:id', async (req, res) => {
  const file = await db.deleteFrame(Number(req.params.id));
  if (file) fs.rmSync(path.join(FRAMES_DIR, file), { force: true });
  res.json({ ok: true });
});

// ---------- compare two frames ----------
function bestPerLabel(frame) { // for each class: how many boxes and the best confidence
  const out = {};
  for (const d of frame.detections) {
    if (d.wrong) continue;
    const o = (out[d.label] ||= { n: 0, max: 0 });
    o.n++;
    o.max = Math.max(o.max, d.conf);
  }
  return out;
}

router.get('/api/compare', async (req, res) => {
  const a = await db.getFrame(Number(req.query.a));
  const b = await db.getFrame(Number(req.query.b));
  if (!a || !b) return res.status(404).json({ detail: 'frame not found' });
  const A = bestPerLabel(a);
  const B = bestPerLabel(b);
  const labels = [...new Set([...Object.keys(A), ...Object.keys(B)])].sort();
  const rows = labels.map((label) => ({
    label,
    a_n: A[label]?.n || 0, b_n: B[label]?.n || 0,
    a_conf: A[label]?.max ?? null, b_conf: B[label]?.max ?? null,
    delta: A[label] && B[label] ? B[label].max - A[label].max : null,
    status: A[label] && B[label] ? 'both' : A[label] ? 'only_a' : 'only_b',
  }));
  const summary = (f) => ({
    id: f.id, ts_iso: f.ts_iso, source: f.source, model: f.model,
    n_det: f.detections.filter((d) => !d.wrong).length, max_conf: f.max_conf,
  });
  res.json({ a: summary(a), b: summary(b), rows });
});

// ---------- exports ----------
const quote = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

router.get('/api/history.csv', async (req, res) => {
  const lines = ['frame_id,time,source,model,video_time_s,frame_flag,label,confidence,x1,y1,x2,y2,marked_wrong'];
  for (const f of await db.allFrames(filtersOf(req.query))) {
    for (const d of f.detections) {
      lines.push([f.id, f.ts_iso, f.source, f.model, f.video_t, f.flag, d.label, d.conf, d.x1, d.y1, d.x2, d.y2, d.wrong].map(quote).join(','));
    }
  }
  res.set('Content-Disposition', 'attachment; filename=detections.csv').type('csv').send(lines.join('\n'));
});

// Frames + YOLO label files (wrong boxes removed): upload to Roboflow, fix, retrain
router.get('/api/export/dataset.zip', async (req, res) => {
  const names = detector.current.names;
  const zip = new AdmZip();
  const review = [];
  for (const f of await db.allFrames(filtersOf(req.query))) {
    const file = path.join(FRAMES_DIR, f.path);
    if (!fs.existsSync(file)) continue;
    const name = `frame_${String(f.id).padStart(6, '0')}`;
    const labels = f.detections.filter((d) => !d.wrong).map((d) =>
      `${d.cls_id} ${(d.x1 + d.x2) / 2} ${(d.y1 + d.y2) / 2} ${d.x2 - d.x1} ${d.y2 - d.y1}`);
    zip.addFile(`images/${name}.jpg`, fs.readFileSync(file));
    zip.addFile(`labels/${name}.txt`, Buffer.from(labels.join('\n') + '\n'));
    if (f.flag === 'missed' || f.detections.some((d) => d.wrong)) review.push(name);
  }
  zip.addFile('data.yaml', Buffer.from(`names: ${JSON.stringify(names)}\nnc: ${names.length}\n`));
  zip.addFile('needs_review.txt', Buffer.from('Frames to fix in Roboflow (missed sign or wrong detection):\n' + review.join('\n') + '\n'));
  res.set('Content-Disposition', 'attachment; filename=dashboard_dataset.zip').type('zip').send(zip.toBuffer());
});

// A page you can print to PDF (Ctrl+P)
router.get('/api/report', async (req, res) => {
  const s = detect.snapshot();
  const t = await db.totals();
  const recent = (await db.history({}, 12, 0)).items;
  const rows = t.by_class.map((c) => `<tr><td>${c.label}</td><td>${c.n}</td><td>${c.avg_conf}</td></tr>`).join('');
  const pics = recent.map((f) => `<figure><img src="/api/frame/${f.id}/annotated?w=480"><figcaption>#${f.id} ${f.ts_iso} (${f.source})</figcaption></figure>`).join('');
  res.send(`<!doctype html><meta charset="utf-8"><title>Session report</title>
<style>body{font:14px system-ui;max-width:900px;margin:30px auto}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 10px;text-align:left}figure{display:inline-block;margin:6px;width:280px}img{width:100%}</style>
<button onclick="print()">Print / Save as PDF</button>
<h1>Alama: session report</h1>
<p>Model: <b>${detector.current.name}</b>${detector.current.isDemo ? ' (demo, fake results)' : ''}</p>
<p>Frames processed: <b>${s.frames_total}</b>, with signs: <b>${s.frames_with_signs}</b>, ignored: <b>${s.frames_ignored}</b>, saved: <b>${s.frames_saved}</b>.
Average latency: <b>${s.latency_avg_ms} ms</b>.</p>
<p>Saved in history: ${t.frames_saved} frames, ${t.detections_saved} detections, ${t.wrong_marked} marked wrong, ${t.missed_marked} with a missed sign.</p>
<table><tr><th>Class</th><th>Detections</th><th>Average confidence</th></tr>${rows}</table>
<h2>Latest saved frames</h2>${pics}`);
});

module.exports = router;
