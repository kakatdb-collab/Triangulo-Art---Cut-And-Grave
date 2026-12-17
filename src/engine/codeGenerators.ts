import QRCode from 'qrcode';
import { CadPanel, LayerRole, VectorPath } from '../types/cad';
import { buildTextElementPaths } from './vectorFont';

export type CodeKind = 'qr' | 'barcode';
export type QrTabKind = 'content' | 'wifi' | 'contact';
export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrWifiPayload {
  ssid: string;
  password: string;
  encryption: 'WPA' | 'WEP' | 'nopass';
  hidden: boolean;
}

export interface QrContactPayload {
  firstName: string;
  lastName: string;
  address: string;
  phone: string;
  note: string;
  email: string;
  website: string;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function escapeWifiField(v: string): string {
  return v.replace(/([\\;,:"])/g, '\\$1');
}

export function buildWifiQrString(wifi: QrWifiPayload): string {
  const ssid = escapeWifiField(wifi.ssid.trim());
  const pwd = escapeWifiField(wifi.password);
  const sec = wifi.encryption;
  const hidden = wifi.hidden ? 'true' : 'false';
  return `WIFI:T:${sec};S:${ssid};P:${pwd};H:${hidden};;`;
}

export function buildVCardQrString(contact: QrContactPayload): string {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${contact.lastName.trim()};${contact.firstName.trim()};;;`,
    `FN:${[contact.firstName.trim(), contact.lastName.trim()].filter(Boolean).join(' ')}`,
  ];
  if (contact.phone.trim()) lines.push(`TEL;TYPE=CELL:${contact.phone.trim()}`);
  if (contact.email.trim()) lines.push(`EMAIL:${contact.email.trim()}`);
  if (contact.address.trim()) lines.push(`ADR:;;${contact.address.trim()};;;;`);
  if (contact.website.trim()) lines.push(`URL:${contact.website.trim()}`);
  if (contact.note.trim()) lines.push(`NOTE:${contact.note.trim()}`);
  lines.push('END:VCARD');
  return lines.join('\n');
}

export interface QrMatrixResult {
  size: number; // modules per side
  modules: boolean[][];
}

export function computeQrMatrix(
  text: string,
  errorCorrectionLevel: QrErrorCorrection = 'Q'
): QrMatrixResult {
  const payload = text.trim() || 'https://cutandgrave.app';
  const qr = QRCode.create(payload, { errorCorrectionLevel });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(data[r * size + c]));
    }
    modules.push(row);
  }
  return { size, modules };
}

/**
 * Generates a laser-ready QR Code CadPanel.
 * Merges consecutive horizontal dark modules into clean rectangles so laser engraving
 * is significantly faster and produces crisp edges.
 */
export function createQrCodePanel(options: {
  payload: string;
  label?: string;
  tolerance: QrErrorCorrection;
  sizeMm: number;
  x: number;
  y: number;
  sheetIndex: number;
  role?: LayerRole;
  includeCutBorder?: boolean;
}): CadPanel {
  const { size, modules } = computeQrMatrix(options.payload, options.tolerance);
  const role: LayerRole = options.role ?? 'engrave';
  const layerId = role === 'cut' ? 'layer-cut' : role === 'score' ? 'layer-score' : 'layer-engrave';

  const quietModules = 2;
  const totalModules = size + quietModules * 2;
  const cellMm = options.sizeMm / totalModules;
  const id = `qr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const paths: VectorPath[] = [];
  let pIdx = 0;

  if (options.includeCutBorder) {
    paths.push({
      id: `${id}-border`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      source: 'qrcode',
      points: [
        { x: 0, y: 0 },
        { x: round3(options.sizeMm), y: 0 },
        { x: round3(options.sizeMm), y: round3(options.sizeMm) },
        { x: 0, y: round3(options.sizeMm) },
        { x: 0, y: 0 },
      ],
    });
  }

  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r][c]) {
        c++;
        continue;
      }
      const startC = c;
      while (c < size && modules[r][c]) c++;
      const runLen = c - startC;

      const x0 = round3((quietModules + startC) * cellMm);
      const y0 = round3((quietModules + r) * cellMm);
      const x1 = round3((quietModules + startC + runLen) * cellMm);
      const y1 = round3((quietModules + r + 1) * cellMm);

      paths.push({
        id: `${id}-m-${pIdx++}`,
        layerId,
        role,
        closed: true,
        source: 'qrcode',
        points: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
          { x: x0, y: y0 },
        ],
      });
    }
  }

  return {
    id,
    label: options.label || `Código QR (${options.sizeMm}×${options.sizeMm}mm)`,
    widthMm: round3(options.sizeMm),
    heightMm: round3(options.sizeMm),
    nestedX: round3(options.x),
    nestedY: round3(options.y),
    sheetIndex: options.sheetIndex,
    processTag: 'Código QR',
    paths,
  };
}

