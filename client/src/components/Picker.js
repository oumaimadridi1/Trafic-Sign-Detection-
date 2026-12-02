import React, { useEffect, useState } from 'react';
import { api } from '../api';
import Modal from './Modal';

// Popup with the saved frames, used by Compare to choose a frame
export default function Picker({ onClose, onPick }) {
  const [items, setItems] = useState(null);

  useEffect(() => { api('/api/history?limit=80').then((h) => setItems(h.items)); }, []);

  return (
    <Modal onClose={onClose}>
      <h3>Pick a frame <button className="ghost tiny" onClick={onClose}>Close</button></h3>
      <div className="picker" id="pickGrid">
        {items === null && 'Loading…'}
        {items && !items.length && <span className="muted">History is empty.</span>}
        {items && items.map((f) => (
          <img key={f.id} loading="lazy" title={`#${f.id} ${f.ts_iso}`} src={`/api/frame/${f.id}/annotated?w=320`} onClick={() => onPick(f.id)} />
        ))}
      </div>
    </Modal>
  );
}
