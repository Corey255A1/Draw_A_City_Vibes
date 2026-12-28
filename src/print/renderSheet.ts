import QRCode from 'qrcode';
import { MARKER, MARKERS, PAGE, PX_PER_MM, QR, TEX_RECT, qrPayload } from '../shared/template';
import type { SheetTemplate } from '../shared/types';

/** Draws the complete printable page. Everything is in page mm, so any resolution gives the same sheet. */
export function renderSheet(canvas: HTMLCanvasElement, template: SheetTemplate, lines: CanvasImageSource, pxPerMm: number): void {
  canvas.width = Math.round(PAGE.w * pxPerMm);
  canvas.height = Math.round(PAGE.h * pxPerMm);
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.setTransform(pxPerMm, 0, 0, pxPerMm, 0, 0);
  c.imageSmoothingQuality = 'high';
  c.drawImage(lines, TEX_RECT.x, TEX_RECT.y, TEX_RECT.w, TEX_RECT.h);

  c.fillStyle = '#000';
  const font = '"Baloo 2","Comic Neue","Comic Sans MS","Chalkboard SE",ui-rounded,system-ui,sans-serif';
  c.textBaseline = 'alphabetic';
  c.font = `800 13px ${font}`;
  c.fillText(template.title, 25, 21, 90);
  c.font = `500 4.6px ${font}`;
  c.fillText('Color me, then scan me into the city!', 25.5, 30, 90);

  c.font = `600 5px ${font}`;
  c.fillText('My name:', 162, 27);
  c.lineWidth = 0.4;
  c.beginPath(); c.moveTo(186, 28); c.lineTo(254, 28); c.stroke();

  c.font = `600 3.6px ${font}`;
  c.fillStyle = '#777';
  c.textAlign = 'center';
  for (const p of template.panels) {
    const [x, y, w] = p.rect;
    c.fillText(p.label, TEX_RECT.x + (x + w / 2) / PX_PER_MM, TEX_RECT.y + y / PX_PER_MM - 1.2);
  }
  c.font = `500 3.4px ${font}`;
  c.fillText('Keep the square code and the four corner circles clean so the camera can find them.', PAGE.w / 2, PAGE.h - 7);
  c.textAlign = 'left';

  // Uppercase payload = alphanumeric mode, which is what fits a big-module version 1 symbol.
  const qr = QRCode.create([{ data: qrPayload(template.id, template.version), mode: 'alphanumeric' }], { errorCorrectionLevel: 'Q', version: 1 });
  const n = qr.modules.size, m = QR.size / n;
  c.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (qr.modules.get(y, x)) c.fillRect(QR.x + x * m - 0.01, QR.y + y * m - 0.01, m + 0.02, m + 0.02);
  }
  for (const k of MARKERS) {
    for (const [r, color] of [[MARKER.outer, '#000'], [MARKER.ring, '#fff'], [MARKER.dot, '#000']] as const) {
      c.fillStyle = color;
      c.beginPath(); c.arc(k.x, k.y, r, 0, Math.PI * 2); c.fill();
    }
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
}
