const { MongoClient } = require('mongodb');

// MongoDB runs as its own program on your PC. Default address of a local MongoDB:
const URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017';

const client = new MongoClient(URL, { serverSelectionTimeoutMS: 4000 });
let frames, counters;

// Called once when the server starts
async function connect() {
  await client.connect();
  const db = client.db('alama');
  frames = db.collection('frames');     // one document per frame, its detections are inside it
  counters = db.collection('counters'); // gives the next number: 1, 2, 3...
  await frames.createIndex({ ts: -1 });
}

async function nextId(name) {
  const r = await counters.findOneAndUpdate({ _id: name }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  return r.n;
}

const NO_ID = { projection: { _id: 0 } }; // hide MongoDB's own _id, the app uses "id"

// Save one frame and its detections, returns the new frame id
async function addFrame(f, dets) {
  const ts = Date.now() / 1000;
  const id = await nextId('frames');
  const detections = [];
  for (const d of dets) {
    detections.push({ id: await nextId('detections'), cls_id: d.cls_id, label: d.label, conf: d.conf,
                      x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, wrong: 0 });
  }
  await frames.insertOne({
    id, ts, ts_iso: new Date(ts * 1000).toLocaleString('sv-SE'), // 2026-11-28 18:53:00
    source: f.source, model: f.model, width: f.width, height: f.height,
    n_det: dets.length, max_conf: Math.max(0, ...dets.map((d) => d.conf)),
    path: f.path, video_t: f.video_t ?? null, flag: null, note: null,
    detections: detections.sort((a, b) => b.conf - a.conf),
  });
  return id;
}

// Turns the filters of the History page into a MongoDB query
function where(f) {
  const q = {};
  if (f.source) q.source = f.source;
  if (f.model) q.model = f.model;
  if (f.flag === 'wrong') q['detections.wrong'] = 1;
  else if (f.flag === 'none') { q.flag = null; q['detections.wrong'] = { $ne: 1 }; }
  else if (f.flag) q.flag = f.flag;
  if (f.label) q['detections.label'] = f.label;
  if (Number(f.min_conf) > 0) q['detections.conf'] = { $gte: Number(f.min_conf) };
  if (f.date_from) q.ts_iso = { $gte: f.date_from + ' 00:00:00' };
  if (f.date_to) q.ts_iso = { ...q.ts_iso, $lte: f.date_to + ' 23:59:59' };
  return q;
}

async function history(filters, limit, offset) {
  const q = where(filters);
  const total = await frames.countDocuments(q);
  const items = await frames.find(q, NO_ID).sort({ ts: -1, id: -1 }).skip(offset).limit(limit).toArray();
  return { total, items };
}

function allFrames(filters) {
  return frames.find(where(filters), NO_ID).sort({ ts: 1 }).toArray();
}

function getFrame(id) {
  return frames.findOne({ id }, NO_ID);
}

function setFlag(id, flag) {
  return frames.updateOne({ id }, { $set: { flag } });
}

async function setWrong(detectionId, wrong) {
  const frame = await frames.findOne({ 'detections.id': detectionId });
  if (!frame) return;
  frame.detections.find((d) => d.id === detectionId).wrong = wrong ? 1 : 0;
  await frames.updateOne({ id: frame.id }, { $set: { detections: frame.detections } });
}

// Returns the picture file name so the caller can delete it too
async function deleteFrame(id) {
  const row = await frames.findOneAndDelete({ id });
  return row ? row.path : null;
}

async function totals() {
  const all = await frames.find({}, NO_ID).toArray();
  const byClass = {};
  let detections = 0, wrong = 0;
  for (const f of all) {
    for (const d of f.detections) {
      detections++;
      if (d.wrong) { wrong++; continue; }
      byClass[d.label] = byClass[d.label] || { label: d.label, n: 0, sum: 0 };
      byClass[d.label].n++;
      byClass[d.label].sum += d.conf;
    }
  }
  return {
    frames_saved: all.length,
    detections_saved: detections,
    wrong_marked: wrong,
    missed_marked: all.filter((f) => f.flag === 'missed').length,
    by_class: Object.values(byClass).sort((a, b) => b.n - a.n)
      .map((c) => ({ label: c.label, n: c.n, avg_conf: Math.round((c.sum / c.n) * 1000) / 1000 })),
    models: [...new Set(all.map((f) => f.model).filter(Boolean))],
  };
}

module.exports = { connect, addFrame, history, allFrames, getFrame, setFlag, setWrong, deleteFrame, totals };
