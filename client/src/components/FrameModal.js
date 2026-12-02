import React, { useEffect, useState } from 'react';
import { api, post } from '../api';
import { colorOf, pct } from '../helpers';
import Modal from './Modal';

// The popup of one saved frame: mark wrong detections, missed signs, compare, download, delete
export default function FrameModal({ id, toast, onClose, onCompare, onChanged, onDeleted }) {
  const [frame, setFrame] = useState(null);
  const [version, setVersion] = useState(Date.now()); // changes the picture address so it is reloaded

  const load = () => api('/api/frame/' + id).then(setFrame).catch((e) => toast(e.message, true));
  useEffect(() => { load(); }, [id]);

  // runs an action, then reloads this popup and tells History to refresh the card
  async function change(action) {
    try {
      await action();
      await load();
      setVersion(Date.now());
      onChanged(id);
    } catch (e) {
      toast(e.message, true);
    }
  }
  const setWrong = (det) => change(() => post(`/api/detection/${det.id}/wrong`, { wrong: !det.wrong }));
  const setFlag = (flag) => change(() => post(`/api/frame/${id}/flag`, { flag: frame.flag === flag ? null : flag }));

  async function remove() {
    if (!confirm('Delete this frame?')) return;
    try {
      await api('/api/frame/' + id, { method: 'DELETE' });
      onDeleted();
    } catch (e) {
      toast(e.message, true);
    }
  }

  if (!frame) return <Modal onClose={onClose}>Loading…</Modal>;

  return (
    <Modal onClose={onClose}>
      <div className="m-grid">
        <img src={`/api/frame/${id}/annotated?w=1280&v=${version}`} />
        <div>
          <h3>Frame #{id} <button className="ghost tiny" onClick={onClose}>Close</button></h3>
          <div className="muted small">
            {frame.ts_iso}, from {frame.source}, model {frame.model || 'unknown'}, {frame.width}×{frame.height}
            {frame.video_t != null ? ', video time ' + frame.video_t.toFixed(1) + ' s' : ''}
          </div>

          <div className="dets">
            {frame.detections.length ? frame.detections.map((d) => (
              <div className="det" key={d.id}>
                <span><span className="chip" style={{ '--c': colorOf(d.cls_id) }}>{d.label}</span> {pct(d.conf)}</span>
                <button className={d.wrong ? 'danger' : ''} onClick={() => setWrong(d)}>
                  {d.wrong ? 'Marked wrong ✓ (undo)' : 'Wrong detection'}
                </button>
              </div>
            )) : <span className="muted">No detections in this frame.</span>}
          </div>

          <div className="btns">
            <button className={frame.flag === 'missed' ? 'danger' : ''} onClick={() => setFlag('missed')}>
              {frame.flag === 'missed' ? 'Missed sign ✓ (undo)' : 'A sign was missed'}
            </button>
            <button onClick={() => setFlag('ok')}>{frame.flag === 'ok' ? 'Marked OK ✓ (undo)' : 'All correct'}</button>
          </div>
          <div className="btns">
            <button onClick={() => onCompare('a', id)}>Use as A in Compare</button>
            <button onClick={() => onCompare('b', id)}>Use as B</button>
          </div>
          <div className="btns">
            <a className="btn" href={`/api/frame/${id}/image`} download={`frame_${id}.jpg`}>Download original</a>
            <button className="danger" onClick={remove}>Delete</button>
          </div>
          <p className="muted small">“Wrong” and “missed” marks are used when you export the dataset for Roboflow, so you can fix these cases and retrain.</p>
        </div>
      </div>
    </Modal>
  );
}