// === Real Code 128B Barcode Encoder ===
// Standard 107 Code-128 bar/space width patterns (each sums to 11 modules; Stop has 13)
const CODE128_PATTERNS: string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export interface BarcodeBarsResult {
  totalModules: number;
  bars: Array<{ startModule: number; widthModules: number }>;
  sanitizedText: string;
}

export function encodeCode128B(rawText: string): BarcodeBarsResult {
  // Keep printable ASCII 32..126
  const sanitized =
    (rawText || 'CUTANDGRAVE')
      .replace(/[^\x20-\x7E]/g, '')
      .slice(0, 64) || 'CUTANDGRAVE';

  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < sanitized.length; i++) {
    const val = sanitized.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const bars: Array<{ startModule: number; widthModules: number }> = [];
  let cursor = 0;
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]);
      if (i % 2 === 0) {
        bars.push({ startModule: cursor, widthModules: w });
      }
      cursor += w;
    }
  }
  return { totalModules: cursor, bars, sanitizedText: sanitized };
}

export function createBarcodePanel(options: {
  payload: string;
  widthMm: number;
  heightMm: number;
  x: number;
  y: number;
  sheetIndex: number;
  role?: LayerRole;
  showText?: boolean;
  includeCutBorder?: boolean;
}): CadPanel {
  const { totalModules, bars, sanitizedText } = encodeCode128B(options.payload);
  const role: LayerRole = options.role ?? 'engrave';
  const layerId = role === 'cut' ? 'layer-cut' : role === 'score' ? 'layer-score' : 'layer-engrave';

  const padX = Math.max(3, options.widthMm * 0.06);
  const padY = Math.max(2, options.heightMm * 0.08);
  const showText = options.showText !== false;
  const textZoneH = showText ? Math.min(7, options.heightMm * 0.24) : 0;
  const barsTop = padY;
  const barsBottom = Math.max(barsTop + 5, options.heightMm - padY - textZoneH);
  const moduleW = (options.widthMm - padX * 2) / totalModules;

  const id = `barcode-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const paths: VectorPath[] = [];

  if (options.includeCutBorder) {
    paths.push({
      id: `${id}-border`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      source: 'qrcode',
      points: [
        { x: 0, y: 0 },
        { x: round3(options.widthMm), y: 0 },
        { x: round3(options.widthMm), y: round3(options.heightMm) },
        { x: 0, y: round3(options.heightMm) },
        { x: 0, y: 0 },
      ],
    });
  }

  bars.forEach((b, idx) => {
    const x0 = round3(padX + b.startModule * moduleW);
    const x1 = round3(padX + (b.startModule + b.widthModules) * moduleW);
    paths.push({
      id: `${id}-bar-${idx}`,
      layerId,
      role,
      closed: true,
      source: 'qrcode',
      points: [
        { x: x0, y: round3(barsTop) },
        { x: x1, y: round3(barsTop) },
        { x: x1, y: round3(barsBottom) },
        { x: x0, y: round3(barsBottom) },
        { x: x0, y: round3(barsTop) },
      ],
    });
  });

  if (showText && textZoneH >= 2.5) {
    const txtPaths = buildTextElementPaths({
      id: `${id}-txt`,
      text: sanitizedText,
      x: padX,
      y: barsBottom + 1.2,
      widthMm: options.widthMm - padX * 2,
      heightMm: Math.max(2.5, textZoneH - 1.5),
      rotationDeg: 0,
      fontStyle: 'single-stroke',
      role,
      sheetIndex: options.sheetIndex,
      enabled: true,
    });
    paths.push(...txtPaths);
  }

  return {
    id,
    label: `Cód. Barras (${sanitizedText.slice(0, 14)})`,
    widthMm: round3(options.widthMm),
    heightMm: round3(options.heightMm),
    nestedX: round3(options.x),
    nestedY: round3(options.y),
    sheetIndex: options.sheetIndex,
    processTag: 'Código de Barras',
    paths,
  };
}
