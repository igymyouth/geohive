// @ts-expect-error qrcode/lib/browser.js avoids pngjs/fs Node deps in neutral/Worker bundles
import QRCodeBrowser from "qrcode/lib/browser.js";
import type * as QRCodeTypes from "qrcode";

const QRCode = QRCodeBrowser as typeof QRCodeTypes;

export type QrTheme = "survey" | "mono";

export interface QrRenderOptions {
  theme?: QrTheme;
  label?: string;
  margin?: number;
  errorCorrectionLevel?: "L" | "M" | "Q" | "H";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates a deterministic SVG QR code in I-GYM survey-sheet or monochrome style.
 */
export function renderQrSvg(targetUrl: string, options: QrRenderOptions = {}): string {
  const theme: QrTheme = options.theme === "mono" ? "mono" : "survey";
  const fg = theme === "mono" ? "#111111" : "#2B1D12";
  const bg = theme === "mono" ? "#FFFFFF" : "#FFFBF3";
  const accent = theme === "mono" ? "#111111" : "#B04E17";
  const margin = Number.isFinite(options.margin)
    ? Math.max(1, Math.min(6, Number(options.margin)))
    : 3;
  const label = (options.label || "").trim().slice(0, 64);
  const ecl = options.errorCorrectionLevel || "M";

  const qr = QRCode.create(targetUrl, { errorCorrectionLevel: ecl });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const total = size + margin * 2;
  const footerHeight = label ? 5 : 0;
  const viewHeight = total + footerHeight;

  const paths: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (data[row * size + col]) {
        paths.push(`M${col + margin} ${row + margin}h1v1h-1z`);
      }
    }
  }

  const labelSvg = label
    ? `<line x1="${margin}" y1="${total - 0.5}" x2="${total - margin}" y2="${total - 0.5}" stroke="${escapeXml(accent)}" stroke-width="0.28" />` +
      `<text x="${total / 2}" y="${total + 2.8}" text-anchor="middle" fill="${escapeXml(fg)}" font-family="IBM Plex Mono, Courier New, monospace" font-size="2.05" letter-spacing="0.06">${escapeXml(label)}</text>`
    : "";

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${viewHeight}" width="360" height="${Math.round((360 * viewHeight) / total)}" role="img" aria-label="QR code for ${escapeXml(targetUrl)}" shape-rendering="crispEdges">`,
    `<rect width="${total}" height="${viewHeight}" fill="${escapeXml(bg)}" />`,
    `<rect x="0.35" y="0.35" width="${total - 0.7}" height="${viewHeight - 0.7}" fill="none" stroke="${escapeXml(accent)}" stroke-width="0.35" />`,
    `<path d="${paths.join("")}" fill="${escapeXml(fg)}" />`,
    labelSvg,
    `</svg>`,
  ].join("");
}
