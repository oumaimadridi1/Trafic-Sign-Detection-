import React, { useEffect, useRef, useState } from 'react';
import { api } from './api';
import Sidebar from './components/Sidebar';
import Live from './components/Live';
import History from './components/History';
import Compare from './components/Compare';
import Model from './components/Model';
import FrameModal from './components/FrameModal';
import Picker from './components/Picker';

export default function App() {
  const [tab, setTab] = useState('live');
  const [info, setInfo] = useState(null);       // model name, classes, settings... from the server
  const [toastMsg, setToastMsg] = useState(null);
  const [openId, setOpenId] = useState(null);   // frame shown in the popup
  const [onPick, setOnPick] = useState(null);   // set while the "pick a frame" popup is open
  const [slots, setSlots] = useState({ a: null, b: null }); // the two frames of the Compare tab
  const [changed, setChanged] = useState(null); // tells History that one frame was edited
  const [reloadKey, setReloadKey] = useState(0); // changes when History must reload (a frame was deleted)
  const toastTimer = useRef();

  const loadInfo = async () => setInfo(await api('/api/info'));
  useEffect(() => { loadInfo(); }, []);

  function toast(text, bad) {
    setToastMsg({ text, bad });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 4000);
  }

  // "Use as A / B in Compare" from the frame popup
  function compareWith(which, id) {
    setSlots((old) => ({ ...old, [which]: id }));
    setOpenId(null);
    setTab('compare');
  }

  return (
    <>
      <div className="app">
        <Sidebar tab={tab} setTab={setTab} info={info} reloadInfo={loadInfo} toast={toast} />
        <div className="content">
          {info?.demo && (
            <div className="demo" id="demo">
              DEMO MODE — detections are FAKE. {info.load_error ? info.load_error + '. ' : ''}
              Put your exported model (best_v1.onnx) into server/models, restart the server, and pick it on the left.
            </div>
          )}
          <Live hidden={tab !== 'live'} info={info} toast={toast} openFrame={setOpenId} />
          <History hidden={tab !== 'history'} info={info} toast={toast} openFrame={setOpenId} changed={changed} reloadKey={reloadKey} />
          <Compare hidden={tab !== 'compare'} slots={slots} setSlot={(which, id) => setSlots({ ...slots, [which]: id })} openPicker={setOnPick} toast={toast} />
          <Model hidden={tab !== 'model'} info={info} />
        </div>
      </div>

      {openId && (
        <FrameModal id={openId} toast={toast} onClose={() => setOpenId(null)} onCompare={compareWith}
          onChanged={(id) => setChanged({ id, time: Date.now() })}
          onDeleted={() => { setOpenId(null); setReloadKey((k) => k + 1); }} />
      )}
      {onPick && <Picker onClose={() => setOnPick(null)} onPick={(id) => { onPick.choose(id); setOnPick(null); }} />}
      {toastMsg && <div className={'toast' + (toastMsg.bad ? ' bad' : '')}>{toastMsg.text}</div>}
    </>
  );
}
