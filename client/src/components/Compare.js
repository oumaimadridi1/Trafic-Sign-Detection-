import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { pct } from '../helpers';

const STATUS = { both: 'in both', only_a: 'only in A', only_b: 'only in B' };

function Slot({ which, id, setSlot, openPicker, toast }) {
  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = await api('/api/frame?source=compare&mode=always', { method: 'POST', body: file });
      setSlot(which, r.saved_frame_id);
    } catch (err) {
      toast(err.message, true);
    }
  }
  return (
    <div className="panel slot" id={'slot' + which.toUpperCase()}>
      <h3>Frame {which.toUpperCase()}</h3>
      <div className="slot-img">{id ? <img src={`/api/frame/${id}/annotated?w=640`} /> : 'Nothing selected'}</div>
      <div className="slot-btns">
        <button className="pick" onClick={() => openPicker({ choose: (picked) => setSlot(which, picked) })}>Pick from history</button>
        <label className="btn">Upload image<input type="file" accept="image/*" hidden className="up" onChange={upload} /></label>
      </div>
    </div>
  );
}

export default function Compare({ hidden, slots, setSlot, openPicker, toast }) {
  const { a, b } = slots;
  const [mode, setMode] = useState('side');   // side | slide
  const [result, setResult] = useState(null);
  const [pos, setPos] = useState(50);         // slider position, in percent

  useEffect(() => {
    if (!a || !b) { setResult(null); return; }
    api(`/api/compare?a=${a}&b=${b}`).then(setResult).catch((e) => toast(e.message, true));
  }, [a, b]);

  const A = `/api/frame/${a}/annotated?w=960`;
  const B = `/api/frame/${b}/annotated?w=960`;
  const sum = (f) => `#${f.id} from ${f.ts_iso}, ${f.source}, model ${f.model || 'unknown'}, ${f.n_det} sign(s), best confidence ${pct(f.max_conf)}`;

  return (
    <section id="tab-compare" className="tab" hidden={hidden}>
      <header className="page-head">
        <h1>Compare two frames</h1>
        <p>Put the same sign side by side: day and night, or one image under two models.</p>
      </header>

      <div className="cmp-slots">
        <Slot which="a" id={a} setSlot={setSlot} openPicker={openPicker} toast={toast} />
        <Slot which="b" id={b} setSlot={setSlot} openPicker={openPicker} toast={toast} />
      </div>

      {result ? (
        <div id="cmpResult">
          <div className="panel">
            <div className="seg" id="cmpMode">
              <button data-m="side" className={mode === 'side' ? 'on' : ''} onClick={() => setMode('side')}>Side by side</button>
              <button data-m="slide" className={mode === 'slide' ? 'on' : ''} onClick={() => setMode('slide')}>Slider</button>
            </div>
            <div id="cmpView">
              {mode === 'side' ? (
                <div className="side">
                  <div><div className="muted small">Frame A (#{a})</div><img src={A} /></div>
                  <div><div className="muted small">Frame B (#{b})</div><img src={B} /></div>
                </div>
              ) : (
                <>
                  <div className="cmp">
                    <img src={B} />
                    <img src={A} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
                    <div className="handle" style={{ left: pos + '%' }}></div>
                  </div>
                  <input className="cmp-range" type="range" min="0" max="100" value={pos} onChange={(e) => setPos(e.target.value)} aria-label="Slide between A (left) and B (right)" />
                  <div className="muted small">Frame A on the left, frame B on the right</div>
                </>
              )}
            </div>
          </div>

          <div className="panel">
            <h3>What changed</h3>
            <div id="cmpTable">
              <p className="muted small">A: {sum(result.a)}<br />B: {sum(result.b)}</p>
              {result.rows.length ? (
                <table>
                  <thead><tr><th>Class</th><th>Frame A (count, best confidence)</th><th>Frame B (count, best confidence)</th><th>Δ confidence</th><th></th></tr></thead>
                  <tbody>
                    {result.rows.map((x) => (
                      <tr key={x.label}>
                        <td>{x.label}</td>
                        <td>{x.a_n ? `${x.a_n} found, ${pct(x.a_conf)}` : '—'}</td>
                        <td>{x.b_n ? `${x.b_n} found, ${pct(x.b_conf)}` : '—'}</td>
                        <td className={x.delta > 0 ? 'pos' : x.delta < 0 ? 'neg' : ''}>
                          {x.delta == null ? '—' : (x.delta > 0 ? '+' : '') + (x.delta * 100).toFixed(1) + ' pts'}
                        </td>
                        <td>{STATUS[x.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="muted">No detections in either frame.</p>}
            </div>
          </div>
        </div>
      ) : (
        <p className="muted pad" id="cmpHint">Choose two frames above to see how the detections differ.</p>
      )}
    </section>
  );
}
