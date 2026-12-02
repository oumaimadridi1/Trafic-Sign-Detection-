const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const ort = require('onnxruntime-node');
const { MODELS_DIR, IMGSZ } = require('./config');
const { MAX_BATCH } = require('./queue');

const DEFAULT_NAMES = [
  'give way', 'no entry', 'no parking', 'no stopping', 'no trucks',
  'no vehicles carrying dangerous goods', 'no vehicles carrying explosives',
  'no vehicles carrying water pollutants', 'parking zone', 'pay parking zone',
  'pedestrian crossing ahead', 'road works', 'roundabout',
  'speed limit 30', 'speed limit 50', 'turn right',
];

// The class names, in the same order as your training data.yaml (models/classes.json)
function readNames() {
  try { return JSON.parse(fs.readFileSync(path.join(MODELS_DIR, 'classes.json'), 'utf8')); }
  catch { return DEFAULT_NAMES; }
}

// current = { name, device, names, isDemo, predict(buffer, conf) -> detections }
let current = null;
let loadError = '';

// Bilinear resize, written like OpenCV does it (the same formula Ultralytics uses)
function resize(src, W, H, newW, newH) {
  if (W === newW && H === newH) return src;
  const out = Buffer.alloc(newW * newH * 3);
  for (let y = 0; y < newH; y++) {
    const fy = Math.max(0, ((y + 0.5) * H) / newH - 0.5);
    const y0 = Math.min(H - 1, Math.floor(fy));
    const y1 = Math.min(H - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < newW; x++) {
      const fx = Math.max(0, ((x + 0.5) * W) / newW - 0.5);
      const x0 = Math.min(W - 1, Math.floor(fx));
      const x1 = Math.min(W - 1, x0 + 1);
      const wx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const up = src[(y0 * W + x0) * 3 + c] * (1 - wx) + src[(y0 * W + x1) * 3 + c] * wx;
        const down = src[(y1 * W + x0) * 3 + c] * (1 - wx) + src[(y1 * W + x1) * 3 + c] * wx;
        out[(y * newW + x) * 3 + c] = Math.round(up * (1 - wy) + down * wy);
      }
    }
  }
  return out;
}

// ---------- second look ----------
// A small sign is often misread (a 50 seen as 100). Zoomed in, the model reads it much better.
// So for each speed limit it is not sure about, we cut a square around it, look again, and keep the better answer.
const REFINE = process.env.SECOND_LOOK !== '0'; // SECOND_LOOK=0 turns it off
const SURE_ENOUGH = 0.85;

async function secondLook(buf, dets, look) {
  const { width: W, height: H } = await sharp(buf).metadata();
  for (const d of dets) {
    if (!d.label.startsWith('speed limit') || d.conf >= SURE_ENOUGH) continue;

    // a square around the sign, 2.5 times bigger than its box (kept inside the picture)
    const side = Math.round(2.5 * Math.max((d.x2 - d.x1) * W, (d.y2 - d.y1) * H));
    const cx = ((d.x1 + d.x2) / 2) * W;
    const cy = ((d.y1 + d.y2) / 2) * H;
    const left = Math.max(0, Math.round(cx - side / 2));
    const top = Math.max(0, Math.round(cy - side / 2));
    const width = Math.min(side, W - left);
    const height = Math.min(side, H - top);
    if (width < 8 || height < 8) continue;

    const crop = await sharp(buf, { ignoreIcc: true }).extract({ left, top, width, height }).png().toBuffer();
    const again = await look(crop, 0.05);

    // the speed limit in the middle of the zoomed picture, the surest one
    const inMiddle = again.filter((a) => {
      const x = (a.x1 + a.x2) / 2;
      const y = (a.y1 + a.y2) / 2;
      return a.label.startsWith('speed limit') && Math.abs(x - (cx - left) / width) < 0.25 && Math.abs(y - (cy - top) / height) < 0.25;
    });
    const best = inMiddle.sort((a, b) => b.conf - a.conf)[0];
    if (best && best.conf > d.conf) {
      d.label = best.label;
      d.cls_id = best.cls_id;
      d.conf = best.conf;
    }
  }
  return dets;
}

