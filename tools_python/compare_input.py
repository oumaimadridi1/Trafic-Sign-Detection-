# Compares the picture the dashboard gives to the model with the picture Ultralytics gives to the model.
# Usage (speed_signs folder, venv active, dashboard server running):
#   python compare_input.py "C:\path\to\photo.png"
import sys
import cv2
import numpy as np
import requests

photo = sys.argv[1]
SIZE = 960
SERVER = "http://localhost:8000"

# the Ultralytics way: read with OpenCV, resize, grey bars (114)
img = cv2.imread(photo)
h, w = img.shape[:2]
r = min(SIZE / h, SIZE / w)
new_w, new_h = round(w * r), round(h * r)
dw, dh = (SIZE - new_w) / 2, (SIZE - new_h) / 2
if (w, h) != (new_w, new_h):
    img = cv2.resize(img, (new_w, new_h), interpolation=cv2.INTER_LINEAR)
top, bottom = round(dh - 0.1), round(dh + 0.1)
left, right = round(dw - 0.1), round(dw + 0.1)
img = cv2.copyMakeBorder(img, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(114, 114, 114))
ultralytics = img[:, :, ::-1].astype(int)   # BGR -> RGB

# the dashboard way
with open(photo, "rb") as f:
    png = requests.post(SERVER + "/api/debug/letterbox", data=f.read()).content
dashboard = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)[:, :, ::-1].astype(int)

diff = np.abs(ultralytics - dashboard)
print(f"photo size: {w}x{h}")
print(f"average difference : {diff.mean():.2f} (out of 255)")
print(f"biggest difference : {diff.max()}")
print(f"pixels differing by more than 10: {100 * (diff.max(axis=2) > 10).mean():.2f} %")
cv2.imwrite("input_diff.png", np.clip(diff * 8, 0, 255).astype(np.uint8)[:, :, ::-1])
print("saved input_diff.png (bright spots = differences)")
