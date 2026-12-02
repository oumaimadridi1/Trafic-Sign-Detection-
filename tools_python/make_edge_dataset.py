# Prepares the pictures for Edge Impulse (pictures are shrunk, pictures without signs are kept).
# Usage (speed_signs folder, venv active):
#   python alama\alama\tools_python\make_edge_dataset.py dataset_v2              one class "sign"
#   python alama\alama\tools_python\make_edge_dataset.py dataset_v2 --all-classes   the 24 classes
# Creates:  edge_train\ (train + valid) and edge_test\ (test)   [edge24_... with --all-classes]
import sys, json, shutil
from pathlib import Path
from PIL import Image

root = Path(sys.argv[1])
ALL = '--all-classes' in sys.argv
prefix = 'edge24' if ALL else 'edge'
MAX = 480  # longest side in pixels (the ESP32 model only looks at ~96 px anyway)
if ALL:
    import yaml
    names = yaml.safe_load((root / 'data.yaml').read_text())['names']
    names = list(names.values()) if isinstance(names, dict) else names
else:
    names = ['sign']


def convert(splits, out):
    out = Path(out)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    n = boxes = 0
    ei = {}  # the same boxes in Edge Impulse's own format (bounding_boxes.labels)
    for split in splits:
        for img in sorted((root / split / 'images').glob('*.*')):
            label = root / split / 'labels' / (img.stem + '.txt')
            name = f'{split}_{img.stem}'
            im = Image.open(img).convert('RGB')
            im.thumbnail((MAX, MAX))
            im.save(out / f'{name}.jpg', quality=90)
            lines, ei_boxes = [], []
            W, H = im.size
            if label.exists():
                for line in label.read_text().splitlines():
                    p = line.split()
                    if len(p) >= 5:
                        lines.append((p[0] if ALL else '0') + ' ' + ' '.join(p[1:5]))  # one class: id -> 0
                        cx, cy, bw, bh = (float(v) for v in p[1:5])
                        ei_boxes.append({'label': names[int(p[0]) if ALL else 0], 'x': round((cx - bw / 2) * W),
                                         'y': round((cy - bh / 2) * H), 'width': round(bw * W), 'height': round(bh * H)})
            ei[f'{name}.jpg'] = ei_boxes
            (out / f'{name}.txt').write_text('\n'.join(lines))
            n += 1
            boxes += len(lines)
    (out / 'classes.txt').write_text('\n'.join(names) + '\n')
    (out / 'bounding_boxes.labels').write_text(json.dumps({'version': 1, 'type': 'bounding-box-labels', 'boundingBoxes': ei}))
    print(f'{out}: {n} pictures, {boxes} boxes')


convert(['train', 'valid'], prefix + '_train')
convert(['test'], prefix + '_test')