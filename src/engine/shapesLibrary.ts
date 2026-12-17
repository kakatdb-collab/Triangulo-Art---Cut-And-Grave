import { CadPanel, LayerRole, Point2D, VectorPath } from '../types/cad';

export type ShapeLibraryCategory = 'Forma' | 'Natureza' | 'Animal' | 'Emoji' | 'Outro';

export interface ShapePresetDef {
  id: string;
  name: string;
  category: ShapeLibraryCategory;
  defaultSizeMm: number;
  /** Returns one or more paths normalized in [0..1, 0..1] */
  buildPaths: () => Array<{ points: Point2D[]; closed: boolean; isHole?: boolean }>;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function regularPolygon(sides: number, startAngleDeg = -90, rx = 0.48, ry = 0.48): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= sides; i++) {
    const a = ((startAngleDeg + (i * 360) / sides) * Math.PI) / 180;
    pts.push({ x: round3(0.5 + Math.cos(a) * rx), y: round3(0.5 + Math.sin(a) * ry) });
  }
  return pts;
}

function starPolygon(pointsCount: number, outerR = 0.48, innerR = 0.21): Point2D[] {
  const pts: Point2D[] = [];
  const total = pointsCount * 2;
  for (let i = 0; i <= total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = ((-90 + (i * 360) / total) * Math.PI) / 180;
    pts.push({ x: round3(0.5 + Math.cos(a) * r), y: round3(0.5 + Math.sin(a) * r) });
  }
  return pts;
}

function circlePoints(cx: number, cy: number, rx: number, ry = rx, segs = 36): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: round3(cx + Math.cos(a) * rx), y: round3(cy + Math.sin(a) * ry) });
  }
  return pts;
}

function arcPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  segs = 20
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = ((startDeg + ((endDeg - startDeg) * i) / segs) * Math.PI) / 180;
    pts.push({ x: round3(cx + Math.cos(a) * rx), y: round3(cy + Math.sin(a) * ry) });
  }
  return pts;
}

function heartPoints(segs = 48): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push({ x: round3(0.5 + x * 0.029), y: round3(0.48 + y * 0.029) });
  }
  return pts;
}

function gearPoints(teeth = 10, outerR = 0.48, rootR = 0.37): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < teeth; i++) {
    const base = (i / teeth) * Math.PI * 2;
    const step = (Math.PI * 2) / teeth;
    const angles = [
      [base, rootR],
      [base + step * 0.16, rootR],
      [base + step * 0.24, outerR],
      [base + step * 0.56, outerR],
      [base + step * 0.64, rootR],
    ];
    for (const [a, r] of angles) {
      pts.push({ x: round3(0.5 + Math.cos(a) * r), y: round3(0.5 + Math.sin(a) * r) });
    }
  }
  pts.push({ ...pts[0] });
  return pts;
}

function snowflakePaths(): Array<{ points: Point2D[]; closed: boolean; isHole?: boolean }> {
  const out: Array<{ points: Point2D[]; closed: boolean }> = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const ex = 0.5 + cos * 0.46;
    const ey = 0.5 + sin * 0.46;
    out.push({
      closed: false,
      points: [
        { x: 0.5, y: 0.5 },
        { x: round3(ex), y: round3(ey) },
      ],
    });
    // Branches at 0.22 and 0.34
    for (const dist of [0.22, 0.34]) {
      const bx = 0.5 + cos * dist;
      const by = 0.5 + sin * dist;
      const bLen = dist === 0.22 ? 0.12 : 0.09;
      for (const side of [-1, 1]) {
        const ba = a + side * 0.82;
        out.push({
          closed: false,
          points: [
            { x: round3(bx), y: round3(by) },
            { x: round3(bx + Math.cos(ba) * bLen), y: round3(by + Math.sin(ba) * bLen) },
          ],
        });
      }
    }
  }
  out.push({ closed: true, points: regularPolygon(6, 0, 0.12, 0.12) });
  return out;
}

