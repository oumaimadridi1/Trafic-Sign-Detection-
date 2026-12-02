const fs = require('fs');
const path = require('path');
const express = require('express');
const { PORT, DATA_DIR } = require('./config');
const db = require('./db');
const detector = require('./detector');

const app = express();
app.use(express.json({ limit: '30mb' }));

app.use(require('./routes/detection'));
app.use(require('./routes/history'));
app.use(require('./routes/model'));

// After "npm run build" in the client folder, the server also shows the dashboard itself
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) app.use(express.static(dist));

// Any error ends up here and is sent as { detail: "..." }
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.status || 500).json({ detail: err.message });
});

async function start() {
  try {
    await db.connect();
  } catch (e) {
    console.log('\n  Cannot reach MongoDB. Install it and make sure it is running (see README).\n  ' + e.message + '\n');
    process.exit(1);
  }
  await detector.init(process.argv.includes('--demo'));
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  Alama server on http://localhost:${PORT}`);
    console.log(`  Model: ${detector.current.name} (${detector.current.device})`);
    if (detector.current.isDemo) console.log(`  *** DEMO MODE: results are FAKE. ${detector.loadError} ***`);
    console.log(`  History: MongoDB database "alama". Pictures: ${DATA_DIR}\n`);
  });
}
start();
