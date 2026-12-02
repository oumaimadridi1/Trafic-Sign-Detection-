import React, { useState } from 'react';
import { api } from '../api';

// Sends many pictures at the same moment to /ingest, like several ESP32-CAM would.
export default function LoadTest() {
  const [file, setFile] = useState(null);
  const [parallel, setParallel] = useState(20);
  const [rounds, setRounds] = useState(3);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);

  async function send(n) {
    const start = Date.now();
    try {
      const r = await fetch(`/ingest?device=test${n}`, { method: 'POST', body: file });
      return { status: r.status, ms: Date.now() - start };
    } catch {
      return { status: 0, ms: Date.now() - start };
    }
  }

  async function run() {
    setBusy(true);
    setRes(null);
    const all = [];
    const begin = Date.now();
    for (let r = 0; r < rounds; r++) {
      // all "cameras" send at exactly the same moment
      all.push(...await Promise.all(Array.from({ length: parallel }, (_, i) => send(i + 1))));
    }
    const seconds = (Date.now() - begin) / 1000;
    const ok = all.filter((r) => r.status === 200);
    const times = ok.map((r) => r.ms);
    const stats = await api('/api/stats').catch(() => ({}));
    setRes({
      sent: all.length,
      ok: ok.length,
      refused: all.filter((r) => r.status === 503).length,
      errors: all.filter((r) => r.status !== 200 && r.status !== 503).length,
      avg: times.length ? Math.round(times.reduce((a, b) => a + b) / times.length) : 0,
      perSec: (ok.length / seconds).toFixed(1),
      queue: stats.queue,
    });
    setBusy(false);
  }

  return (
    <div className="panel">
      <h3>Load test</h3>
      <p className="muted">Sends many pictures at the same moment, like several cameras. The server groups the pictures that arrive together and analyses them in one batch. When too many wait, it refuses the rest (503) instead of crashing. These test pictures are also saved in History.</p>
      <div className="btns">
        <label className="btn file-btn">{file ? file.name : 'Choose image'}
          <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files[0])} />
        </label>
        <label>At the same time <input type="number" min="1" max="100" value={parallel} onChange={(e) => setParallel(+e.target.value)} style={{ width: 70 }} /></label>
        <label>Rounds <input type="number" min="1" max="10" value={rounds} onChange={(e) => setRounds(+e.target.value)} style={{ width: 70 }} /></label>
        <button className="primary" disabled={!file || busy} onClick={run}>{busy ? 'Testing…' : 'Start test'}</button>
      </div>
      {res && (
        <div className="mtiles">
          <div className="mtile"><b>{res.ok}</b><span>Analysed · out of {res.sent} sent</span></div>
          <div className="mtile"><b>{res.refused}</b><span>Refused (503) · queue was full</span></div>
          <div className="mtile"><b>{res.errors}</b><span>Errors</span></div>
          <div className="mtile"><b>{res.perSec}</b><span>Images per second · average {res.avg} ms</span></div>
        </div>
      )}
      {res?.queue && <p className="muted small">Batching: up to {res.queue.max_batch} pictures analysed together, {res.queue.avg_batch} on average. {res.queue.dropped} refused in total.</p>}
    </div>
  );
}