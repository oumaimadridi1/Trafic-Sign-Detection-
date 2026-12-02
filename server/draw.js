const sharp = require('sharp');

// Same colours as the dashboard
const PAL = ['#2F6BFF', '#00A6C8', '#6C5CE7', '#0F9D6E', '#E8A31A', '#E5484D', '#0E7490', '#C2410C', '#4F46E5', '#0891B2'];

const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Draws the boxes on a saved picture and returns a JPEG buffer
async function annotate(file, dets, maxWidth) {
  const meta = await sharp(file).metadata();
  const W = Math.min(maxWidth, meta.width);
  const H = Math.round((meta.height * W) / meta.width);
  const base = await sharp(file).resize(W).toBuffer();

  const font = Math.max(13, Math.round(W / 55));
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`;
  for (const d of dets) {
    const color = d.wrong ? '#E5484D' : PAL[d.cls_id % PAL.length];
    const x = d.x1 * W;
    const y = d.y1 * H;
    const text = `${d.label} ${Math.round(d.conf * 100)}%${d.wrong ? ' (wrong)' : ''}`;
    const boxW = text.length * font * 0.56 + 10;
    const labelX = Math.max(0, Math.min(x, W - boxW));
    const labelY = y - font - 8 < 0 ? y : y - font - 8;
    svg += `<rect x="${x}" y="${y}" width="${(d.x2 - d.x1) * W}" height="${(d.y2 - d.y1) * H}" fill="none" stroke="${color}" stroke-width="${Math.max(2, W / 320)}"/>`;
    svg += `<rect x="${labelX}" y="${labelY}" width="${boxW}" height="${font + 8}" fill="${color}"/>`;
    svg += `<text x="${labelX + 5}" y="${labelY + font + 1}" font-family="Arial, sans-serif" font-size="${font}" font-weight="600" fill="#fff">${escapeXml(text)}</text>`;
  }
  svg += '</svg>';

  return sharp(base).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 85 }).toBuffer();
}

module.exports = { annotate };
