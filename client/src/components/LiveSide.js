import React, { useEffect, useRef } from 'react';
import { colorOf, pct } from '../helpers';

// The right column of the Live tab: numbers, settings, signs found, latest saved
export default function LiveSide({ stats, settings, setSettings, recent, classes, openFrame, onReset }) {
  const x = stats?.session;
  const spark = useRef();
  const latencies = useRef([]);

  // the little "Response time" chart
  useEffect(() => {
    if (!x || !x.frames_total) return;
    latencies.current.push(x.latency_avg_ms);
    if (latencies.current.length > 40) latencies.current.shift();
    drawSpark(spark.current, latencies.current);
  }, [stats]);

  const tiles = x ? [
    ['Frames processed', x.frames_total], ['With a sign', x.frames_with_signs], ['Ignored (empty)', x.frames_ignored],
    ['Saved', x.frames_saved], ['Frames per second', x.fps], ['Average latency', x.latency_avg_ms + ' ms'],
  ] : [];
  const biggest = Math.max(1, ...(x?.classes.map((c) => c.n) || []));
  const set = (key, value) => setSettings({ ...settings, [key]: value });

  return (
    <aside className="col-side">
      <div className="panel">
        <h3>This session <button className="ghost tiny" onClick={onReset}>Reset</button></h3>
        <div className="tiles">
          {tiles.map(([name, value]) => <div className="tile" key={name}><b>{value}</b><span>{name}</span></div>)}
        </div>
        <div className="spark-wrap"><span>Response time</span><canvas ref={spark} width="300" height="46" /></div>
      </div>

      <div className="panel">
        <h3>Detection settings</h3>
        <label className="row">Confidence threshold <b>{settings.conf.toFixed(2)}</b>
          <input type="range" min="0.05" max="0.95" step="0.05" value={settings.conf} onChange={(e) => set('conf', +e.target.value)} />
        </label>
        <label className="row">Save cooldown <b>{settings.cooldown.toFixed(1)} s</b>
          <input type="range" min="0" max="10" step="0.5" value={settings.cooldown} onChange={(e) => set('cooldown', +e.target.value)} />
        </label>
        <label className="check"><input type="checkbox" checked={settings.save} onChange={(e) => set('save', e.target.checked)} /> Save frames that contain signs</label>
        <label className="check"><input type="checkbox" checked={settings.speak} onChange={(e) => set('speak', e.target.checked)} /> Speak new speed limits</label>
      </div>

      <div className="panel">
        <h3>Signs found</h3>
        <div className="cbars">
          {x?.classes.length ? x.classes.slice(0, 10).map((c) => (
            <div className="cbar" key={c.label} style={{ '--c': colorOf(Math.max(0, classes.indexOf(c.label))) }}>
              <span>{c.label}</span>
              <span className="muted">{c.n} found, avg {pct(c.avg_conf)}</span>
              <div className="track"><i style={{ width: (c.n / biggest) * 100 + '%' }} /></div>
            </div>
          )) : <span className="muted small">Nothing detected yet.</span>}
        </div>
      </div>

      <div className="panel">
        <h3>Latest saved</h3>
        <div className="recent">
          {recent.length ? recent.map((r) => (
            <div className="it" key={r.id} onClick={() => openFrame(r.id)}>
              <span>{r.label} {pct(r.conf)}</span><span className="muted">{r.source}, {r.time}</span>
            </div>
          )) : <span className="muted small">Saved frames will appear here.</span>}
        </div>
      </div>
    </aside>
  );
}

function drawSpark(canvas, values) {
  const g = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  g.clearRect(0, 0, W, H);
  if (values.length < 2) return;
  const max = Math.max(...values, 1) * 1.15;
  const step = W / (values.length - 1);
  g.beginPath();
  values.forEach((v, i) => {
    const y = H - 4 - (v / max) * (H - 8);
    if (i) g.lineTo(i * step, y); else g.moveTo(0, y);
  });
  g.strokeStyle = '#2f6bff';
  g.lineWidth = 2.4;
  g.lineJoin = 'round';
  g.stroke();
  g.lineTo(W, H);
  g.lineTo(0, H);
  g.closePath();
  const fade = g.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(47,107,255,.32)');
  fade.addColorStop(1, 'rgba(47,107,255,0)');
  g.fillStyle = fade;
  g.fill();
}
