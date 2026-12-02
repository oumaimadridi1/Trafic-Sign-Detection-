import React from 'react';
import { post } from '../api';

const TABS = [
  ['live', 'Live', <path key="p" d="M3 8.5A2.5 2.5 0 0 1 5.5 6h8A2.5 2.5 0 0 1 16 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 15.5zM16 10.5l5-3v9l-5-3z" />],
  ['history', 'History', <path key="p" d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v4h4M12 7.5V12l3 2" />],
  ['compare', 'Compare', <g key="g"><rect x="3" y="5" width="7.5" height="14" rx="2" /><rect x="13.5" y="5" width="7.5" height="14" rx="2" /></g>],
  ['model', 'Model quality', <path key="p" d="M4 18a8 8 0 1 1 16 0M12 18l4-6" />],
];

export default function Sidebar({ tab, setTab, info, reloadInfo, toast }) {
  async function changeModel(e) {
    try {
      const r = await post('/api/models/select', { name: e.target.value });
      toast('Model loaded: ' + r.model);
    } catch (err) {
      toast(err.message, true);
    }
    reloadInfo();
  }

  return (
    <aside className="rail">
      <div className="brand">
        <svg viewBox="0 0 44 44" className="logo" aria-hidden="true">
          <rect x="1" y="1" width="42" height="42" rx="14" fill="#fff" />
          <path d="M11.5 29.5A12.5 12.5 0 1 1 32.5 29.5" stroke="#0A1F4D" strokeWidth="4.2" fill="none" strokeLinecap="round" />
          <path d="M22 24.5L28.5 14" stroke="#2F6BFF" strokeWidth="4.2" fill="none" strokeLinecap="round" />
          <circle cx="22" cy="25.5" r="3.4" fill="#2F6BFF" />
        </svg>
        <div><b>Alama</b><span>Tunisian road signs</span></div>
      </div>

      <nav className="nav" id="tabs">
        {TABS.map(([id, label, icon]) => (
          <button key={id} data-tab={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <svg viewBox="0 0 24 24">{icon}</svg>{label}
          </button>
        ))}
      </nav>

      <div className="rail-foot">
        <label htmlFor="modelSel">Model in use</label>
        <select id="modelSel" value={info?.demo ? '__demo__' : info?.model || ''} onChange={changeModel}>
          {info?.models.map((m) => <option key={m} value={m}>{m}</option>)}
          <option value="__demo__">Demo (fake results)</option>
        </select>
        <div className="chip-dev" id="device" title={info?.device}>{info?.device || '…'}</div>
      </div>
    </aside>
  );
}