// ---------- real model (YOLOv8 exported to ONNX) ----------
async function loadOnnx(name) {
  const file = path.join(MODELS_DIR, name);
  // Use the GPU through DirectML when this machine supports it, otherwise the CPU (CPU_ONLY=1 forces the CPU)
  const hasGpu = !process.env.CPU_ONLY && ort.listSupportedBackends().some((b) => b.name === 'dml');
  let session;
  let device = 'CPU';
  if (hasGpu) {
    try {
      session = await ort.InferenceSession.create(file, { executionProviders: ['dml', 'cpu'] });
      device = 'GPU (DirectML)';
    } catch { /* fall back to the CPU below */ }
  }
  session ||= await ort.InferenceSession.create(file);
  const names = readNames();
  const shape = session.inputMetadata?.[0]?.shape; // [1, 3, size, size]
  const size = Number(shape?.[2]) > 0 ? Number(shape[2]) : IMGSZ;

  // Resize the picture to size x size, keeping its shape (grey bars around it).
  // Same recipe as Ultralytics, so the scores match what you saw in Python.
  async function letterbox(buf) {
    // ignoreIcc: OpenCV (Ultralytics) does not use the colour profile of a screenshot, so we do not either
    const raw = await sharp(buf, { ignoreIcc: true }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const W = raw.info.width;
    const H = raw.info.height;
    const scale = Math.min(size / W, size / H);
    const newW = Math.round(W * scale);
    const newH = Math.round(H * scale);
    const small = resize(raw.data, W, H, newW, newH);
    const top = Math.round((size - newH) / 2 - 0.1);
    const left = Math.round((size - newW) / 2 - 0.1);
    const data = Buffer.alloc(size * size * 3, 114); // grey everywhere, the picture is pasted on top
    for (let y = 0; y < newH; y++) {
      small.copy(data, ((y + top) * size + left) * 3, y * newW * 3, (y + 1) * newW * 3);
    }
    return { data, newW, newH, padX: left, padY: top };
  }

  // One look at several pictures with ONE model run: returns, for each picture, the signs found (boxes in 0..1)
  async function lookBatch(bufs, confs) {
    // 1. the pictures the model will see
    const prepared = [];
    for (const buf of bufs) prepared.push(await letterbox(buf));

    // 2. pixels -> numbers between 0 and 1, channels first (RRR... GGG... BBB...), all pictures one after the other
    const n = size * size;
    const input = new Float32Array(prepared.length * 3 * n);
    prepared.forEach(({ data }, k) => {
      const o = k * 3 * n;
      for (let i = 0; i < n; i++) {
        input[o + i] = data[i * 3] / 255;
        input[o + n + i] = data[i * 3 + 1] / 255;
        input[o + 2 * n + i] = data[i * 3 + 2] / 255;
      }
    });

    // 3. run the model. Output shape: [pictures, 4 + number of classes, number of boxes]
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [prepared.length, 3, size, size]) });
    const t = out[session.outputNames[0]];
    const [, rows, count] = t.dims;
    const nc = rows - 4;

    // 4. for each picture: keep the boxes that are sure enough, convert back to the original picture (0..1)
    const clamp = (v) => Math.min(1, Math.max(0, v));
    return prepared.map(({ newW, newH, padX, padY }, k) => {
      const d = t.data.subarray(k * rows * count, (k + 1) * rows * count);
      const boxes = [];
      for (let i = 0; i < count; i++) {
        let best = 0;
        let cls = 0;
        for (let c = 0; c < nc; c++) {
          const s = d[(4 + c) * count + i];
          if (s > best) { best = s; cls = c; }
        }
        if (best < confs[k]) continue;
        const cx = d[i], cy = d[count + i], w = d[2 * count + i], h = d[3 * count + i];
        boxes.push({
          cls_id: cls, label: names[cls] ?? `class ${cls}`, conf: best,
          x1: clamp((cx - w / 2 - padX) / newW), y1: clamp((cy - h / 2 - padY) / newH),
          x2: clamp((cx + w / 2 - padX) / newW), y2: clamp((cy + h / 2 - padY) / newH),
        });
      }
      return nms(boxes);
    });
  }

  // One look at one picture
  const look = async (buf, conf) => (await lookBatch([buf], [conf]))[0];

  // The first look, then a second look at the speed limits the model is not sure about
  async function predict(buf, conf) {
    const dets = await look(buf, conf);
    return REFINE ? secondLook(buf, dets, look) : dets;
  }

  // Several pictures at once. A model exported with a fixed batch of 1 cannot take several: one by one then.
  // If the GPU runs out of memory, the batch is cut in two (and the limit is lowered).
  const shape0 = session.inputMetadata?.[0]?.shape?.[0];
  const model = { name, device, names, size, isDemo: false, predict, letterbox, maxBatch: Number(shape0) > 0 ? 1 : MAX_BATCH };

  model.predictBatch = async (bufs, confs) => {
    let all = [];
    if (bufs.length > 1 && model.maxBatch > 1) {
      try { all = await lookBatch(bufs, confs); }
      catch (e) {
        model.maxBatch = Math.max(1, Math.floor(bufs.length / 2));
        console.warn(`Batch of ${bufs.length} failed (${e.message}). New limit: ${model.maxBatch}. Retrying one by one.`);
        all = [];
      }
    }
    for (let k = all.length; k < bufs.length; k++) all.push(await look(bufs[k], confs[k]));
    if (REFINE) for (let k = 0; k < bufs.length; k++) await secondLook(bufs[k], all[k], look);
    return all;
  };
  return model;
}

