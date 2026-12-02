const os = require('os');
const path = require('path');
const fs = require('fs');

// The database and the saved pictures live OUTSIDE the project, in your user folder
// (Windows: C:\Users\<you>\Alama). Set ALAMA_DATA to use another folder.
const DATA_DIR = process.env.ALAMA_DATA || path.join(os.homedir(), 'Alama');
const FRAMES_DIR = path.join(DATA_DIR, 'frames');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const MODELS_DIR = path.join(__dirname, 'models');

fs.mkdirSync(FRAMES_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Changed live from the sliders in the dashboard
const settings = { conf: 0.4, cooldown: 3, save: true };

module.exports = {
  PORT: 8000,
  IMGSZ: Number(process.env.IMGSZ) || 960, // must match the imgsz used when exporting the model
  DATA_DIR, FRAMES_DIR, UPLOADS_DIR, MODELS_DIR, settings,
};
