const COLORS = ['#2F6BFF', '#00A6C8', '#6C5CE7', '#0F9D6E', '#E8A31A', '#E5484D', '#0E7490', '#C2410C', '#4F46E5', '#0891B2'];

export const colorOf = (id) => COLORS[((id % COLORS.length) + COLORS.length) % COLORS.length];
export const pct = (x) => (x * 100).toFixed(0) + '%';
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// Draws the boxes on a canvas (the picture is already on it). Coordinates are 0..1.
export function drawBoxes(canvas, dets) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const font = Math.max(13, Math.round(W / 55));
  ctx.lineWidth = Math.max(2, W / 320);
  ctx.font = `600 ${font}px system-ui`;
  for (const d of dets) {
    const x = d.x1 * W;
    const y = d.y1 * H;
    const color = colorOf(d.cls_id);
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, (d.x2 - d.x1) * W, (d.y2 - d.y1) * H);

    const text = `${d.label} ${pct(d.conf)}`;
    const labelW = ctx.measureText(text).width + 10;
    const labelH = font + 8;
    const labelX = Math.max(0, Math.min(x, W - labelW));
    const labelY = y - labelH < 0 ? y : y - labelH;
    ctx.fillStyle = color;
    ctx.fillRect(labelX, labelY, labelW, labelH);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, labelX + 5, labelY + labelH - 7);
  }
}

// A beep, then the speed limit read out loud
let audio;
export function announce(label) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.18);
    const number = label.match(/\d+/);
    if ('speechSynthesis' in window && number) {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance('Speed limit ' + number[0]));
    }
  } catch { /* no sound available, that is fine */ }
}