// Non-maximum suppression: when several boxes cover the same sign, keep the best one
function nms(boxes, maxOverlap = 0.45) {
  boxes.sort((a, b) => b.conf - a.conf);
  const kept = [];
  for (const b of boxes) {
    if (!kept.some((k) => k.cls_id === b.cls_id && overlap(k, b) > maxOverlap)) kept.push(b);
  }
  return kept;
}

function overlap(a, b) { // intersection over union
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter);
}

// ---------- demo model (FAKE results, only to try the screens) ----------
function demoModel() {
  const names = readNames();
  async function predict(buf, conf) {
    const { data } = await sharp(buf).resize(8, 8, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let sum = 0;
    let red = 0;
    for (let i = 0; i < data.length; i += 3) { red += data[i]; sum += data[i] + data[i + 1] + data[i + 2]; }
    if (sum / data.length < 12) return []; // a very dark picture has no sign
    const k = Math.floor(red / 64) % names.length; // the colour of the picture picks the class
    const c = 0.55 + (data[0] / 255) * 0.44;
    const dets = [];
    if (c >= conf) dets.push({ cls_id: k, label: names[k], conf: c, x1: 0.55, y1: 0.25, x2: 0.7, y2: 0.5 });
    return dets;
  }
  const predictBatch = async (bufs, confs) => {
    const all = [];
    for (let k = 0; k < bufs.length; k++) all.push(await predict(bufs[k], confs[k]));
    return all;
  };
  return { name: 'DEMO (fake)', device: 'demo mode, no model', names, isDemo: true, predict, predictBatch, maxBatch: MAX_BATCH };
}

// ---------- choosing the model ----------
function listModels() {
  return fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith('.onnx')).sort();
}

async function use(name) {
  current = name === '__demo__' ? demoModel() : await loadOnnx(name);
  if (!current.isDemo) loadError = '';
}

// Called once when the server starts
async function init(forceDemo) {
  const files = listModels();
  const pick = ['best_v1.onnx', 'best.onnx'].find((f) => files.includes(f)) || files[0];
  if (forceDemo) return use('__demo__');
  if (!pick) { loadError = 'No .onnx file found in server/models'; return use('__demo__'); }
  try { await use(pick); }
  catch (e) { loadError = `Could not load ${pick}: ${e.message}`; await use('__demo__'); }
}

module.exports = { secondLook, init, use, listModels, get current() { return current; }, get loadError() { return loadError; } };