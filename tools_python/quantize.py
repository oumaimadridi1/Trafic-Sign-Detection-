# Makes a lighter int8 copy of the model and compares it with the original.
# Usage (speed_signs folder, venv active):
#   pip install onnx onnxruntime
#   python alama\alama\tools_python\quantize.py <model.onnx> <pictures folder> [data.yaml]
# Example:
#   python alama\alama\tools_python\quantize.py alama\alama\server\models\best_v2.onnx dataset_v2\valid\images dataset_v2\data.yaml
import sys, time, glob, os
import numpy as np
from PIL import Image
import onnx
from onnx import version_converter
import onnxruntime as ort
from onnxruntime.quantization import quantize_static, CalibrationDataReader, QuantFormat, QuantType

model, images = sys.argv[1], sys.argv[2]
data_yaml = sys.argv[3] if len(sys.argv) > 3 else None
out = model.replace('.onnx', '_int8.onnx')
SIZE = 960


def prepare(path):  # same as the dashboard: grey 114 border, RGB, 0..1
    img = Image.open(path).convert('RGB')
    r = min(SIZE / img.width, SIZE / img.height)
    w, h = round(img.width * r), round(img.height * r)
    canvas = Image.new('RGB', (SIZE, SIZE), (114, 114, 114))
    canvas.paste(img.resize((w, h), Image.BILINEAR), ((SIZE - w) // 2, (SIZE - h) // 2))
    return (np.asarray(canvas, dtype=np.float32) / 255).transpose(2, 0, 1)[None]


class Reader(CalibrationDataReader):  # gives ~40 real pictures so int8 knows the value ranges
    def __init__(self, name):
        files = sorted(glob.glob(os.path.join(images, '*.*')))[:40]
        self.data = iter([{name: prepare(f)} for f in files])
    def get_next(self):
        return next(self.data, None)


name = ort.InferenceSession(model, providers=['CPUExecutionProvider']).get_inputs()[0].name
# the model was exported with opset 12; int8 per-channel needs opset 13 or more, so make a copy at 13
src = model
if onnx.load(model).opset_import[0].version < 13:
    src = model.replace('.onnx', '_opset13.onnx')
    onnx.save(version_converter.convert_version(onnx.load(model), 13), src)

# Keep the last block (the "Detect" head) in float: it mixes box positions (0-960) and scores (0-1),
# and int8 rounding would flatten the scores to zero. Only the convolutions before it become int8.
import re
nodes = onnx.load(src).graph.node
last = max(int(m.group(1)) for n in nodes if (m := re.match(r'/model\.(\d+)/', n.name)))
keep_float = [n.name for n in nodes if n.name.startswith(f'/model.{last}/')]
print(f'Keeping block model.{last} in float ({len(keep_float)} nodes)')

print('Quantizing... (a few minutes)')
quantize_static(src, out, Reader(name), quant_format=QuantFormat.QDQ,
                activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8, per_channel=True,
                op_types_to_quantize=['Conv'], nodes_to_exclude=keep_float)


def speed(path):  # average milliseconds per picture on the CPU
    s = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
    x = prepare(sorted(glob.glob(os.path.join(images, '*.*')))[0])
    s.run(None, {name: x})
    start = time.time()
    for _ in range(10):
        s.run(None, {name: x})
    return (time.time() - start) * 100


rows = [('original (float32)', model), ('quantized (int8)', out)]
print(f"\n{'':22}{'size':>10}{'CPU speed':>13}", end='')
if data_yaml:
    print(f"{'mAP50':>9}{'mAP50-95':>10}", end='')
print()
for title, path in rows:
    line = f"{title:22}{os.path.getsize(path) / 1e6:>8.1f}MB{speed(path):>10.0f} ms"
    if data_yaml:
        from ultralytics import YOLO
        m = YOLO(path, task='detect').val(data=data_yaml, imgsz=SIZE, split='test', batch=1, device='cpu', verbose=False, plots=False)
        line += f"{m.box.map50:>9.3f}{m.box.map:>10.3f}"
    print(line)
print('\nSaved:', out)
if src != model:
    os.remove(src)