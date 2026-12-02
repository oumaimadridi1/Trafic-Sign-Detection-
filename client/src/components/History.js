import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { colorOf, pct } from '../helpers';

const NO_FILTERS = { label: '', source: '', model: '', flag: '', min_conf: 0, date_from: '', date_to: '' };

// Turns the filters into "?label=...&source=..." (empty ones are left out)
function toQuery(f) {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(f)) if (value && value !== '0') p.set(key, value);
  return p.toString();
}

function Card({ f, onOpen }) {
  const wrong = f.detections.some((d) => d.wrong);
  return (
    <article className="card" onClick={() => onOpen(f.id)}>
      <img loading="lazy" src={`/api/frame/${f.id}/annotated?w=400&v=${f.flag || ''}${wrong ? 'w' : ''}`} />
      <div className="meta">
        <div>
          {f.detections.length ? f.detections.slice(0, 3).map((d) => (
            <span key={d.id} className={'chip' + (d.wrong ? ' bad' : '')} style={{ '--c': colorOf(d.cls_id) }}>{d.label} {pct(d.conf)}</span>
          )) : <span className="muted">no detections</span>}
          {f.detections.length > 3 && <span className="muted">+{f.detections.length - 3}</span>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{f.ts_iso}</span>
          <span>
            {f.source}{' '}
            {f.flag === 'missed' && <span className="badge missed">missed</span>}{' '}
            {f.flag === 'ok' && <span className="badge ok">ok</span>}{' '}
            {wrong && <span className="badge wrong">wrong</span>}
          </span>
        </div>
      </div>
    </article>
  );
}

export default function History({ hidden, info, toast, openFrame, changed, reloadKey }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [applied, setApplied] = useState('');   // the filters as they were when "Apply" was pressed
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);

  async function load(query, offset) {
    try {
      const h = await api(`/api/history?${query}${query ? '&' : ''}limit=40&offset=${offset}`);
      setItems((old) => (offset ? [...old, ...h.items] : h.items));
      setTotal(h.total);
    } catch (e) {
      toast(e.message, true);
    }
  }

  // reload when the tab is opened, when filters are applied, or when a frame was deleted
  useEffect(() => { if (!hidden) load(applied, 0); }, [hidden, applied, reloadKey]);

  // a frame was edited in the popup: refresh just that card
  useEffect(() => {
    if (!changed) return;
    api('/api/frame/' + changed.id).then((f) => setItems((old) => old.map((x) => (x.id === f.id ? f : x)))).catch(() => {});
  }, [changed]);

  const set = (key) => (e) => setFilters({ ...filters, [key]: e.target.value });
  const query = toQuery(filters);

  return (
    <section id="tab-history" className="tab" hidden={hidden}>
      <header className="page-head">
        <h1>History</h1>
        <p>Every saved frame. Open one to mark a wrong detection or a missed sign.</p>
      </header>

      <div className="panel filters">
        <label>Class <select id="fLabel" value={filters.label} onChange={set('label')}>
          <option value="">All</option>
          {info?.classes.map((c) => <option key={c}>{c}</option>)}
        </select></label>
        <label>Source <select id="fSource" value={filters.source} onChange={set('source')}>
          <option value="">All</option>
          {['webcam', 'upload', 'video', 'esp32', 'compare'].map((s) => <option key={s}>{s}</option>)}
        </select></label>
        <label>Model <select id="fModel" value={filters.model} onChange={set('model')}>
          <option value="">All</option>
          {info?.models.map((m) => <option key={m}>{m}</option>)}
        </select></label>
        <label>Review <select id="fFlag" value={filters.flag} onChange={set('flag')}>
          <option value="">All</option>
          <option value="wrong">Has a wrong detection</option>
          <option value="missed">Missed sign</option>
          <option value="ok">Marked correct</option>
          <option value="none">Not reviewed</option>
        </select></label>
        <label>Min confidence <input id="fConf" type="number" min="0" max="1" step="0.05" value={filters.min_conf} onChange={set('min_conf')} /></label>
        <label>From <input id="fFrom" type="date" value={filters.date_from} onChange={set('date_from')} /></label>
        <label>To <input id="fTo" type="date" value={filters.date_to} onChange={set('date_to')} /></label>
        <button id="fApply" className="primary" onClick={() => setApplied(query)}>Apply filters</button>
        <span className="grow"></span>
        <a id="expCsv" className="btn" href={'/api/history.csv?' + applied}>Export CSV</a>
        <a id="expZip" className="btn" href={'/api/export/dataset.zip?' + applied} title="Frames and YOLO label files, ready for Roboflow">Dataset for Roboflow</a>
        <a className="btn" href="/api/report" target="_blank">Session report</a>
      </div>

      <div id="histInfo" className="muted small pad">{total} saved frame{total === 1 ? '' : 's'} match your filters</div>
      <div id="histGrid" className="grid">
        {items.map((f) => <Card key={f.id} f={f} onOpen={openFrame} />)}
      </div>
      <div className="center">
        <button id="moreBtn" className="ghost" hidden={items.length >= total} onClick={() => load(applied, items.length)}>Show more</button>
      </div>
    </section>
  );
}