function flowerPoints(petals = 6, segs = 96): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const r = 0.31 + 0.16 * Math.cos(petals * t);
    pts.push({ x: round3(0.5 + Math.cos(t) * r), y: round3(0.5 + Math.sin(t) * r) });
  }
  return pts;
}

function butterflyPoints(segs = 80): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const r =
      Math.exp(Math.sin(t)) - 2 * Math.cos(4 * t) + Math.pow(Math.sin((2 * t - Math.PI) / 24), 5);
    const x = Math.sin(t) * r * 0.115;
    const y = -Math.cos(t) * r * 0.115;
    pts.push({ x: round3(0.5 + x), y: round3(0.53 + y) });
  }
  return pts;
}

function cloudPoints(): Point2D[] {
  return [
    { x: 0.22, y: 0.74 },
    { x: 0.12, y: 0.70 },
    { x: 0.08, y: 0.59 },
    { x: 0.12, y: 0.47 },
    { x: 0.22, y: 0.42 },
    { x: 0.25, y: 0.30 },
    { x: 0.36, y: 0.22 },
    { x: 0.50, y: 0.24 },
    { x: 0.60, y: 0.18 },
    { x: 0.74, y: 0.22 },
    { x: 0.82, y: 0.34 },
    { x: 0.90, y: 0.42 },
    { x: 0.93, y: 0.56 },
    { x: 0.87, y: 0.69 },
    { x: 0.77, y: 0.74 },
    { x: 0.22, y: 0.74 },
  ];
}

export const SHAPE_LIBRARY_CATEGORIES: ShapeLibraryCategory[] = [
  'Forma',
  'Natureza',
  'Animal',
  'Emoji',
  'Outro',
];

