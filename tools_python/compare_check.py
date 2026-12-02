# Compare Python (Ultralytics) and the dashboard on the same images.
# Usage (from the speed_signs folder, venv active, dashboard server running):
#   python compare_check.py runs\detect\v8s_2-2\weights\best.onnx dataset_v2\test\images
import sys
import requests
from pathlib import Path
from ultralytics import YOLO

model_path, folder = sys.argv[1], sys.argv[2]
CONF = 0.25
SERVER = "http://localhost:8000"

model = YOLO(model_path)
requests.post(SERVER + "/api/settings", json={"conf": CONF})   # same threshold on both sides

images = [p for p in sorted(Path(folder).iterdir()) if p.suffix.lower() in (".jpg", ".jpeg", ".png")][:20]
same = 0
gaps = []
for path in images:
    r = model.predict(str(path), imgsz=960, conf=CONF, verbose=False)[0]
    python = sorted((r.names[int(c)], round(float(s), 2)) for c, s in zip(r.boxes.cls, r.boxes.conf))

    with open(path, "rb") as f:
        res = requests.post(SERVER + "/api/frame?source=compare&mode=none", data=f.read()).json()
    dash = sorted((d["label"], round(d["conf"], 2)) for d in res["detections"])

    ok = [a[0] for a in python] == [b[0] for b in dash]
    best_py, best_dash = {}, {}
    for label, c in python: best_py[label] = max(c, best_py.get(label, 0))
    for label, c in dash: best_dash[label] = max(c, best_dash.get(label, 0))
    gaps += [abs(best_py[l] - best_dash[l]) for l in best_py if l in best_dash]   # same sign found by both
    same += ok
    print(("OK   " if ok else "DIFF ") + path.name)
    if not ok:
        print("   python   :", python)
        print("   dashboard:", dash)

print(f"\n{same} / {len(images)} images give the same labels in Python and in the dashboard")
if gaps:
    print(f"average confidence gap on the same signs: {sum(gaps) / len(gaps):.3f} (0.00 = identical, above 0.05 = look at the preprocessing)")
