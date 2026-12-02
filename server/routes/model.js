// Which model is running, switching models, and the model quality numbers
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const sharp = require('sharp');
const { MODELS_DIR, settings } = require('../config');
const detector = require('../detector');
const detect = require('../detect');

const router = express.Router();

// The address of this PC on your WiFi (the ESP32 needs it)
function localIps() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

router.get('/api/info', (req, res) => {
  const m = detector.current;
  res.json({
    model: m.name, demo: m.isDemo, load_error: detector.loadError, device: m.device,
    classes: m.names, models: detector.listModels(), ips: localIps(), settings,
  });
});

router.post('/api/models/select', async (req, res) => {
  const name = req.body.name;
  if (name !== '__demo__' && !detector.listModels().includes(name)) return res.status(404).json({ detail: 'Model file not found' });
  await detector.use(name);
  detect.reset();
  res.json({ model: detector.current.name, demo: detector.current.isDemo });
});

// The numbers live in models/<model name>.metrics.json (see the README)
router.get('/api/model-metrics', (req, res) => {
  const m = detector.current;
  let file = path.join(MODELS_DIR, m.name.replace(/\.onnx$/, '') + '.metrics.json');
  if (m.isDemo) { // in demo mode, show the first metrics file so the page can be previewed
    const any = fs.readdirSync(MODELS_DIR).find((f) => f.endsWith('.metrics.json'));
    file = any ? path.join(MODELS_DIR, any) : file;
  }
  const metrics = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const assets = {};
  for (const n of ['confusion_matrix.png', 'results.png', 'PR_curve.png']) {
    if (fs.existsSync(path.join(MODELS_DIR, 'assets', n))) assets[n] = `/api/model-asset/${n}`;
  }
  res.json({ metrics, assets, model: m.name });
});

router.get('/api/model-asset/:name', (req, res) => {
  res.sendFile(path.join(MODELS_DIR, 'assets', path.basename(req.params.name)));
});

// For checking: the exact picture the model receives (grey bars included)
router.post('/api/debug/letterbox', express.raw({ type: () => true, limit: '30mb' }), async (req, res) => {
  const model = detector.current;
  if (!model.letterbox) return res.status(400).json({ detail: 'The demo model has no real input picture' });
  const { data } = await model.letterbox(req.body);
  res.type('png').send(await sharp(data, { raw: { width: model.size, height: model.size, channels: 3 } }).png().toBuffer());
});

module.exports = router;