export const SHAPE_LIBRARY: ShapePresetDef[] = [
  // === FORMA ===
  {
    id: 'shape-square',
    name: 'Quadrado',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.04, y: 0.04 },
          { x: 0.96, y: 0.04 },
          { x: 0.96, y: 0.96 },
          { x: 0.04, y: 0.96 },
          { x: 0.04, y: 0.04 },
        ],
      },
    ],
  },
  {
    id: 'shape-circle',
    name: 'Círculo',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: circlePoints(0.5, 0.5, 0.47) }],
  },
  {
    id: 'shape-triangle',
    name: 'Triângulo',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: regularPolygon(3, -90) }],
  },
  {
    id: 'shape-diamond',
    name: 'Losango',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: regularPolygon(4, -90, 0.42, 0.48) }],
  },
  {
    id: 'shape-pentagon',
    name: 'Pentágono',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: regularPolygon(5, -90) }],
  },
  {
    id: 'shape-hexagon',
    name: 'Hexágono',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: regularPolygon(6, 0) }],
  },
  {
    id: 'shape-octagon',
    name: 'Octógono',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: regularPolygon(8, 22.5) }],
  },
  {
    id: 'shape-star5',
    name: 'Estrela 5 Pontas',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: starPolygon(5, 0.48, 0.2) }],
  },
  {
    id: 'shape-star8',
    name: 'Selo 8 Pontas',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: starPolygon(8, 0.48, 0.34) }],
  },
  {
    id: 'shape-heart',
    name: 'Coração',
    category: 'Forma',
    defaultSizeMm: 50,
    buildPaths: () => [{ closed: true, points: heartPoints() }],
  },
  {
    id: 'shape-tag',
    name: 'Etiqueta / Chaveiro',
    category: 'Forma',
    defaultSizeMm: 60,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.06, y: 0.36 },
          { x: 0.24, y: 0.14 },
          { x: 0.94, y: 0.14 },
          { x: 0.94, y: 0.86 },
          { x: 0.24, y: 0.86 },
          { x: 0.06, y: 0.64 },
          { x: 0.06, y: 0.36 },
        ],
      },
      { closed: true, isHole: true, points: circlePoints(0.22, 0.5, 0.075) },
    ],
  },
  {
    id: 'shape-shield',
    name: 'Escudo',
    category: 'Forma',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.5, y: 0.04 },
          { x: 0.9, y: 0.16 },
          { x: 0.87, y: 0.54 },
          { x: 0.72, y: 0.78 },
          { x: 0.5, y: 0.96 },
          { x: 0.28, y: 0.78 },
          { x: 0.13, y: 0.54 },
          { x: 0.1, y: 0.16 },
          { x: 0.5, y: 0.04 },
        ],
      },
    ],
  },

  // === NATUREZA ===
  {
    id: 'nature-snowflake',
    name: 'Floco de Neve',
    category: 'Natureza',
    defaultSizeMm: 55,
    buildPaths: snowflakePaths,
  },
  {
    id: 'nature-flower',
    name: 'Flor 6 Pétalas',
    category: 'Natureza',
    defaultSizeMm: 50,
    buildPaths: () => [
      { closed: true, points: flowerPoints(6) },
      { closed: true, isHole: true, points: circlePoints(0.5, 0.5, 0.12) },
    ],
  },
  {
    id: 'nature-leaf',
    name: 'Folha',
    category: 'Natureza',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.12, y: 0.88 },
          { x: 0.18, y: 0.52 },
          { x: 0.38, y: 0.24 },
          { x: 0.86, y: 0.12 },
          { x: 0.76, y: 0.58 },
          { x: 0.48, y: 0.82 },
          { x: 0.12, y: 0.88 },
        ],
      },
      {
        closed: false,
        points: [
          { x: 0.14, y: 0.86 },
          { x: 0.76, y: 0.22 },
        ],
      },
    ],
  },
  {
    id: 'nature-pine',
    name: 'Pinheiro',
    category: 'Natureza',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.5, y: 0.05 },
          { x: 0.74, y: 0.34 },
          { x: 0.62, y: 0.34 },
          { x: 0.82, y: 0.58 },
          { x: 0.68, y: 0.58 },
          { x: 0.88, y: 0.80 },
          { x: 0.58, y: 0.80 },
          { x: 0.58, y: 0.95 },
          { x: 0.42, y: 0.95 },
          { x: 0.42, y: 0.80 },
          { x: 0.12, y: 0.80 },
          { x: 0.32, y: 0.58 },
          { x: 0.18, y: 0.58 },
          { x: 0.38, y: 0.34 },
          { x: 0.26, y: 0.34 },
          { x: 0.5, y: 0.05 },
        ],
      },
    ],
  },
  {
    id: 'nature-sun',
    name: 'Sol',
    category: 'Natureza',
    defaultSizeMm: 50,
    buildPaths: () => [
      { closed: true, points: starPolygon(12, 0.48, 0.33) },
      { closed: true, isHole: true, points: circlePoints(0.5, 0.5, 0.21) },
    ],
  },
  {
    id: 'nature-moon',
    name: 'Lua Crescente',
    category: 'Natureza',
    defaultSizeMm: 50,
    buildPaths: () => {
      const outer = arcPoints(0.5, 0.5, 0.44, 0.44, -60, 240, 30);
      const inner = arcPoints(0.66, 0.46, 0.34, 0.34, 215, -35, 24);
      const pts = [...outer, ...inner, outer[0]];
      return [{ closed: true, points: pts }];
    },
  },
  {
    id: 'nature-cloud',
    name: 'Nuvem',
    category: 'Natureza',
    defaultSizeMm: 60,
    buildPaths: () => [{ closed: true, points: cloudPoints() }],
  },
  {
    id: 'nature-mountain',
    name: 'Montanha',
    category: 'Natureza',
    defaultSizeMm: 65,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.05, y: 0.86 },
          { x: 0.36, y: 0.22 },
          { x: 0.54, y: 0.52 },
          { x: 0.69, y: 0.32 },
          { x: 0.95, y: 0.86 },
          { x: 0.05, y: 0.86 },
        ],
      },
    ],
  },

  // === ANIMAL ===
  {
    id: 'animal-paw',
    name: 'Pata Pet',
    category: 'Animal',
    defaultSizeMm: 50,
    buildPaths: () => [
      { closed: true, points: circlePoints(0.5, 0.68, 0.24, 0.2) },
      { closed: true, points: circlePoints(0.22, 0.44, 0.1, 0.13) },
      { closed: true, points: circlePoints(0.41, 0.28, 0.1, 0.14) },
      { closed: true, points: circlePoints(0.59, 0.28, 0.1, 0.14) },
      { closed: true, points: circlePoints(0.78, 0.44, 0.1, 0.13) },
    ],
  },
  {
    id: 'animal-butterfly',
    name: 'Borboleta',
    category: 'Animal',
    defaultSizeMm: 55,
    buildPaths: () => [{ closed: true, points: butterflyPoints() }],
  },
  {
    id: 'animal-cat',
    name: 'Gato',
    category: 'Animal',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.2, y: 0.42 },
          { x: 0.18, y: 0.12 },
          { x: 0.38, y: 0.28 },
          { x: 0.62, y: 0.28 },
          { x: 0.82, y: 0.12 },
          { x: 0.8, y: 0.42 },
          { x: 0.86, y: 0.62 },
          { x: 0.74, y: 0.84 },
          { x: 0.5, y: 0.9 },
          { x: 0.26, y: 0.84 },
          { x: 0.14, y: 0.62 },
          { x: 0.2, y: 0.42 },
        ],
      },
      { closed: true, isHole: true, points: circlePoints(0.37, 0.53, 0.05) },
      { closed: true, isHole: true, points: circlePoints(0.63, 0.53, 0.05) },
    ],
  },
  {
    id: 'animal-fish',
    name: 'Peixe',
    category: 'Animal',
    defaultSizeMm: 60,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.08, y: 0.5 },
          { x: 0.28, y: 0.24 },
          { x: 0.56, y: 0.24 },
          { x: 0.74, y: 0.44 },
          { x: 0.93, y: 0.24 },
          { x: 0.88, y: 0.5 },
          { x: 0.93, y: 0.76 },
          { x: 0.74, y: 0.56 },
          { x: 0.56, y: 0.76 },
          { x: 0.28, y: 0.76 },
          { x: 0.08, y: 0.5 },
        ],
      },
      { closed: true, isHole: true, points: circlePoints(0.24, 0.46, 0.045) },
    ],
  },
  {
    id: 'animal-bird',
    name: 'Pássaro',
    category: 'Animal',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.08, y: 0.44 },
          { x: 0.22, y: 0.36 },
          { x: 0.36, y: 0.24 },
          { x: 0.54, y: 0.36 },
          { x: 0.84, y: 0.16 },
          { x: 0.76, y: 0.48 },
          { x: 0.92, y: 0.58 },
          { x: 0.66, y: 0.72 },
          { x: 0.38, y: 0.76 },
          { x: 0.2, y: 0.62 },
          { x: 0.08, y: 0.44 },
        ],
      },
    ],
  },
  {
    id: 'animal-bone',
    name: 'Osso Pet',
    category: 'Animal',
    defaultSizeMm: 65,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.24, y: 0.38 },
          { x: 0.76, y: 0.38 },
          { x: 0.82, y: 0.24 },
          { x: 0.94, y: 0.30 },
          { x: 0.88, y: 0.50 },
          { x: 0.94, y: 0.70 },
          { x: 0.82, y: 0.76 },
          { x: 0.76, y: 0.62 },
          { x: 0.24, y: 0.62 },
          { x: 0.18, y: 0.76 },
          { x: 0.06, y: 0.70 },
          { x: 0.12, y: 0.50 },
          { x: 0.06, y: 0.30 },
          { x: 0.18, y: 0.24 },
          { x: 0.24, y: 0.38 },
        ],
      },
    ],
  },

  // === EMOJI ===
  {
    id: 'emoji-smile',
    name: 'Sorriso',
    category: 'Emoji',
    defaultSizeMm: 50,
    buildPaths: () => [
      { closed: true, points: circlePoints(0.5, 0.5, 0.46) },
      { closed: true, isHole: true, points: circlePoints(0.35, 0.39, 0.055) },
      { closed: true, isHole: true, points: circlePoints(0.65, 0.39, 0.055) },
      { closed: false, points: arcPoints(0.5, 0.52, 0.24, 0.22, 22, 158, 22) },
    ],
  },
  {
    id: 'emoji-bolt',
    name: 'Raio',
    category: 'Emoji',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.58, y: 0.04 },
          { x: 0.2, y: 0.54 },
          { x: 0.48, y: 0.54 },
          { x: 0.4, y: 0.96 },
          { x: 0.8, y: 0.44 },
          { x: 0.52, y: 0.44 },
          { x: 0.58, y: 0.04 },
        ],
      },
    ],
  },
  {
    id: 'emoji-crown',
    name: 'Coroa',
    category: 'Emoji',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.1, y: 0.82 },
          { x: 0.08, y: 0.28 },
          { x: 0.32, y: 0.52 },
          { x: 0.5, y: 0.18 },
          { x: 0.68, y: 0.52 },
          { x: 0.92, y: 0.28 },
          { x: 0.9, y: 0.82 },
          { x: 0.1, y: 0.82 },
        ],
      },
    ],
  },
  {
    id: 'emoji-speech',
    name: 'Balão de Fala',
    category: 'Emoji',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.14, y: 0.16 },
          { x: 0.86, y: 0.16 },
          { x: 0.92, y: 0.24 },
          { x: 0.92, y: 0.64 },
          { x: 0.86, y: 0.72 },
          { x: 0.42, y: 0.72 },
          { x: 0.22, y: 0.90 },
          { x: 0.26, y: 0.72 },
          { x: 0.14, y: 0.72 },
          { x: 0.08, y: 0.64 },
          { x: 0.08, y: 0.24 },
          { x: 0.14, y: 0.16 },
        ],
      },
    ],
  },
  {
    id: 'emoji-music',
    name: 'Nota Musical',
    category: 'Emoji',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: false,
        points: [
          { x: 0.34, y: 0.74 },
          { x: 0.34, y: 0.20 },
          { x: 0.80, y: 0.12 },
          { x: 0.80, y: 0.64 },
        ],
      },
      { closed: true, points: circlePoints(0.26, 0.76, 0.11, 0.09) },
      { closed: true, points: circlePoints(0.72, 0.68, 0.11, 0.09) },
    ],
  },
  {
    id: 'emoji-thumbs',
    name: 'Seta Direita',
    category: 'Emoji',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.06, y: 0.34 },
          { x: 0.54, y: 0.34 },
          { x: 0.54, y: 0.14 },
          { x: 0.94, y: 0.50 },
          { x: 0.54, y: 0.86 },
          { x: 0.54, y: 0.66 },
          { x: 0.06, y: 0.66 },
          { x: 0.06, y: 0.34 },
        ],
      },
    ],
  },

  // === OUTRO ===
  {
    id: 'other-gear',
    name: 'Engrenagem',
    category: 'Outro',
    defaultSizeMm: 55,
    buildPaths: () => [
      { closed: true, points: gearPoints(10, 0.48, 0.37) },
      { closed: true, isHole: true, points: circlePoints(0.5, 0.5, 0.16) },
    ],
  },
  {
    id: 'other-house',
    name: 'Casa',
    category: 'Outro',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.5, y: 0.08 },
          { x: 0.94, y: 0.48 },
          { x: 0.82, y: 0.48 },
          { x: 0.82, y: 0.92 },
          { x: 0.18, y: 0.92 },
          { x: 0.18, y: 0.48 },
          { x: 0.06, y: 0.48 },
          { x: 0.5, y: 0.08 },
        ],
      },
      {
        closed: true,
        isHole: true,
        points: [
          { x: 0.42, y: 0.62 },
          { x: 0.58, y: 0.62 },
          { x: 0.58, y: 0.92 },
          { x: 0.42, y: 0.92 },
          { x: 0.42, y: 0.62 },
        ],
      },
    ],
  },
  {
    id: 'other-cup',
    name: 'Xícara Café',
    category: 'Outro',
    defaultSizeMm: 50,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.14, y: 0.28 },
          { x: 0.72, y: 0.28 },
          { x: 0.68, y: 0.84 },
          { x: 0.18, y: 0.84 },
          { x: 0.14, y: 0.28 },
        ],
      },
      {
        closed: false,
        points: [
          { x: 0.72, y: 0.36 },
          { x: 0.88, y: 0.40 },
          { x: 0.88, y: 0.64 },
          { x: 0.70, y: 0.68 },
        ],
      },
    ],
  },
  {
    id: 'other-key',
    name: 'Chave',
    category: 'Outro',
    defaultSizeMm: 60,
    buildPaths: () => [
      { closed: true, points: circlePoints(0.26, 0.5, 0.2) },
      { closed: true, isHole: true, points: circlePoints(0.26, 0.5, 0.08) },
      {
        closed: true,
        points: [
          { x: 0.45, y: 0.44 },
          { x: 0.94, y: 0.44 },
          { x: 0.94, y: 0.56 },
          { x: 0.84, y: 0.56 },
          { x: 0.84, y: 0.68 },
          { x: 0.76, y: 0.68 },
          { x: 0.76, y: 0.56 },
          { x: 0.66, y: 0.56 },
          { x: 0.66, y: 0.65 },
          { x: 0.58, y: 0.65 },
          { x: 0.58, y: 0.56 },
          { x: 0.45, y: 0.56 },
          { x: 0.45, y: 0.44 },
        ],
      },
    ],
  },
  {
    id: 'other-puzzle',
    name: 'Peça Puzzle',
    category: 'Outro',
    defaultSizeMm: 55,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.18, y: 0.18 },
          { x: 0.42, y: 0.18 },
          { x: 0.40, y: 0.06 },
          { x: 0.60, y: 0.06 },
          { x: 0.58, y: 0.18 },
          { x: 0.82, y: 0.18 },
          { x: 0.82, y: 0.42 },
          { x: 0.94, y: 0.40 },
          { x: 0.94, y: 0.60 },
          { x: 0.82, y: 0.58 },
          { x: 0.82, y: 0.82 },
          { x: 0.18, y: 0.82 },
          { x: 0.18, y: 0.18 },
        ],
      },
    ],
  },
  {
    id: 'other-frame',
    name: 'Moldura Ornamental',
    category: 'Outro',
    defaultSizeMm: 70,
    buildPaths: () => [
      {
        closed: true,
        points: [
          { x: 0.14, y: 0.08 },
          { x: 0.86, y: 0.08 },
          { x: 0.92, y: 0.18 },
          { x: 0.92, y: 0.82 },
          { x: 0.86, y: 0.92 },
          { x: 0.14, y: 0.92 },
          { x: 0.08, y: 0.82 },
          { x: 0.08, y: 0.18 },
          { x: 0.14, y: 0.08 },
        ],
      },
      {
        closed: true,
        isHole: true,
        points: [
          { x: 0.22, y: 0.22 },
          { x: 0.78, y: 0.22 },
          { x: 0.78, y: 0.78 },
          { x: 0.22, y: 0.78 },
          { x: 0.22, y: 0.22 },
        ],
      },
    ],
  },
];

export function instantiateShapePanel(
  preset: ShapePresetDef,
  x: number,
  y: number,
  sheetIndex: number,
  role: LayerRole = 'cut',
  sizeMm = preset.defaultSizeMm
): CadPanel {
  const id = `shape-${preset.id}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const layerId = role === 'cut' ? 'layer-cut' : role === 'engrave' ? 'layer-engrave' : 'layer-score';
  const rawPaths = preset.buildPaths();

  const paths: VectorPath[] = rawPaths.map((rp, idx) => ({
    id: `${id}-p-${idx}`,
    layerId,
    role,
    closed: rp.closed,
    isHole: rp.isHole,
    source: 'shape',
    points: rp.points.map((pt) => ({
      x: round3(pt.x * sizeMm),
      y: round3(pt.y * sizeMm),
    })),
  }));

  return {
    id,
    label: preset.name,
    widthMm: round3(sizeMm),
    heightMm: round3(sizeMm),
    nestedX: round3(x),
    nestedY: round3(y),
    sheetIndex,
    paths,
  };
}
