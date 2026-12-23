import { CadPanel, CadTextElement, SheetConfig, VectorPath } from '../types/cad';
import { buildTextElementPaths } from './vectorFont';
import { packPanelsIntoSheets } from './sheetEngine';
import { packPanelsTrueShape } from './trueShapeNester';

export interface ParsedCsvTable {
  headers: string[];
  rows: Array<Record<string, string>>;
  delimiter: ',' | ';' | '\t' | 'line';
}

export interface CsvBatchOptions {
  maxCopies?: number;
  useTrueShapeNest?: boolean;
  spacingMm?: number;
  textRoleFallback?: 'engrave' | 'score' | 'cut';
}

export interface CsvBatchResult {
  panels: CadPanel[];
  copiesCreated: number;
  sheetsUsed: number;
  templateColumnUsed: string;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses raw CSV / TSV / semicolon-separated or one-value-per-line text into structured rows.
 */
export function parseCsvTable(rawText: string): ParsedCsvTable {
  const lines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { headers: [], rows: [], delimiter: 'line' };
  }

  const first = lines[0];
  const countChar = (s: string, c: string) => {
    let n = 0;
    let q = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') q = !q;
      else if (!q && s[i] === c) n++;
    }
    return n;
  };

  const semi = countChar(first, ';');
  const comma = countChar(first, ',');
  const tab = countChar(first, '\t');

  if (semi === 0 && comma === 0 && tab === 0) {
    // Plain one-item-per-line list (headerless -> column "nome")
    const looksLikeHeader =
      lines.length > 1 && /^(nome|name|texto|text|label|titulo|título)$/i.test(first);
    const dataLines = looksLikeHeader ? lines.slice(1) : lines;
    const header = looksLikeHeader ? first : 'nome';
    return {
      headers: [header],
      rows: dataLines.map((val) => ({ [header]: val })),
      delimiter: 'line',
    };
  }

  const delimiter: ',' | ';' | '\t' =
    tab >= semi && tab >= comma ? '\t' : semi >= comma ? ';' : ',';

  const rawHeaders = splitDelimitedLine(first, delimiter);
  const headers = rawHeaders.map((h, i) => h || `col${i + 1}`);
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < lines.length; r++) {
    const cells = splitDelimitedLine(lines[r], delimiter);
    if (cells.every((c) => !c)) continue;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    rows.push(row);
  }

  // Single header-only line? Treat line 1 as single data row
  if (rows.length === 0) {
    const row: Record<string, string> = {};
    rawHeaders.forEach((val, idx) => {
      row[`col${idx + 1}`] = val;
    });
    return {
      headers: rawHeaders.map((_, idx) => `col${idx + 1}`),
      rows: [row],
      delimiter,
    };
  }

  return { headers, rows, delimiter };
}

function interpolateText(
  template: string,
  row: Record<string, string>,
  headers: string[],
  fallbackPrimary: boolean
): string {
  let replacedAny = false;
  const result = template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, token: string) => {
    const key = token.trim();
    const numericIdx = Number(key);
    if (Number.isInteger(numericIdx) && numericIdx >= 1 && numericIdx <= headers.length) {
      replacedAny = true;
      return row[headers[numericIdx - 1]] ?? '';
    }
    const foundHeader = headers.find((h) => h.toLowerCase() === key.toLowerCase());
    if (foundHeader) {
      replacedAny = true;
      return row[foundHeader] ?? '';
    }
    return '';
  });
  if (replacedAny) return result;
  if (fallbackPrimary && headers.length > 0) {
    return row[headers[0]] ?? template;
  }
  return template;
}

/**
 * Generates personalized batch copies of template panels using CSV rows,
 * substituting `{{coluna}}` / `{{1}}` tokens or attaching centered engraving text.
 */
