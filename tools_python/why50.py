# Why does the model say "speed limit 100" for a 50 sign?
# It shows what each part (best.pt, best.onnx, the dashboard) thinks about ONE photo,
# then what the model says when the sign is zoomed in.
# Usage (speed_signs folder, venv active, dashboard server running):
#   python why50.py runs\detect\v8s_2-2\weights "C:\path\to\photo.png"
import sys
import requests
from pathlib import Path
from PIL import Image
from ultralytics import YOLO

weights, photo = Path(sys.argv[1]), sys.argv[2]
SERVER = "http://localhost:8000"


def show(title, result):
    print(title)
    boxes = sorted(zip(result.boxes.conf.tolist(), result.boxes.cls.tolist(), result.boxes.xyxy.tolist()), reverse=True)
    for conf, cls, _ in boxes[:6]:
        print(f"   {result.names[int(cls)]:30} {conf:.2f}")
    if not boxes:
        print("   nothing found")
    return boxes


# 1 and 2. the two model files, with a very low threshold so we see every candidate
pt = YOLO(str(weights / "best.pt")).predict(photo, imgsz=960, conf=0.01, verbose=False)[0]
boxes = show("best.pt   (PyTorch)", pt)
onnx = YOLO(str(weights / "best.onnx")).predict(photo, imgsz=960, conf=0.01, verbose=False)[0]
show("best.onnx (what the dashboard uses)", onnx)

# 3. the dashboard, same threshold
requests.post(SERVER + "/api/settings", json={"conf": 0.01})
with open(photo, "rb") as f:
    res = requests.post(SERVER + "/api/frame?source=compare&mode=none", data=f.read()).json()
print("dashboard")
for d in sorted(res["detections"], key=lambda d: -d["conf"])[:6]:
    print(f"   {d['label']:30} {d['conf']:.2f}")
requests.post(SERVER + "/api/settings", json={"conf": 0.4})   # back to the normal value

# 4. zoom on the best box: does the model know the sign when it is bigger?
if boxes:
    x1, y1, x2, y2 = boxes[0][2]
    side = 2.5 * max(x2 - x1, y2 - y1)
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    crop = Image.open(photo).convert("RGB").crop((int(cx - side / 2), int(cy - side / 2), int(cx + side / 2), int(cy + side / 2)))
    crop.save("zoom_crop.png")
    zoom = YOLO(str(weights / "best.pt")).predict("zoom_crop.png", imgsz=960, conf=0.01, verbose=False)[0]
    show("zoomed on the sign (saved as zoom_crop.png)", zoom)
