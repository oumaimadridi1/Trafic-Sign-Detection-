# Alama – Tunisian road-sign detection

Node.js (Express) server + React front end. The database is **MongoDB**, a separate program on your PC, so no data is inside this folder.
Saved pictures go to `C:\Users\<you>\Alama\frames` (set `ALAMA_DATA` to change that folder).

## Structure

```
alama/
├─ server/                  Node.js backend
│  ├─ index.js              starts the server, connects the routes
│  ├─ config.js             port, settings, folders (database location)
│  ├─ db.js                 MongoDB: one `frames` collection (detections inside each frame)
│  ├─ detector.js           loads the ONNX model and finds signs in a picture
│  ├─ detect.js             detect one frame, save it, stable speed, session stats
│  ├─ draw.js               draws boxes on saved pictures
│  ├─ routes/
│  │  ├─ detection.js       /api/frame, /detect, /ingest (ESP32), video, stats, settings
│  │  ├─ history.js         history, frame page, compare, CSV, Roboflow zip, report
│  │  └─ model.js           model info, switch model, quality numbers
│  └─ models/               best_v1.onnx, classes.json, best_v1.metrics.json
└─ client/                  React front end (all .js files)
   ├─ index.html
   ├─ vite.config.js
   └─ src/
      ├─ main.js            starts React
      ├─ App.js             the 4 tabs + popups
      ├─ api.js             small fetch helpers
      ├─ helpers.js         colours, box drawing, beep
      ├─ style.css          the design
      └─ components/        Sidebar, Live, LiveSide, History, Compare, Model, FrameModal, Picker, Modal
```

## 0. Install MongoDB (once)

1. Download **MongoDB Community Server** (Windows .msi) from mongodb.com/try/download/community and install it
   with the default options, keeping "Install MongoDB as a Service" ticked. It then starts with Windows.
2. Optional: **MongoDB Compass** (installed with it) lets you look at the data: connect to `mongodb://127.0.0.1:27017`,
   database `alama`, collection `frames`.
3. Another address? Set `MONGO_URL` before starting the server.

## 1. Export your model (once)

```
yolo export model=runs/detect/<your run>/weights/best.pt format=onnx imgsz=960 opset=12
```
Copy the resulting `best.onnx` to `server/models/best_v1.onnx`.
Class names are in `server/models/classes.json` (same order as your dataset).

## 2. Install

```
cd server
npm install
cd ../client
npm install
```

## 3. Run

Development (two terminals):
```
cd server && npm start         # http://localhost:8000
cd client && npm run dev       # open http://localhost:5173
```
Single server: `cd client && npm run build`, then `cd server && npm start` and open http://localhost:8000.

No model yet? `npm run demo` in `server` starts with fake detections to explore the interface.

## GPU or CPU
The server uses the GPU (DirectML) when it can. To force the CPU, start it with `$env:CPU_ONLY=1; npm start` (PowerShell).
The sidebar shows which one is used.

## Checking the dashboard against Python
- `python tools_python\why50.py runs\...\weights photo.png` : what best.pt, best.onnx and the dashboard say about one photo.
- `python tools_python\compare_input.py photo.png` : compares the picture given to the model with the one Ultralytics gives (should be about 0.1 out of 255).

## Several images at the same time
`server/queue.js` analyses 2 pictures at once (`PARALLEL`), lets 10 wait (`MAX_WAITING`) and refuses the rest with
a 503 "server busy". Each camera has its own speed-limit memory: use `/ingest?device=cam1`, `/ingest?device=cam2`...
Try it: `cd server`, then `node tools/load_test.js photo.jpg 20 3` (20 pictures at the same time, 3 rounds).
The queue numbers are also in `/api/stats`.

## ESP32-CAM
POST a JPEG to `http://<PC-IP>:8000/ingest` (same WiFi; allow Node.js in the Windows firewall).

## Honest notes
- I could only test with a synthetic ONNX model, not your real one: check the first detections.
- I could not install real MongoDB where I built this, so I tested against a MongoDB-compatible server (FerretDB). If something fails on real MongoDB, tell me the error message.
- It runs on CPU unless DirectML is available in onnxruntime-node; at imgsz 960 expect a few hundred ms per frame on CPU.
- Video analysis uses the bundled ffmpeg (ffmpeg-static), nothing to install.
