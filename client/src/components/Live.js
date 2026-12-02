import React, { useEffect, useRef, useState } from 'react';
import { api, post } from '../api';
import { announce, drawBoxes, loadImage, pct, sleep } from '../helpers';
import LiveSide from './LiveSide';

const EMPTY_TEXT = {
  webcam: 'Press “Start camera”.',
  upload: 'Choose or drop an image or a video.',
  esp32: 'Waiting for the ESP32-CAM…',
};

export default function Live({ hidden, info, toast, openFrame }) {
  const [src, setSrc] = useState('');          // webcam | upload | esp32
  const [live, setLive] = useState({ on: false, text: 'Standby' });
  const [emptyText, setEmptyText] = useState('Choose a source above: webcam, image or video, or ESP32-CAM.');
  const [stable, setStable] = useState(null);         // the confirmed speed limit
  const [seen, setSeen] = useState('nothing');
  const [recent, setRecent] = useState([]);
  const [stats, setStats] = useState(null);
  const [settings, setSettings] = useState({ conf: 0.4, cooldown: 3, save: true, speak: true });
  const [drag, setDrag] = useState(false);
  // webcam
  const [cams, setCams] = useState([]);
  const [camId, setCamId] = useState('');
  const [camFps, setCamFps] = useState(5);
  const [camOn, setCamOn] = useState(false);
  // upload
  const [shown, setShown] = useState([]);             // pictures already analysed
  const [vidFps, setVidFps] = useState(5);
  const [vid, setVid] = useState(null);               // the video being analysed
  // esp32
  const [espStatus, setEspStatus] = useState('Waiting for the first frame…');
  const [espIp, setEspIp] = useState(() => localStorage.getItem('espIp') || '');
  const [espOn, setEspOn] = useState(false);          // true while the ESP32 video stream is shown

  const canvas = useRef();
  const video = useRef(null);
  if (!video.current) {
    video.current = document.createElement('video');
    video.current.muted = true;
    video.current.playsInline = true;
  }
  // values the camera loops need to read while running (changing them does not redraw the page)
  const mem = useRef({ running: false, stream: null, el: null, source: 'webcam', dets: [], stable: null, job: null });
  mem.current.camFps = camFps;
  mem.current.speak = settings.speak;

  // ---------- load things from the server ----------
  const loadStats = async () => { try { setStats(await api('/api/stats')); } catch { /* server busy */ } };
  useEffect(() => {
    loadStats();
    const timer = setInterval(loadStats, 1500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => { // take the sliders' values from the server once it has answered
    if (info) setSettings((s) => ({ ...s, conf: info.settings.conf, cooldown: info.settings.cooldown, save: info.settings.save }));
  }, [info === null]);

  useEffect(() => { // send the sliders' values to the server when they change
    const timer = setTimeout(() => {
      post('/api/settings', { conf: settings.conf, cooldown: settings.cooldown, save: settings.save }).catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [settings.conf, settings.cooldown, settings.save]);

  useEffect(() => { // a new model starts without a confirmed speed limit
    mem.current.stable = null;
    setStable(null);
  }, [info?.model]);

  // ---------- the screen (canvas) ----------
  function showPicture(img, dets) {
    const c = canvas.current;
    if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
    c.getContext('2d').drawImage(img, 0, 0);
    drawBoxes(c, dets || []);
    setEmptyText('');
  }
  function clearStage(text) {
    const c = canvas.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setEmptyText(text);
  }
  async function showSaved(id) { // a saved frame, boxes already drawn by the server
    showPicture(await loadImage(`/api/frame/${id}/annotated?w=1280`), []);
  }

  // Called with every answer of the server (webcam and ESP32)
  function handleResult(res, source) {
    const m = mem.current;
    if (res.stable_speed !== m.stable) {
      m.stable = res.stable_speed;
      setStable(res.stable_speed);
      if (res.stable_speed && m.speak) announce(res.stable_speed);
    }
    setSeen(res.detections.length ? res.detections.map((d) => d.label).join(', ') : 'nothing');
    if (res.saved_frame_id && res.detections.length) {
      const d = res.detections[0];
      const item = { id: res.saved_frame_id, time: new Date().toLocaleTimeString(), label: d.label, conf: d.conf, source };
      setRecent((old) => [item, ...old].slice(0, 8));
    }
  }

  function changeSource(next) {
    stopCam();
    setSrc(next);
    setLive({ on: false, text: 'Standby' });
    clearStage(EMPTY_TEXT[next] || 'Choose a source…');
  }

  // ---------- webcam ----------
  async function startCam() {
    const m = mem.current;
    try {
      m.stream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: camId ? { exact: camId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      toast('Camera error: ' + e.message + ' (allow camera access in the browser)', true);
      return;
    }
    video.current.srcObject = m.stream;
    await video.current.play();
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    setCams(devices);
    m.el = video.current;
    m.source = 'webcam';
    m.running = true;
    setCamOn(true);
    setLive({ on: true, text: 'Live' });
    setEmptyText('');
    requestAnimationFrame(drawLoop);
    sendLoop();
  }
  function stopCam() {
    const m = mem.current;
    m.running = false;
    m.dets = [];
    if (m.stream) m.stream.getTracks().forEach((t) => t.stop());
    m.stream = null;
    if (m.el && m.el !== video.current) m.el.src = ''; // closes the ESP32 stream
    setCamOn(false);
    setEspOn(false);
    setLive({ on: false, text: 'Standby' });
  }
  // ---------- ESP32-CAM live video: the browser plays the camera's own stream ----------
  function startEsp() {
    const m = mem.current;
    if (!espIp.trim()) { toast('Type the ESP32-CAM IP address first', true); return; }
    localStorage.setItem('espIp', espIp.trim());
    const img = new Image();
    img.crossOrigin = 'anonymous'; // lets the page read the picture (the ESP32 allows it)
    img.src = `http://${espIp.trim()}:81/stream`;
    m.el = img;
    m.source = 'esp32';
    m.running = true;
    setEspOn(true);
    setLive({ on: true, text: 'Live' });
    setEmptyText('');
    requestAnimationFrame(drawLoop);
    sendLoop();
  }

  function drawLoop() { // draws the camera picture and the last boxes, many times per second
    const m = mem.current;
    const v = m.el;
    if (!m.running) return;
    if (v.videoWidth || v.naturalWidth) {
      canvas.current.width = v.videoWidth || v.naturalWidth;
      canvas.current.height = v.videoHeight || v.naturalHeight;
      canvas.current.getContext('2d').drawImage(v, 0, 0);
      drawBoxes(canvas.current, m.dets);
    }
    requestAnimationFrame(drawLoop);
  }
  async function sendLoop() { // sends a small picture to the server a few times per second
    const m = mem.current;
    const v = m.el;
    const small = document.createElement('canvas');
    while (m.running) {
      const started = performance.now();
      try {
        const w = v.videoWidth || v.naturalWidth;
        const h = v.videoHeight || v.naturalHeight;
        if (w) {
          small.width = Math.min(960, w);
          small.height = Math.round((h * small.width) / w);
          small.getContext('2d').drawImage(v, 0, 0, small.width, small.height);
          const blob = await new Promise((done) => small.toBlob(done, 'image/jpeg', 0.8));
          const res = await api(`/api/frame?source=${m.source}&mode=auto`, { method: 'POST', body: blob });
          m.dets = res.detections;
          handleResult(res, m.source);
        }
      } catch (e) {
        toast('Server error: ' + e.message, true);
        await sleep(1500);
      }
      await sleep(Math.max(30, 1000 / m.camFps - (performance.now() - started)));
    }
  }

  // ---------- upload: images and videos ----------
  async function handleFiles(files) {
    for (const f of files) {
      if (f.type.startsWith('image/')) await doImage(f);
      else if (f.type.startsWith('video/')) await doVideo(f);
    }
  }
  async function doImage(f) {
    try {
      const bitmap = await createImageBitmap(f);
      const res = await api('/api/frame?source=upload&mode=dets', { method: 'POST', body: f });
      showPicture(bitmap, res.detections);
      setShown((old) => [{ name: f.name, bitmap, dets: res.detections, id: res.saved_frame_id }, ...old].slice(0, 20));
      loadStats();
    } catch (e) {
      toast(f.name + ': ' + e.message, true);
    }
  }
  async function doVideo(f) {
    const form = new FormData();
    form.append('file', f);
    form.append('sample_fps', vidFps);
    setVid({ filename: f.name, status: 'uploading', progress: 0, processed: 0, with_signs: 0, events: [] });
    let job;
    try { job = (await api('/api/video', { method: 'POST', body: form })).job; }
    catch (e) { toast(e.message, true); setVid(null); return; }

    mem.current.job = job;
    let lastShown = null;
    while (mem.current.job === job) { // ask the server how far it is, until it is finished
      let st;
      try { st = await api('/api/video/' + job); } catch { break; }
      setVid(st);
      setLive({ on: st.status === 'running', text: st.status === 'running' ? 'Analysing video' : 'Standby' });
      if (st.last_frame_id && st.last_frame_id !== lastShown && st.status === 'running') {
        lastShown = st.last_frame_id;
        showSaved(st.last_frame_id).catch(() => {});
      }
      if (['done', 'error', 'cancelled'].includes(st.status)) {
        if (st.status === 'error') toast(st.error, true);
        break;
      }
      await sleep(600);
    }
    loadStats();
  }
  async function cancelVideo() {
    const job = mem.current.job;
    mem.current.job = null;
    if (job) await api(`/api/video/${job}/cancel`, { method: 'POST' });
  }

  // ---------- ESP32-CAM: look for new frames every 0.6 s while this source is chosen ----------
  useEffect(() => {
    if (src !== 'esp32' || espOn) return;
    let last = -1;
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const j = await api('/api/esp32/latest.json');
        if (j.n && j.n !== last) {
          last = j.n;
          showPicture(await loadImage('/api/esp32/latest.jpg?n=' + j.n), j.result.detections);
          setLive({ on: true, text: 'Receiving' });
          handleResult(j.result, 'esp32');
        }
        setEspStatus(j.n ? `${j.n} frames received, the last one ${j.age_s} s ago` : 'Waiting for the first frame…');
      } catch { /* try again next time */ }
      busy = false;
    }, 600);
    return () => clearInterval(timer);
  }, [src, espOn]);

  async function resetStats() {
    await api('/api/stats/reset', { method: 'POST' });
    mem.current.stable = null;
    setStable(null);
    loadStats();
  }

  const number = stable && stable.match(/\d+/);
  const espUrl = `http://${(info?.ips || ['<PC-IP>'])[0]}:8000/ingest`;

  return (
    <section id="tab-live" className="tab" hidden={hidden}>
      <header className="page-head">
        <h1>Live detection</h1>
        <p>Point a camera at a road sign. Frames that contain a sign are saved automatically.</p>
      </header>

      <div className="live-grid">
        <div className="col-main">
          <div className="seg" id="srcSeg" role="tablist" aria-label="Video source">
            <button data-src="webcam" className={src === 'webcam' ? 'on' : ''} onClick={() => changeSource(src === 'webcam' ? '' : 'webcam')}>
              <svg viewBox="0 0 24 24"><circle cx="12" cy="10" r="5" /><path d="M8 20h8M12 15v5" /></svg>Webcam
            </button>
            <button data-src="upload" className={src === 'upload' ? 'on' : ''} onClick={() => changeSource(src === 'upload' ? '' : 'upload')}>
              <svg viewBox="0 0 24 24"><path d="M12 16V5m0 0L8 9m4-4l4 4M5 19h14" /></svg>Image or video
            </button>
            <button data-src="esp32" className={src === 'esp32' ? 'on' : ''} onClick={() => changeSource(src === 'esp32' ? '' : 'esp32')}>
              <svg viewBox="0 0 24 24"><rect x="5" y="7" width="14" height="10" rx="2" /><path d="M9 3v4M15 3v4M9 17v4M15 17v4" /></svg>ESP32-CAM
            </button>
          </div>

          <div className="monitor">
            <div className={'stage' + (live.on ? ' live' : '') + (drag ? ' drag' : '')} id="stage"
              onDragEnter={(e) => { e.preventDefault(); setDrag(true); }}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={(e) => { e.preventDefault(); setDrag(false); }}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (src !== 'upload') changeSource('upload');
                handleFiles([...e.dataTransfer.files]);
              }}>
              <canvas ref={canvas} id="view" width="960" height="540" />
              <div className="empty" id="stageEmpty" hidden={!emptyText}>{emptyText}</div>

              <div className="hud hud-tl"><span className="livepill"><i></i><em id="liveTxt">{live.text}</em></span></div>
              <div className="hud hud-tr">
                <span className="hudchip"><b id="hudFps">{stats?.session.fps ?? 0}</b> fps</span>
                <span className="hudchip"><b id="hudMs">{stats?.session.latency_avg_ms ?? 0}</b> ms</span>
              </div>
              <div className="hud hud-bl">
                <div className="speedbox" id="speedBox">
                  {stable ? (
                    <>
                      <div className="sign">{number ? number[0] : '?'}</div>
                      <div className="txt"><div className="big">{stable}</div><div className="sub">confirmed over several frames</div></div>
                    </>
                  ) : (
                    <>
                      <div className="sign none">–</div>
                      <div className="txt"><div className="big">No speed limit yet</div><div className="sub">Shown once a sign is seen in 3 of 5 frames</div></div>
                    </>
                  )}
                </div>
              </div>
              <div className="hud hud-br"><span className="hudchip wide">In view: <b id="seen">{seen}</b></span></div>
            </div>
          </div>

          <div className="panel controls">
            {src === 'webcam' && (
              <div className="src-panel" id="panel-webcam">
                <label>Camera
                  <select id="camSel" value={camId} onChange={(e) => setCamId(e.target.value)}>
                    <option value="">Default camera</option>
                    {cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || 'Camera ' + (i + 1)}</option>)}
                  </select>
                </label>
                <label>Send
                  <select id="camFps" value={camFps} onChange={(e) => setCamFps(+e.target.value)}>
                    {[2, 5, 8, 12].map((n) => <option key={n}>{n}</option>)}
                  </select> frames per second
                </label>
                <button id="camBtn" className="primary" onClick={() => { if (camOn) { stopCam(); clearStage('Camera stopped.'); } else startCam(); }}>
                  {camOn ? 'Stop camera' : 'Start camera'}
                </button>
              </div>
            )}

            {src === 'upload' && (
              <div className="src-panel" id="panel-upload">
                <label className="btn file-btn primary">Choose image or video
                  <input id="fileIn" type="file" accept="image/*,video/*" multiple hidden
                    onChange={(e) => { handleFiles([...e.target.files]); e.target.value = ''; }} />
                </label>
                <label>Video sampling
                  <select id="vidFps" value={vidFps} onChange={(e) => setVidFps(+e.target.value)}>
                    {[2, 5, 10].map((n) => <option key={n}>{n}</option>)}
                  </select> frames per second
                </label>
                <span className="hint">Or drop files onto the screen above.</span>
                <div id="uploadList" className="ulist">
                  {shown.map((s, i) => (
                    <div className="it" key={i} onClick={() => showPicture(s.bitmap, s.dets)}>
                      <span>{s.name}</span>
                      <span className="muted">
                        {s.dets.length ? s.dets.map((d) => d.label + ' ' + pct(d.conf)).join(', ') : 'no sign found'}{s.id ? ', saved' : ''}
                      </span>
                    </div>
                  ))}
                </div>
                {vid && (
                  <div id="vidBox" className="vidbox">
                    <div className="bar"><i id="vidBar" style={{ width: vid.progress * 100 + '%' }} /></div>
                    <div className="vid-meta" id="vidMeta">
                      {vid.status === 'uploading'
                        ? `Uploading ${vid.filename}…`
                        : `${vid.filename}: ${vid.status}, ${(vid.progress * 100).toFixed(0)}% done. ${vid.processed} frames analysed, ${vid.with_signs} with signs, ${vid.events.length} saved.`}
                    </div>
                    <button className="ghost" onClick={cancelVideo}>Cancel</button>
                    <div id="vidEvents" className="ulist">
                      {vid.events.map((ev) => (
                        <div className="it" key={ev.frame_id} onClick={() => showSaved(ev.frame_id)}>
                          <span>At {ev.t} s: {ev.label} {pct(ev.conf)}</span><span className="muted">frame {ev.frame_id}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {src === 'esp32' && (
              <div className="src-panel" id="panel-esp32">
                <div className="btns">
                  <input value={espIp} placeholder="ESP32-CAM IP, e.g. 192.168.1.20" onChange={(e) => setEspIp(e.target.value)} style={{ width: 240 }} />
                  {!espOn
                    ? <button className="primary" onClick={startEsp}>Start stream</button>
                    : <button onClick={stopCam}>Stop stream</button>}
                </div>
                <div className="esp-info">
                  <div>The ESP32-CAM sends a JPEG with a POST request to</div>
                  <code id="espUrl">{espUrl}</code>
                  <div className="hint">Same WiFi as this PC. If nothing arrives, allow Node.js through the Windows firewall.</div>
                  <div id="espStatus" className="esp-status">{espStatus}</div>
                </div>
              </div>
            )}
          </div>
        </div>

        <LiveSide stats={stats} settings={settings} setSettings={setSettings} recent={recent}
          classes={info?.classes || []} openFrame={openFrame} onReset={resetStats} />
      </div>
    </section>
  );
}