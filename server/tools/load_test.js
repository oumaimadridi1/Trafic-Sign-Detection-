// Sends many images at the same time to /ingest, like several ESP32-CAM would.
// Usage:  node tools/load_test.js picture.jpg [at-the-same-time] [rounds] [server-url]
const fs = require('fs');

const image = fs.readFileSync(process.argv[2]);
const parallel = Number(process.argv[3]) || 20;
const rounds = Number(process.argv[4]) || 3;
const url = process.argv[5] || 'http://localhost:8000';

async function send(camera) {
  const start = Date.now();
  try {
    const res = await fetch(`${url}/ingest?device=cam${camera}`, {
      method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: image,
    });
    return { status: res.status, ms: Date.now() - start };
  } catch {
    return { status: 0, ms: Date.now() - start };
  }
}

(async () => {
  const results = [];
  const begin = Date.now();
  for (let r = 0; r < rounds; r++) {
    // every round: all cameras send at exactly the same moment
    const round = await Promise.all(Array.from({ length: parallel }, (_, i) => send(i + 1)));
    results.push(...round);
  }
  const seconds = (Date.now() - begin) / 1000;
  const ok = results.filter((r) => r.status === 200);
  const times = ok.map((r) => r.ms).sort((a, b) => a - b);

  console.log(`Sent:             ${results.length} images (${parallel} at the same time, ${rounds} rounds)`);
  console.log(`Analysed (200):   ${ok.length}`);
  console.log(`Refused (503):    ${results.filter((r) => r.status === 503).length}`);
  const bad = results.filter((r) => r.status !== 200 && r.status !== 503).map((r) => r.status);
  console.log(`Errors:           ${bad.length}${bad.length ? ' (status ' + [...new Set(bad)].join(', ') + ')' : ''}`);
  console.log(`Average time:     ${times.length ? Math.round(times.reduce((a, b) => a + b) / times.length) : '-'} ms`);
  console.log(`Slowest 5%:       ${times.length ? times[Math.floor(times.length * 0.95)] : '-'} ms`);
  console.log(`Total time:       ${seconds.toFixed(1)} s  ->  ${(ok.length / seconds).toFixed(1)} images/s`);
  const stats = await (await fetch(`${url}/api/stats`)).json();
  console.log('Server queue:    ', JSON.stringify(stats.queue));
})();