export function generateCsvBatchPanels(
  templatePanels: CadPanel[],
  templateTexts: CadTextElement[],
  rows: Array<Record<string, string>>,
  sheetConfig: SheetConfig,
  options?: CsvBatchOptions
): CsvBatchResult {
  const maxCopies = Math.max(1, Math.min(100, options?.maxCopies ?? 100));
  const spacingMm = Math.max(1, options?.spacingMm ?? sheetConfig.spacingMm ?? 5);
  const safeTemplates = templatePanels.filter((p) => !p.hidden && p.paths.length > 0);
  const limitedRows = rows.slice(0, maxCopies);

  if (safeTemplates.length === 0 || limitedRows.length === 0) {
    return { panels: [], copiesCreated: 0, sheetsUsed: 0, templateColumnUsed: '' };
  }

  const headers = Object.keys(limitedRows[0] ?? {});
  const primaryCol = headers[0] ?? 'nome';
  const hasPlaceholder = templateTexts.some((t) => /\{\{\s*[^}]+\s*\}\}/.test(t.text));
  const allCloned: CadPanel[] = [];

  limitedRows.forEach((row, rIdx) => {
    const primaryVal = (row[primaryCol] ?? `#${rIdx + 1}`).trim() || `#${rIdx + 1}`;
    const shortTag = primaryVal.slice(0, 18);

    // Clone template panels for this row
    const copyPanels: CadPanel[] = safeTemplates.map((src, pIdx) => {
      const clonedPaths: VectorPath[] = src.paths.map((path, pathIdx) => {
        // Also substitute {{col}} labels when present on path text
        const nextLabel = path.label
          ? interpolateText(path.label, row, headers, false)
          : undefined;
        return {
          ...path,
          id: `${path.id}-b${rIdx + 1}-${pathIdx}`,
          label: nextLabel,
          points: path.points.map((pt) => ({ x: pt.x, y: pt.y })),
        };
      });

      return {
        ...src,
        id: `${src.id}-csv-${rIdx + 1}-${pIdx}`,
        label:
          safeTemplates.length === 1
            ? `${src.label} · ${shortTag}`
            : `${src.label} (${shortTag})`,
        nestedX: 0,
        nestedY: 0,
        sheetIndex: 0,
        paths: clonedPaths,
      };
    });

    // Attach personalized text elements converted into panel-local vector paths
    const activeTexts = templateTexts.filter((t) => t.enabled);
    if (activeTexts.length > 0) {
      activeTexts.forEach((txt, tIdx) => {
        const nextTextStr = interpolateText(
          txt.text,
          row,
          headers,
          !hasPlaceholder && tIdx === 0
        );
        const adjustedText: CadTextElement = {
          ...txt,
          id: `${txt.id}-b${rIdx + 1}`,
          text: nextTextStr,
          // Keep cachedNormalizedPaths only when text did not change
          cachedNormalizedPaths:
            nextTextStr === txt.text ? txt.cachedNormalizedPaths : undefined,
        };
        const textPaths = buildTextElementPaths(adjustedText);
        if (textPaths.length === 0) return;

        // Place onto the panel covering text center, or fallback to copyPanels[0]
        const tx = adjustedText.x + adjustedText.widthMm / 2;
        const ty = adjustedText.y + adjustedText.heightMm / 2;
        let hostIdx = 0;
        for (let i = 0; i < safeTemplates.length; i++) {
          const st = safeTemplates[i];
          if (
            tx >= st.nestedX &&
            tx <= st.nestedX + st.widthMm &&
            ty >= st.nestedY &&
            ty <= st.nestedY + st.heightMm
          ) {
            hostIdx = i;
            break;
          }
        }
        const hostSrc = safeTemplates[hostIdx];
        const localPaths: VectorPath[] = textPaths.map((tp) => ({
          ...tp,
          id: `${tp.id}-csv-${rIdx + 1}`,
          source: 'text',
          points: tp.points.map((pt) => ({
            x: Number((pt.x - hostSrc.nestedX).toFixed(3)),
            y: Number((pt.y - hostSrc.nestedY).toFixed(3)),
          })),
        }));
        copyPanels[hostIdx].paths.push(...localPaths);
      });
    } else {
      // No text element on sheet -> automatically stamp centered primary CSV text onto panel 0
      const host = copyPanels[0];
      const textW = Math.max(12, Math.min(host.widthMm * 0.78, Math.max(18, primaryVal.length * 6.5)));
      const textH = Math.max(4.5, Math.min(host.heightMm * 0.28, 12));
      const autoText: CadTextElement = {
        id: `csv-auto-${rIdx + 1}`,
        text: primaryVal,
        x: (host.widthMm - textW) / 2,
        y: (host.heightMm - textH) / 2,
        widthMm: textW,
        heightMm: textH,
        rotationDeg: 0,
        role: options?.textRoleFallback ?? 'engrave',
        fontStyle: 'single-stroke',
        enabled: true,
        sheetIndex: 0,
      };
      const autoPaths = buildTextElementPaths(autoText);
      host.paths.push(...autoPaths);
    }

    allCloned.push(...copyPanels);
  });

  const packed = options?.useTrueShapeNest
    ? packPanelsTrueShape(allCloned, {
        ...sheetConfig,
        spacingMm,
      }).panels
    : packPanelsIntoSheets(allCloned, {
        ...sheetConfig,
        spacingMm,
      });

  const maxSheet = packed.reduce((m, p) => Math.max(m, p.sheetIndex ?? 0), 0);

  return {
    panels: packed,
    copiesCreated: limitedRows.length,
    sheetsUsed: packed.length > 0 ? maxSheet + 1 : 0,
    templateColumnUsed: primaryCol,
  };
}
