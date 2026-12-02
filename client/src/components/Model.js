import React, { useEffect, useState } from 'react';
import { api } from '../api';
import LoadTest from './LoadTest';

const Tile = ({ name, value, text }) => <div className="mtile"><b>{value}</b><span>{name} · {text}</span></div>;
const Bar = ({ v }) => <div className="mbar"><i className={v < 0.3 ? 'bad' : v < 0.6 ? 'low' : ''} style={{ width: v * 100 + '%' }} /></div>;

export default function Model({ hidden, info }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  // reload when the tab is opened or the model changes
  useEffect(() => {
    if (hidden) return;
    api('/api/model-metrics').then(setData).catch((e) => setError(e.message));
  }, [hidden, info?.model]);

  let body = <p className="muted">Loading…</p>;

  if (error) body = <>{error}</>;
  else if (data && !data.metrics) {
    const stem = data.model.replace(/\.(onnx|pt)$/, '');
    body = <div className="note">No metrics file found for <b>{data.model}</b>. Create <code>server/models/{stem}.metrics.json</code> from your validation results to see them here.</div>;
  } else if (data) {
    const m = data.metrics;
    const o = m.overall;
    const done = new Set(m.classes.map((c) => c.name));
    const missing = (m.class_names || []).filter((n) => !done.has(n));
    const classes = [...m.classes].sort((a, b) => b.map50 - a.map50);
    const assets = Object.values(data.assets);

    body = (
      <>
        {info?.demo && <div className="note">Demo mode is on, so these are the saved numbers of your first trained model (best_v1), not of the fake demo detector.</div>}
        <div className="mtiles">
          <Tile name="Precision" value={o.precision.toFixed(2)} text="of the boxes drawn, how many were right" />
          <Tile name="Recall" value={o.recall.toFixed(2)} text="of the real signs, how many were found" />
          <Tile name="mAP50" value={o.map50.toFixed(2)} text="main accuracy score" />
          <Tile name="mAP50-95" value={o.map50_95.toFixed(2)} text="strict box accuracy" />
        </div>

        <div className="panel">
          <h3>Per class ({m.split || 'test'} set)</h3>
          <table>
            <thead><tr><th>Class</th><th>Signs in set</th><th>Precision</th><th>Recall</th><th>mAP50</th><th></th></tr></thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td>{c.instances}{c.instances < 5 && <> <span className="badge missed">too few</span></>}</td>
                  <td>{c.precision.toFixed(2)}</td>
                  <td>{c.recall.toFixed(2)}</td>
                  <td>{c.map50.toFixed(2)}</td>
                  <td><Bar v={c.map50} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {assets.length ? (
          <div className="assets">{assets.map((u) => <img key={u} src={u} alt="" />)}</div>
        ) : (
          <p className="muted small">Tip: copy <code>confusion_matrix.png</code> and <code>results.png</code> from your runs folder into <code>server/models/assets/</code> to show them here.</p>
        )}
      </>
    );
  }

  return (
    <section id="tab-model" className="tab" hidden={hidden}>
      <header className="page-head">
        <h1>Model quality</h1>
        <p>How well the current model does on your labelled test images.</p>
      </header>
      <div id="modelBody">{body}</div>
      <LoadTest />
    </section>
  );
}