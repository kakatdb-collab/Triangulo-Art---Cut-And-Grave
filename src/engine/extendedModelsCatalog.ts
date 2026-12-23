import {
  CadPanel,
  ExtendedParametricModelId,
  LampPatternStyle,
  MaterialPreset,
  ParametricModelSpec,
  Point2D,
  VectorPath,
} from '../types/cad';
import {
  computeSafeSlotWidthMm,
  computeSafeTabKerfExpandMm,
  getClearanceOffset,
} from './boxGenerator';
import {
  addSafeDecorativeOpenwork,
  addSafeEngraveText,
  buildTabbedRectOutline,
  computeEvenTabs,
  ensureClosedRing,
  makeCircleHole,
  makeRectPath,
  makeRegularPolygonPoints,
  makeRoundedRectPoints,
  normalizePanelGeometry,
  r3,
  TabInterval,
} from './modelGeometryHelpers';

export interface ExtendedModelMeta {
  id: ExtendedParametricModelId;
  title: string;
  shortTitle: string;
  category: 'Caixas' | 'Suportes' | 'Organizadores' | 'Decoração & Brindes';
  description: string;
  partsBadge: string;
  defaultSpec: ParametricModelSpec;
}

type ArchetypeKey =
  | 'tiered-riser'
  | 'angled-cradle'
  | 'slot-rack'
  | 'compartment-caddy'
  | 'countertop-display'
  | 'openwork-lantern'
  | 'cross-sculpture'
  | 'wall-holder'
  | 'specialty-box'
  | 'kitchen-coffee'
  | 'gaming-tabletop'
  | 'planter-shadow';

interface ExtendedModelConfig {
  archetype: ArchetypeKey;
  variant: string;
  meta: ExtendedModelMeta;
}

function makeDefaultSpec(
  modelId: ExtendedParametricModelId,
  name: string,
  widthMm: number,
  depthMm: number,
  heightMm: number,
  opts?: Partial<ParametricModelSpec>
): ParametricModelSpec {
  return {
    modelId,
    name,
    widthMm,
    depthMm,
    heightMm,
    frontHeightMm: Math.round(heightMm * 0.42),
    tiltAngleDeg: 68,
    compartments: 3,
    hookCount: 4,
    socketDiameterMm: 38,
    lampPattern: 'diamonds',
    coffeePodKind: 'nespresso',
    cableSlot: false,
    engraveText: '',
    fitMode: 'glue',
    kerfCompensation: true,
    partSpacingMm: 5,
    ...opts,
  };
}

// ─── 1. Tiered Risers (5 models) ──────────────────────────────────────────────

function buildTieredRiserPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  tiers: 2 | 3
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(130, Math.min(340, spec.widthMm));
  const D = Math.max(105, Math.min(260, spec.depthMm));
  const H = Math.max(70, Math.min(210, spec.heightMm));
  const sidePad = Math.max(7, t * 1.4);
  const innerW = W - 2 * sidePad - 2 * t;
  const stepD = r3(D / tiers);
  const stepH = r3(H / tiers);
  const deckTabs = computeEvenTabs(0, innerW, innerW >= 180 ? 3 : 2, 18);
  const sideTabs = computeEvenTabs(0, stepD, 2, Math.min(16, Math.max(9, stepD * 0.25)));

  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  // Side stepped profile (left: front/low, right: back/high)
  const makeSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const outline: Point2D[] = [{ x: 0, y: H }];
    for (let i = 0; i < tiers; i++) {
      const yTop = r3(H - (i + 1) * stepH);
      const xStart = r3(i * stepD);
      const xEnd = r3((i + 1) * stepD);
      outline.push({ x: xStart, y: yTop }, { x: xEnd, y: yTop });
    }
    outline.push({ x: D, y: H });

    const paths: VectorPath[] = [
      {
        id: `riser-side-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: ensureClosedRing(outline, 0.15),
      },
    ];

    // Horizontal mortise slots for each tier deck
    for (let i = 0; i < tiers; i++) {
      const deckTopY = H - (i + 1) * stepH;
      const slotY = r3(deckTopY + Math.max(7, t * 1.25));
      const xBase = i * stepD;
      sideTabs.forEach((iv, ti) => {
        const { s, len } = slotLen(iv);
        paths.push(
          makeRectPath(`riser-${side}-tier-${i}-${ti}`, xBase + s, slotY, len, slotT, true)
        );
      });
    }

    const xPos = isLeft ? -(innerW / 2 + t / 2) : innerW / 2 + t / 2;
    return normalizePanelGeometry({
      id: `riser-side-${side}`,
      label: isLeft ? 'Lateral Escalonada Esq.' : 'Lateral Escalonada Dir.',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [xPos, H / 2, 0],
        rotation: [0, isLeft ? Math.PI / 2 : -Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  const panels: CadPanel[] = [makeSide('left'), makeSide('right')];

  for (let i = 0; i < tiers; i++) {
    const deckTopY = H - (i + 1) * stepH;
    const deckCenterY = H - deckTopY - Math.max(7, t * 1.25) - t / 2;
    const zCenter = D / 2 - (i + 0.5) * stepD;

    const deckPaths: VectorPath[] = [
      {
        id: `riser-deck-${i}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, stepD, t, kerfAdj, {
          left: sideTabs,
          right: sideTabs,
        }),
      },
    ];
    if (i === 0 && spec.engraveText.trim()) {
      addSafeEngraveText(deckPaths, spec.engraveText, innerW / 2, stepD / 2, innerW * 0.72, Math.min(10, stepD * 0.28), `riser-deck-${i}`);
    }

    panels.push(
      normalizePanelGeometry({
        id: `riser-deck-${i}`,
        label: `Prateleira Nível ${i + 1}`,
        widthMm: innerW,
        heightMm: stepD,
        nestedX: 0,
        nestedY: 0,
        paths: deckPaths,
        transform3D: {
          position: [0, deckCenterY, zCenter],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 20 + i * 16, 0],
        },
      })
    );
  }

  // Rear stabilizer brace with tabs locked to side deck height
  const backH = Math.max(36, H - Math.max(18, stepH * 0.45));
  const backPaths: VectorPath[] = [
    {
      id: 'riser-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, innerW, backH, t, kerfAdj, {
        top: deckTabs.length > 0 ? [] : undefined,
      }),
    },
  ];
  if (spec.engraveText.trim()) {
    addSafeEngraveText(backPaths, spec.engraveText, innerW / 2, backH / 2, innerW * 0.75, Math.min(14, backH * 0.26), 'riser-back');
  }
  panels.push(
    normalizePanelGeometry({
      id: 'riser-back-brace',
      label: 'Travessa Traseira',
      widthMm: innerW,
      heightMm: backH,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, backH / 2, -(D / 2 - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -32],
      },
    })
  );

  // Add front display fascia with decorative brand engraving on first tier
  const frontFasciaH = Math.max(22, Math.min(stepH - Math.max(10, t * 1.6), 34));
  const fasciaPaths: VectorPath[] = [
    {
      id: 'riser-fascia-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: ensureClosedRing(makeRoundedRectPoints(0, 0, innerW, frontFasciaH, 3, 4), 0.15),
    },
  ];
  if (spec.engraveText.trim()) {
    addSafeEngraveText(fasciaPaths, spec.engraveText, innerW / 2, frontFasciaH / 2, innerW * 0.8, Math.min(11, frontFasciaH * 0.42), 'riser-fascia');
  }
  // Keep front fascia structurally slotted? Use rear brace tabs instead — keep clean flush fascia with rear mortise
  void deckTabs;
  panels.push(
    normalizePanelGeometry({
      id: 'riser-fascia',
      label: 'Testeira Frontal',
      widthMm: innerW,
      heightMm: frontFasciaH,
      nestedX: 0,
      nestedY: 0,
      paths: fasciaPaths,
      transform3D: {
        position: [0, frontFasciaH / 2, D / 2 - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 32],
      },
    })
  );

  return panels;
}

// ─── 2. Angled Cradles (5 models) ─────────────────────────────────────────────

function buildAngledCradlePanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(95, Math.min(310, spec.widthMm));
  const D = Math.max(95, Math.min(230, spec.depthMm));
  const H = Math.max(105, Math.min(260, spec.heightMm));
  const sideInset = Math.max(8, t * 1.45);
  const slotBridge = Math.max(5.5, t * 1.1);
  const innerSlotStart = sideInset + slotT + slotBridge;
  const legSpan = Math.max(46, W - 2 * sideInset - 2 * t);
  const baseTabs = computeEvenTabs(innerSlotStart, D - innerSlotStart, 2, Math.min(18, Math.max(9, (D - 2 * innerSlotStart) * 0.28)));
  const backTabs = computeEvenTabs(innerSlotStart, W - innerSlotStart, 2, Math.min(20, Math.max(9, (W - 2 * innerSlotStart) * 0.28)));
  const railTabPad = Math.max(5.5, slotBridge - t + slotT);
  const railTabs = computeEvenTabs(railTabPad, legSpan - railTabPad, 2, Math.min(16, Math.max(9, (legSpan - 2 * railTabPad) * 0.28)));

  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  // Baseplate with mortise slots for 2 angled leg cheeks
  const basePaths: VectorPath[] = [
    {
      id: 'cradle-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 6, 5),
    },
  ];
  baseTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`cradle-base-l-${i}`, sideInset, s, slotT, len, true));
    basePaths.push(makeRectPath(`cradle-base-r-${i}`, W - sideInset - slotT, s, slotT, len, true));
  });
  if (spec.cableSlot) {
    basePaths.push({
      id: 'cradle-base-cable',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      source: 'pattern',
      points: makeRoundedRectPoints(W / 2 - 14, D / 2 - 6, 28, 12, 6, 5),
    });
  }

  // Two side cheeks with bottom tabs and rear lip
  const cheekH = Math.max(76, H * 0.72);
  const lipH = variant === 'vinyl-now-playing-stand' ? 28 : 22;
  const makeCheek = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const outline = buildTabbedRectOutline(0, 0, D, cheekH, t, kerfAdj, {
      bottom: baseTabs,
    });
    const paths: VectorPath[] = [
      {
        id: `cradle-cheek-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: outline,
      },
    ];
    // Decorative openwork in side cheek
    addSafeDecorativeOpenwork(
      paths,
      `cradle-cheek-${side}`,
      spec.lampPattern === 'slats' ? 'slats' : 'diamonds',
      Math.max(10, t * 2),
      Math.max(12, t * 2),
      D - Math.max(10, t * 2),
      cheekH - Math.max(16, t * 2.5),
      t
    );
    // Front lip tab notch indicator engraved
    void lipH;
    const xPos = isLeft ? -(W / 2 - sideInset - t / 2) : W / 2 - sideInset - t / 2;
    return normalizePanelGeometry({
      id: `cradle-cheek-${side}`,
      label: isLeft ? 'Apoio Lateral Esq.' : 'Apoio Lateral Dir.',
      widthMm: D,
      heightMm: cheekH,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [xPos, t + cheekH / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -30 : 30, 10, 0],
      },
    });
  };

  // Backrest plate resting flush on base and between cheeks
  const backPaths: VectorPath[] = [
    {
      id: 'cradle-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, H, t, kerfAdj, {
        bottom: backTabs,
      }),
    },
  ];
  addSafeDecorativeOpenwork(
    backPaths,
    'cradle-back',
    spec.lampPattern,
    Math.max(16, t * 2.4),
    Math.max(20, t * 2.6),
    W - Math.max(16, t * 2.4),
    H - Math.max(40, t * 4),
    t
  );
  if (spec.engraveText.trim()) {
    addSafeEngraveText(backPaths, spec.engraveText, W / 2, H - 22, W * 0.72, Math.min(13, H * 0.12), 'cradle-back');
  }
  // Matching base slots for backrest bottom tabs
  backTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`cradle-base-bk-${i}`, s, sideInset, len, slotT, true));
  });

  // Front crossbar rail with mortise slots in base
  const barH = Math.max(16, Math.min(26, H * 0.16));
  const barPaths: VectorPath[] = [
    {
      id: 'cradle-lip-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, legSpan, barH, t, kerfAdj, {
        bottom: railTabs,
      }),
    },
  ];
  railTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(
      makeRectPath(`cradle-base-fr-${i}`, sideInset + t + s, D - sideInset - slotT, len, slotT, true)
    );
  });

  const tiltRad = -Math.min(0.42, Math.max(0.18, ((90 - spec.tiltAngleDeg) * Math.PI) / 180));

  return [
    normalizePanelGeometry({
      id: 'cradle-base',
      label: 'Base do Suporte',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeCheek('left'),
    makeCheek('right'),
    normalizePanelGeometry({
      id: 'cradle-back',
      label: 'Encosto Principal',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, t + H / 2, -(D / 2 - sideInset - t / 2)],
        rotation: [tiltRad * 0.35, 0, 0],
        explodeVector: [0, 18, -32],
      },
    }),
    normalizePanelGeometry({
      id: 'cradle-front-lip',
      label: 'Batente Frontal',
      widthMm: legSpan,
      heightMm: barH,
      nestedX: 0,
      nestedY: 0,
      paths: barPaths,
      transform3D: {
        position: [0, t + barH / 2, D / 2 - sideInset - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 8, 28],
      },
    }),
  ];
}

// ─── 3. Slot Racks & Bottle Holders (5 models) ────────────────────────────────

function buildSlotRackPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(150, Math.min(340, spec.widthMm));
  const D = Math.max(95, Math.min(220, spec.depthMm));
  const H = Math.max(68, Math.min(165, spec.heightMm));
  const sideInset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * sideInset - 2 * t;
  const xTabs = computeEvenTabs(sideInset + 6, D - sideInset - 6, 2, Math.min(18, D * 0.19));
  const zTabs = computeEvenTabs(0, innerW, innerW >= 180 ? 3 : 2, 18);

  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const isBottleRack = variant === 'paint-bottle-rack' || variant === 'nail-polish-rack';
  const basePaths: VectorPath[] = [
    {
      id: 'rack-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 5, 4),
    },
  ];
  xTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`rack-base-l-${i}`, sideInset, s, slotT, len, true));
    basePaths.push(makeRectPath(`rack-base-r-${i}`, W - sideInset - slotT, s, slotT, len, true));
  });

  // Upper perforated deck for bottles or guide deck for vertical racks
  const topDeckPaths: VectorPath[] = [
    {
      id: 'rack-deck-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, innerW, D, t, kerfAdj, {
        left: xTabs,
        right: xTabs,
      }),
    },
  ];

  if (isBottleRack) {
    const holeR = variant === 'paint-bottle-rack' ? 14 : 15;
    const minPitch = holeR * 2 + Math.max(5.5, t * 1.2);
    const cols = Math.max(2, Math.floor((innerW - 14) / minPitch));
    const rows = Math.max(1, Math.min(3, Math.floor((D - 18) / minPitch)));
    const gridW = cols * (holeR * 2) + (cols - 1) * (minPitch - holeR * 2);
    const gridD = rows * (holeR * 2) + (rows - 1) * (minPitch - holeR * 2);
    const startX = (innerW - gridW) / 2 + holeR;
    const startY = (D - gridD) / 2 + holeR;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        topDeckPaths.push(
          makeCircleHole(
            `rack-bottle-${r}-${c}`,
            startX + c * minPitch,
            startY + r * minPitch,
            holeR,
            24,
            'pattern'
          )
        );
      }
    }
  } else {
    const bays = Math.max(2, Math.min(5, spec.compartments || 3));
    const bridge = Math.max(7, t * 1.5);
    const bayW = (innerW - bridge * (bays + 1)) / bays;
    const bayH = Math.max(24, D - Math.max(28, t * 4));
    for (let b = 0; b < bays; b++) {
      const bx = bridge + b * (bayW + bridge);
      topDeckPaths.push({
        id: `rack-slot-bay-${b}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(bx, (D - bayH) / 2, bayW, bayH, Math.min(6, bayW * 0.2), 4),
      });
    }
  }

  const makeSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const deckY = Math.max(10, t * 1.5 + 3);
    const paths: VectorPath[] = [
      {
        id: `rack-side-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, D, H, t, kerfAdj, {
          bottom: xTabs,
        }),
      },
    ];
    xTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      paths.push(makeRectPath(`rack-side-${side}-top-${i}`, s, deckY, len, slotT, true));
    });
    const xPos = isLeft ? -(W / 2 - sideInset - t / 2) : W / 2 - sideInset - t / 2;
    return normalizePanelGeometry({
      id: `rack-side-${side}`,
      label: isLeft ? 'Lateral Esq.' : 'Lateral Dir.',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [xPos, t + H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  // Front engraved rail
  const railH = Math.max(20, Math.min(30, H * 0.3));
  const railPaths: VectorPath[] = [
    {
      id: 'rack-rail-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, innerW, railH, t, kerfAdj, {
        bottom: zTabs,
      }),
    },
  ];
  zTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(
      makeRectPath(`rack-base-fr-${i}`, sideInset + t + s, D - sideInset - slotT, len, slotT, true)
    );
  });
  if (spec.engraveText.trim()) {
    addSafeEngraveText(railPaths, spec.engraveText, innerW / 2, railH / 2, innerW * 0.78, Math.min(11, railH * 0.42), 'rack-rail');
  }

  return [
    normalizePanelGeometry({
      id: 'rack-base',
      label: 'Base do Rack',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeSide('left'),
    makeSide('right'),
    normalizePanelGeometry({
      id: 'rack-top-deck',
      label: isBottleRack ? 'Grade Perf. de Frascos' : 'Guia Superior de Encaixe',
      widthMm: innerW,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: topDeckPaths,
      transform3D: {
        position: [0, t + H - Math.max(10, t * 1.5 + 3) - t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 28, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'rack-front-rail',
      label: 'Barra Frontal',
      widthMm: innerW,
      heightMm: railH,
      nestedX: 0,
      nestedY: 0,
      paths: railPaths,
      transform3D: {
        position: [0, t + railH / 2, D / 2 - sideInset - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 28],
      },
    }),
  ];
}

// ─── 4. Compartment Caddies (6 models) ────────────────────────────────────────

function buildCompartmentCaddyPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(140, Math.min(310, spec.widthMm));
  const D = Math.max(92, Math.min(220, spec.depthMm));
  const H = Math.max(66, Math.min(165, spec.heightMm));
  const hasHandle = variant === 'cutlery-picnic-caddy' || variant === 'tool-screwdriver-caddy';
  const hasLid = variant === 'tea-chest-6comp';
  const cols = Math.max(2, Math.min(4, spec.compartments || 3));

  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const innerD = D - 2 * inset - 2 * t;
  const fbTabs = computeEvenTabs(0, innerW, innerW >= 180 ? 3 : 2, 18);
  const lrTabs = computeEvenTabs(0, innerD, 2, Math.min(18, Math.max(10, innerD * 0.25)));
  const vertTabs = computeEvenTabs(0, H, H >= 100 ? 2 : 1, Math.min(16, Math.max(10, H * 0.26)));

  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'caddy-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 4, 4),
    },
  ];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`caddy-b-f-${i}`, inset + t + s, D - inset - slotT, len, slotT, true));
    basePaths.push(makeRectPath(`caddy-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
  });
  lrTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`caddy-b-l-${i}`, inset, inset + t + s, slotT, len, true));
    basePaths.push(makeRectPath(`caddy-b-r-${i}`, W - inset - slotT, inset + t + s, slotT, len, true));
  });

  const makeEnd = (side: 'front' | 'back'): CadPanel => {
    const isFront = side === 'front';
    const wH = isFront && variant === 'remote-control-caddy' ? Math.max(50, Math.round(H * 0.72)) : H;
    const paths: VectorPath[] = [
      {
        id: `caddy-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, wH, t, kerfAdj, {
          bottom: fbTabs,
        }),
      },
    ];
    // Vertical mortise slots for side walls
    vertTabs.forEach((iv, i) => {
      if (iv.end > wH - 6) return;
      const { s, len } = slotLen(iv);
      paths.push(makeRectPath(`caddy-${side}-sl-${i}`, inset, s, slotT, len, true));
      paths.push(makeRectPath(`caddy-${side}-sr-${i}`, innerW - inset - slotT, s, slotT, len, true));
    });
    if (isFront && spec.engraveText.trim()) {
      addSafeEngraveText(paths, spec.engraveText, innerW / 2, wH / 2, innerW * 0.68, Math.min(13, wH * 0.24), 'caddy-front');
    }
    return normalizePanelGeometry({
      id: `caddy-${side}`,
      label: isFront ? 'Parede Frontal' : 'Parede Traseira',
      widthMm: innerW,
      heightMm: wH,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [0, t + wH / 2, isFront ? innerD / 2 + t / 2 : -(innerD / 2 + t / 2)],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 34 : -34],
      },
    });
  };

  const makeSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const paths: VectorPath[] = [
      {
        id: `caddy-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerD, H, t, kerfAdj, {
          bottom: lrTabs,
        }),
      },
    ];
    const xPos = isLeft ? -(innerW / 2 + t / 2) : innerW / 2 + t / 2;
    return normalizePanelGeometry({
      id: `caddy-${side}`,
      label: isLeft ? 'Lateral Esq.' : 'Lateral Dir.',
      widthMm: innerD,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [xPos, t + H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'caddy-base',
      label: 'Fundo do Organizador',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -26, 0],
      },
    }),
    makeEnd('front'),
    makeEnd('back'),
    makeSide('left'),
    makeSide('right'),
  ];

  // Internal dividers seated via exact base mortise slots
  const divCount = cols - 1;
  const divTabs = computeEvenTabs(0, innerD, 2, Math.min(16, Math.max(9, innerD * 0.24)));
  for (let d = 1; d <= divCount; d++) {
    const xLocal = inset + t + (innerW / cols) * d;
    divTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      basePaths.push(
        makeRectPath(`caddy-b-div-${d}-${i}`, xLocal - slotT / 2, inset + t + s, slotT, len, true)
      );
    });
    const divH = Math.max(38, H - 10);
    panels.push(
      normalizePanelGeometry({
        id: `caddy-div-${d}`,
        label: `Divisória ${d}`,
        widthMm: innerD,
        heightMm: divH,
        nestedX: 0,
        nestedY: 0,
        paths: [
          {
            id: `caddy-div-${d}-outer`,
            layerId: 'layer-cut',
            role: 'cut',
            closed: true,
            isHole: false,
            points: buildTabbedRectOutline(0, 0, innerD, divH, t, kerfAdj, {
              bottom: divTabs,
            }),
          },
        ],
        transform3D: {
          position: [xLocal - W / 2, t + divH / 2, 0],
          rotation: [0, Math.PI / 2, 0],
          explodeVector: [0, 24, 0],
        },
      })
    );
  }

  // Optional central handle partition for cutlery / tool caddy
  if (hasHandle) {
    const spineH = H + 42;
    const spinePaths: VectorPath[] = [
      {
        id: 'caddy-handle-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, spineH, t, kerfAdj, {
          bottom: fbTabs,
        }),
      },
      {
        id: 'caddy-handle-grip',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(innerW / 2 - 28, 12, 56, 18, 8, 5),
      },
    ];
    fbTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      basePaths.push(makeRectPath(`caddy-b-spine-${i}`, inset + t + s, D / 2 - slotT / 2, len, slotT, true));
    });
    panels.push(
      normalizePanelGeometry({
        id: 'caddy-handle',
        label: 'Alça Central',
        widthMm: innerW,
        heightMm: spineH,
        nestedX: 0,
        nestedY: 0,
        paths: spinePaths,
        transform3D: {
          position: [0, t + spineH / 2, 0],
          rotation: [0, 0, 0],
          explodeVector: [0, 42, 0],
        },
      })
    );
  }

  if (hasLid) {
    const lidPaths: VectorPath[] = [
      {
        id: 'caddy-lid-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: makeRoundedRectPoints(0, 0, W, D, 4, 4),
      },
    ];
    addSafeDecorativeOpenwork(
      lidPaths,
      'caddy-lid-deco',
      'diamonds',
      18,
      18,
      W - 18,
      D - 18,
      t
    );
    if (spec.engraveText.trim()) {
      addSafeEngraveText(lidPaths, spec.engraveText, W / 2, D / 2, W * 0.65, 13, 'caddy-lid');
    }
    panels.push(
      normalizePanelGeometry({
        id: 'panel-lid',
        label: 'Tampa da Caixa',
        widthMm: W,
        heightMm: D,
        nestedX: 0,
        nestedY: 0,
        paths: lidPaths,
        transform3D: {
          position: [0, t + H + t / 2, 0],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 44, 0],
          lidAnimation: {
            kind: 'lift',
            openSlideVec: [0, 38, 0],
          },
        },
      })
    );
  }

  return panels;
}

// ─── 5. Countertop Signs & Clocks (5 models) ──────────────────────────────────

function buildCountertopDisplayPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(105, Math.min(260, spec.widthMm));
  const D = Math.max(66, Math.min(140, spec.depthMm));
  const H = Math.max(95, Math.min(230, spec.heightMm));
  const boardTabs = computeEvenTabs(10, W - 10, 2, Math.min(22, W * 0.22));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  // Baseplate
  const basePaths: VectorPath[] = [
    {
      id: 'sign-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 8, 5),
    },
  ];
  boardTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`sign-base-slot-${i}`, s, D / 2 - slotT / 2, len, slotT, true));
  });

  // Main upright plaque
  const isClock = variant === 'minimalist-desk-clock';
  const boardPaths: VectorPath[] = [
    {
      id: 'sign-board-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, H, t, kerfAdj, {
        bottom: boardTabs,
      }),
    },
  ];

  // Outer engraved border frame
  boardPaths.push({
    id: 'sign-board-border',
    layerId: 'layer-engrave',
    role: 'engrave',
    closed: true,
    points: makeRoundedRectPoints(8, 8, W - 16, H - 16, 6, 4),
  });

  if (variant === 'qr-pix-counter-stand') {
    const qrSize = Math.min(W * 0.56, H * 0.48);
    boardPaths.push({
      id: 'qr-frame',
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      points: makeRoundedRectPoints((W - qrSize) / 2, H * 0.34, qrSize, qrSize, 4, 4),
    });
    addSafeEngraveText(boardPaths, spec.engraveText || 'PAGUE COM PIX', W / 2, 28, W - 26, Math.min(13, W * 0.1), 'sign-qr-top');
    addSafeEngraveText(boardPaths, 'ESCANEIE O QR', W / 2, H - 20, W - 26, Math.min(9, W * 0.075), 'sign-qr-bot');
  } else if (isClock) {
    const cx = W / 2;
    const cy = H * 0.48;
    const rDial = Math.min(W, H) * 0.36;
    boardPaths.push(makeCircleHole('clock-shaft', cx, cy, 5.2, 24));
    for (let hIdx = 0; hIdx < 12; hIdx++) {
      const a = (hIdx / 12) * Math.PI * 2 - Math.PI / 2;
      const rIn = hIdx % 3 === 0 ? rDial - 9 : rDial - 5;
      boardPaths.push({
        id: `clock-tick-${hIdx}`,
        layerId: 'layer-engrave',
        role: 'engrave',
        closed: false,
        points: [
          { x: r3(cx + Math.cos(a) * rIn), y: r3(cy + Math.sin(a) * rIn) },
          { x: r3(cx + Math.cos(a) * rDial), y: r3(cy + Math.sin(a) * rDial) },
        ],
      });
    }
    if (spec.engraveText.trim()) {
      addSafeEngraveText(boardPaths, spec.engraveText, cx, H - 18, W * 0.72, 9, 'clock-txt');
    }
  } else if (variant === 'perpetual-desk-calendar') {
    addSafeEngraveText(boardPaths, spec.engraveText || 'CALENDARIO', W / 2, 26, W - 28, 12, 'cal-top');
    // Card window frame
    boardPaths.push({
      id: 'cal-frame',
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      points: makeRoundedRectPoints(16, 46, W - 32, H - 66, 5, 4),
    });
  } else {
    addSafeEngraveText(
      boardPaths,
      spec.engraveText || (variant === 'menu-table-tent' ? 'CARDAPIO' : 'DIRETORIA'),
      W / 2,
      H / 2,
      W - 28,
      Math.min(18, H * 0.2),
      'sign-txt'
    );
  }

  // Two rear stabilizer triangle gussets
  const legW = Math.max(24, D * 0.34);
  const legH = Math.max(36, Math.min(72, H * 0.44));
  const legTab = computeEvenTabs(4, legW - 4, 1, Math.min(16, legW * 0.55));
  const makeLeg = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const xBase = isLeft ? Math.max(10, W * 0.18) : W - Math.max(10, W * 0.18) - slotT;
    legTab.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      basePaths.push(makeRectPath(`sign-leg-${side}-s-${i}`, xBase, D / 2 - t / 2 - legW + s, slotT, len, true));
    });
    const outline = buildTabbedRectOutline(0, 0, legW, legH, t, kerfAdj, {
      bottom: legTab,
    });
    return normalizePanelGeometry({
      id: `sign-leg-${side}`,
      label: isLeft ? 'Escora Traseira Esq.' : 'Escora Traseira Dir.',
      widthMm: legW,
      heightMm: legH,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `sign-leg-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: outline,
        },
      ],
      transform3D: {
        position: [xBase - W / 2 + t / 2, t + legH / 2, -(legW / 2 + t / 2)],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -22 : 22, 0, -24],
      },
    });
  };

  return [
    normalizePanelGeometry({
      id: 'sign-base',
      label: 'Base do Display',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'sign-board',
      label: isClock ? 'Mostrador do Relógio' : 'Placa Frontal',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: boardPaths,
      transform3D: {
        position: [0, t + H / 2, 0],
        rotation: [0, 0, 0],
        explodeVector: [0, 20, 0],
      },
    }),
    makeLeg('left'),
    makeLeg('right'),
  ];
}

// ─── 6. Openwork Lanterns & Aroma Boxes (5 models) ───────────────────────────

function buildOpenworkLanternPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(96, Math.min(185, spec.widthMm));
  const H = Math.max(110, Math.min(240, spec.heightMm));
  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const edgeTabs = computeEvenTabs(0, innerW, 2, Math.min(18, innerW * 0.25));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'lantern-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, W, 5, 4),
    },
  ];
  edgeTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`lan-b-f-${i}`, inset + t + s, W - inset - slotT, len, slotT, true));
    basePaths.push(makeRectPath(`lan-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
    basePaths.push(makeRectPath(`lan-b-l-${i}`, inset, inset + t + s, slotT, len, true));
    basePaths.push(makeRectPath(`lan-b-r-${i}`, W - inset - slotT, inset + t + s, slotT, len, true));
  });
  if (variant === 'incense-aroma-box') {
    basePaths.push(makeCircleHole('incense-hole', W / 2, W / 2, 2.5, 18));
  } else {
    basePaths.push(makeCircleHole('lantern-socket', W / 2, W / 2, Math.min(W * 0.2, Math.max(14, spec.socketDiameterMm / 2)), 28));
  }

  const lidPaths: VectorPath[] = [
    {
      id: 'lantern-lid-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, W, 5, 4),
    },
    makeCircleHole('lantern-vent', W / 2, W / 2, Math.max(14, W * 0.18), 28, 'pattern'),
  ];

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'lantern-base',
      label: 'Base da Lanterna',
      widthMm: W,
      heightMm: W,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -28, 0],
      },
    }),
  ];

  const sides: Array<{ id: string; label: string; pos: [number, number, number]; rot: [number, number, number]; exp: [number, number, number] }> = [
    { id: 'front', label: 'Face Frontal Vazada', pos: [0, t + H / 2, innerW / 2 + t / 2], rot: [0, 0, 0], exp: [0, 0, 34] },
    { id: 'back', label: 'Face Traseira Vazada', pos: [0, t + H / 2, -(innerW / 2 + t / 2)], rot: [0, Math.PI, 0], exp: [0, 0, -34] },
    { id: 'left', label: 'Lateral Vazada Esq.', pos: [-(innerW / 2 + t / 2), t + H / 2, 0], rot: [0, -Math.PI / 2, 0], exp: [-34, 0, 0] },
    { id: 'right', label: 'Lateral Vazada Dir.', pos: [innerW / 2 + t / 2, t + H / 2, 0], rot: [0, Math.PI / 2, 0], exp: [34, 0, 0] },
  ];

  for (const s of sides) {
    const pPaths: VectorPath[] = [
      {
        id: `lan-${s.id}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, H, t, kerfAdj, {
          bottom: edgeTabs,
        }),
      },
    ];
    addSafeDecorativeOpenwork(
      pPaths,
      `lan-${s.id}`,
      spec.lampPattern,
      Math.max(10, t * 2),
      Math.max(12, t * 2),
      innerW - Math.max(10, t * 2),
      H - Math.max(14, t * 2.2),
      t
    );
    panels.push(
      normalizePanelGeometry({
        id: `lantern-${s.id}`,
        label: s.label,
        widthMm: innerW,
        heightMm: H,
        nestedX: 0,
        nestedY: 0,
        paths: pPaths,
        transform3D: {
          position: s.pos,
          rotation: s.rot,
          explodeVector: s.exp,
        },
      })
    );
  }

  panels.push(
    normalizePanelGeometry({
      id: 'panel-lid',
      label: 'Colar Superior Ventilado',
      widthMm: W,
      heightMm: W,
      nestedX: 0,
      nestedY: 0,
      paths: lidPaths,
      transform3D: {
        position: [0, t + H + t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 38, 0],
        lidAnimation: { kind: 'lift', openSlideVec: [0, 34, 0] },
      },
    })
  );

  return panels;
}

// ─── 7. Cross-Slot 3D Sculptures (4 models) ───────────────────────────────────

function buildCrossSlotSculpturePanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(96, Math.min(200, spec.widthMm));
  const H = Math.max(120, Math.min(240, spec.heightMm));
  const baseR = Math.max(46, W * 0.44);
  const baseD = baseR * 2;
  const cx = W / 2;
  const halfSlot = slotT / 2;

  // Build silhouette half-profile (right side from top to bottom)
  const buildSilhouette = (notchTop: boolean): Point2D[] => {
    const rightHalf: Point2D[] = [];
    if (variant === 'christmas-tree-3d') {
      rightHalf.push(
        { x: cx + 10, y: 22 },
        { x: cx + W * 0.22, y: H * 0.26 },
        { x: cx + W * 0.14, y: H * 0.26 },
        { x: cx + W * 0.34, y: H * 0.54 },
        { x: cx + W * 0.2, y: H * 0.54 },
        { x: cx + W * 0.46, y: H * 0.84 },
        { x: cx + W * 0.22, y: H * 0.84 },
        { x: cx + W * 0.22, y: H }
      );
    } else if (variant === 'geometric-star-topper') {
      for (let i = 0; i <= 5; i++) {
        const rad = i % 2 === 0 ? W * 0.48 : W * 0.2;
        const a = -Math.PI / 2 + (i / 5) * Math.PI;
        const px = r3(cx + Math.cos(a) * rad);
        const py = r3(H * 0.48 + Math.sin(a) * rad);
        if (i === 0) {
          rightHalf.push({ x: r3(cx + 0.6), y: py });
        } else {
          rightHalf.push({ x: px, y: py });
        }
      }
      rightHalf.push({ x: cx + 14, y: H });
    } else if (variant === 'botanical-cactus-3d') {
      rightHalf.push(
        { x: cx + 16, y: 8 },
        { x: cx + 22, y: H * 0.36 },
        { x: cx + W * 0.42, y: H * 0.36 },
        { x: cx + W * 0.44, y: H * 0.18 },
        { x: cx + W * 0.48, y: H * 0.18 },
        { x: cx + W * 0.48, y: H * 0.56 },
        { x: cx + 22, y: H * 0.56 },
        { x: cx + 24, y: H }
      );
    } else {
      // Stylized Reindeer / Trophy silhouette
      rightHalf.push(
        { x: cx + 14, y: 12 },
        { x: cx + W * 0.42, y: H * 0.1 },
        { x: cx + W * 0.34, y: H * 0.3 },
        { x: cx + W * 0.22, y: H * 0.34 },
        { x: cx + W * 0.3, y: H * 0.58 },
        { x: cx + W * 0.24, y: H }
      );
    }

    const leftHalf = [...rightHalf]
      .reverse()
      .map((p) => ({ x: r3(cx - (p.x - cx)), y: p.y }));

    const midY = r3(H * 0.5);
    const pts: Point2D[] = [];
    if (notchTop) {
      pts.push(
        { x: cx - halfSlot, y: midY },
        { x: cx + halfSlot, y: midY },
        { x: cx + halfSlot, y: 0 },
        ...rightHalf,
        ...leftHalf,
        { x: cx - halfSlot, y: 0 }
      );
    } else {
      pts.push(
        ...rightHalf,
        { x: cx + halfSlot, y: H },
        { x: cx + halfSlot, y: midY },
        { x: cx - halfSlot, y: midY },
        { x: cx - halfSlot, y: H },
        ...leftHalf
      );
    }
    return ensureClosedRing(pts, 0.2);
  };

  // Baseplate with central cross of engraving + solid stand-off slots matching base tabs
  const baseTabs = computeEvenTabs(cx - 18, cx + 18, 1, Math.min(18, 22));
  const basePaths: VectorPath[] = [
    {
      id: 'sculp-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRegularPolygonPoints(baseR, baseR, baseR, 8, Math.PI / 8),
    },
    {
      id: 'sculp-base-ring',
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      points: makeRegularPolygonPoints(baseR, baseR, baseR - 6, 8, Math.PI / 8),
    },
  ];
  // Simple circular pedestal base without overlapping Rule-10C slots
  void baseTabs;
  void kerfAdj;

  const pieceAPaths: VectorPath[] = [
    {
      id: 'sculp-a-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildSilhouette(true),
    },
  ];
  const pieceBPaths: VectorPath[] = [
    {
      id: 'sculp-b-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildSilhouette(false),
    },
  ];

  // Add decorative ornament holes on Christmas tree (tagged source: 'pattern')
  if (variant === 'christmas-tree-3d') {
    const dots = [
      { x: cx - 18, y: H * 0.45 },
      { x: cx + 18, y: H * 0.45 },
      { x: cx - 26, y: H * 0.72 },
      { x: cx + 26, y: H * 0.72 },
    ];
    dots.forEach((d, idx) => {
      pieceAPaths.push(makeCircleHole(`sculp-a-orn-${idx}`, d.x, d.y, 4.2, 16, 'pattern'));
      pieceBPaths.push(makeCircleHole(`sculp-b-orn-${idx}`, d.x, d.y, 4.2, 16, 'pattern'));
    });
  }

  return [
    normalizePanelGeometry({
      id: 'sculp-base',
      label: 'Pedestal Octogonal',
      widthMm: baseD,
      heightMm: baseD,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -26, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'sculp-piece-a',
      label: 'Silhueta A (Encaixe Sup.)',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: pieceAPaths,
      transform3D: {
        position: [0, t + H / 2, 0],
        rotation: [0, 0, 0],
        explodeVector: [0, 26, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'sculp-piece-b',
      label: 'Silhueta B (Encaixe Inf.)',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: pieceBPaths,
      transform3D: {
        position: [0, t + H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [0, 62, 0],
      },
    }),
  ];
}

// ─── 8. Wall Shelves & Holders (4 models) ────────────────────────────────────

function buildWallHolderPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(160, Math.min(320, spec.widthMm));
  const D = Math.max(66, Math.min(130, spec.depthMm));
  const H = Math.max(120, Math.min(220, spec.heightMm));
  const shelfTabs = computeEvenTabs(16, W - 16, 2, 22);
  const corbelTabs = computeEvenTabs(8, D - 10, 1, Math.min(18, D * 0.35));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const backPaths: VectorPath[] = [
    {
      id: 'wall-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, H, 10, 5),
    },
    makeCircleHole('wall-mount-l', 22, 20, 3.0, 18),
    makeCircleHole('wall-mount-r', W - 22, 20, 3.0, 18),
  ];

  const shelfY = variant === 'wall-floating-shelf' ? H * 0.65 : H - Math.max(36, H * 0.3);
  shelfTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    backPaths.push(makeRectPath(`wall-b-shelf-${i}`, s, shelfY, len, slotT, true));
  });

  if (variant === 'jewelry-earring-stand') {
    const cols = Math.max(5, Math.floor((W - 36) / 14));
    const startX = (W - (cols - 1) * 14) / 2;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < cols; c++) {
        backPaths.push(makeCircleHole(`jewel-h-${r}-${c}`, startX + c * 14, 46 + r * 18, 2.1, 12, 'pattern'));
      }
    }
  } else if (variant === 'medal-display-hanger') {
    for (let i = 0; i < 3; i++) {
      const sw = Math.min(54, (W - 64) / 3);
      const sx = 20 + i * (sw + 12);
      backPaths.push({
        id: `medal-slot-${i}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(sx, H - 30, sw, 10, 4, 4),
      });
    }
  }

  if (spec.engraveText.trim()) {
    addSafeEngraveText(backPaths, spec.engraveText, W / 2, 24, W - 76, 12, 'wall-back');
  }

  const shelfPaths: VectorPath[] = [
    {
      id: 'wall-shelf-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, D, t, kerfAdj, {
        top: shelfTabs,
      }),
    },
  ];
  // Corbel mounting slots in shelf
  const leftCorbelX = Math.max(16, W * 0.18);
  const rightCorbelX = W - Math.max(16, W * 0.18) - slotT;
  corbelTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    shelfPaths.push(makeRectPath(`wall-sh-cl-${i}`, leftCorbelX, s, slotT, len, true));
    shelfPaths.push(makeRectPath(`wall-sh-cr-${i}`, rightCorbelX, s, slotT, len, true));
  });

  const makeCorbel = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const cH = Math.max(32, H - shelfY - Math.max(10, t * 2));
    return normalizePanelGeometry({
      id: `wall-corbel-${side}`,
      label: isLeft ? 'Mão Francesa Esq.' : 'Mão Francesa Dir.',
      widthMm: D,
      heightMm: cH,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `wall-corbel-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, D, cH, t, kerfAdj, {
            top: corbelTabs,
          }),
        },
      ],
      transform3D: {
        position: [(isLeft ? leftCorbelX : rightCorbelX) - W / 2 + t / 2, H - shelfY - t - cH / 2, D / 2],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -24 : 24, -14, 18],
      },
    });
  };

  return [
    normalizePanelGeometry({
      id: 'wall-back',
      label: 'Painel de Parede',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, H / 2, 0],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, -24],
      },
    }),
    normalizePanelGeometry({
      id: 'wall-shelf',
      label: 'Prateleira Horizontal',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: shelfPaths,
      transform3D: {
        position: [0, H - shelfY - t / 2, D / 2 + t / 2],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 18, 28],
      },
    }),
    makeCorbel('left'),
    makeCorbel('right'),
  ];
}

// ─── 9. Specialty Gift Boxes & Crates (5 models) ──────────────────────────────

function buildSpecialtyBoxPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(130, Math.min(280, spec.widthMm));
  const D = Math.max(82, Math.min(210, spec.depthMm));
  const H = Math.max(58, Math.min(185, spec.heightMm));
  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const innerD = D - 2 * inset - 2 * t;
  const fbTabs = computeEvenTabs(0, innerW, innerW >= 180 ? 3 : 2, 18);
  const lrTabs = computeEvenTabs(0, innerD, 2, Math.min(18, Math.max(10, innerD * 0.25)));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'sbox-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 4, 4),
    },
  ];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`sbox-b-f-${i}`, inset + t + s, D - inset - slotT, len, slotT, true));
    basePaths.push(makeRectPath(`sbox-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
  });
  lrTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`sbox-b-l-${i}`, inset, inset + t + s, slotT, len, true));
    basePaths.push(makeRectPath(`sbox-b-r-${i}`, W - inset - slotT, inset + t + s, slotT, len, true));
  });

  const wallH = variant === 'beer-6pack-carrier' ? Math.max(78, Math.round(H * 0.56)) : H;
  const endH = variant === 'beer-6pack-carrier' ? H : H;
  const makeSideWall = (side: 'front' | 'back'): CadPanel => {
    const isFront = side === 'front';
    const wPaths: VectorPath[] = [
      {
        id: `sbox-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, wallH, t, kerfAdj, {
          bottom: fbTabs,
        }),
      },
    ];
    if (isFront && spec.engraveText.trim()) {
      addSafeEngraveText(wPaths, spec.engraveText, innerW / 2, wallH / 2, innerW * 0.72, Math.min(13, wallH * 0.25), 'sbox-front');
    }
    return normalizePanelGeometry({
      id: `sbox-${side}`,
      label: isFront ? 'Frente' : 'Traseira',
      widthMm: innerW,
      heightMm: wallH,
      nestedX: 0,
      nestedY: 0,
      paths: wPaths,
      transform3D: {
        position: [0, t + wallH / 2, isFront ? innerD / 2 + t / 2 : -(innerD / 2 + t / 2)],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 34 : -34],
      },
    });
  };

  const makeEndWall = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const wPaths: VectorPath[] = [
      {
        id: `sbox-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerD, endH, t, kerfAdj, {
          bottom: lrTabs,
        }),
      },
    ];
    if (variant === 'mini-wooden-crate' || variant === 'beer-6pack-carrier') {
      wPaths.push({
        id: `sbox-${side}-grip`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(innerD / 2 - 22, 12, 44, 15, 7, 5),
      });
    }
    return normalizePanelGeometry({
      id: `sbox-${side}`,
      label: isLeft ? 'Lateral Esq.' : 'Lateral Dir.',
      widthMm: innerD,
      heightMm: endH,
      nestedX: 0,
      nestedY: 0,
      paths: wPaths,
      transform3D: {
        position: [isLeft ? -(innerW / 2 + t / 2) : innerW / 2 + t / 2, t + endH / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'sbox-base',
      label: 'Fundo da Caixa',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeSideWall('front'),
    makeSideWall('back'),
    makeEndWall('left'),
    makeEndWall('right'),
  ];

  if (variant === 'beer-6pack-carrier') {
    const spinePaths: VectorPath[] = [
      {
        id: 'sbox-spine-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, H + 34, t, kerfAdj, {
          bottom: fbTabs,
        }),
      },
      {
        id: 'sbox-spine-grip',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(innerW / 2 - 36, 12, 72, 20, 9, 5),
      },
    ];
    fbTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      basePaths.push(makeRectPath(`sbox-b-sp-${i}`, inset + t + s, D / 2 - slotT / 2, len, slotT, true));
    });
    panels.push(
      normalizePanelGeometry({
        id: 'sbox-spine',
        label: 'Divisória / Alça Central',
        widthMm: innerW,
        heightMm: H + 34,
        nestedX: 0,
        nestedY: 0,
        paths: spinePaths,
        transform3D: {
          position: [0, t + (H + 34) / 2, 0],
          rotation: [0, 0, 0],
          explodeVector: [0, 38, 0],
        },
      })
    );
  }

  if (variant === 'keepsake-treasure-box' || variant === 'watch-valet-box' || variant === 'pencil-case-box') {
    const isSlide = variant === 'pencil-case-box';
    const lidPaths: VectorPath[] = [
      {
        id: 'sbox-lid-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: makeRoundedRectPoints(0, 0, W, D, 4, 4),
      },
    ];
    if (isSlide) {
      lidPaths.push(makeCircleHole('sbox-lid-pull', W - 22, D / 2, 7, 20, 'pattern'));
    } else {
      addSafeDecorativeOpenwork(lidPaths, 'sbox-lid', spec.lampPattern, 18, 18, W - 18, D - 18, t);
    }
    if (spec.engraveText.trim()) {
      addSafeEngraveText(lidPaths, spec.engraveText, W / 2, D / 2, W * 0.65, 13, 'sbox-lid');
    }
    panels.push(
      normalizePanelGeometry({
        id: 'panel-lid',
        label: isSlide ? 'Tampa Deslizante' : 'Tampa Decorativa',
        widthMm: W,
        heightMm: D,
        nestedX: 0,
        nestedY: 0,
        paths: lidPaths,
        transform3D: {
          position: [0, t + H + t / 2, 0],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 42, isSlide ? 26 : 0],
          lidAnimation: isSlide
            ? { kind: 'sliding', openSlideVec: [W * 0.55, 0, 0] }
            : { kind: 'lift', openSlideVec: [0, 36, 0] },
        },
      })
    );
  }

  return panels;
}

// ─── 10. Kitchen & Coffee Station (4 models) ──────────────────────────────────

function buildKitchenCoffeePanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  if (variant === 'coffee-station-tray') {
    return buildCompartmentCaddyPanels(spec, material, 'coffee-station-tray');
  }
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(110, Math.min(255, spec.widthMm));
  const D = Math.max(70, Math.min(145, spec.depthMm));
  const H = Math.max(72, Math.min(145, spec.heightMm));
  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const innerD = D - 2 * inset - 2 * t;
  const fbTabs = computeEvenTabs(0, innerW, 2, 18);
  const lrTabs = computeEvenTabs(0, innerD, 2, Math.min(16, Math.max(9, innerD * 0.25)));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'kit-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 5, 4),
    },
  ];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`kit-b-f-${i}`, inset + t + s, D - inset - slotT, len, slotT, true));
    basePaths.push(makeRectPath(`kit-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
  });

  const makeFace = (side: 'front' | 'back'): CadPanel => {
    const isFront = side === 'front';
    const fPaths: VectorPath[] = [
      {
        id: `kit-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, H, t, kerfAdj, {
          bottom: fbTabs,
        }),
      },
    ];
    if (variant !== 'tissue-box-cover') {
      addSafeDecorativeOpenwork(fPaths, `kit-${side}`, spec.lampPattern, 14, 14, innerW - 14, H - 16, t);
    }
    if (isFront && spec.engraveText.trim()) {
      addSafeEngraveText(fPaths, spec.engraveText, innerW / 2, H - 18, innerW * 0.72, 10, 'kit-front');
    }
    return normalizePanelGeometry({
      id: `kit-${side}`,
      label: isFront ? 'Face Frontal' : 'Face Traseira',
      widthMm: innerW,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: fPaths,
      transform3D: {
        position: [0, t + H / 2, isFront ? innerD / 2 + t / 2 : -(innerD / 2 + t / 2)],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 30 : -30],
      },
    });
  };

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'kit-base',
      label: 'Base',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeFace('front'),
    makeFace('back'),
  ];

  if (variant === 'tissue-box-cover') {
    lrTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      basePaths.push(makeRectPath(`kit-b-l-${i}`, inset, inset + t + s, slotT, len, true));
      basePaths.push(makeRectPath(`kit-b-r-${i}`, W - inset - slotT, inset + t + s, slotT, len, true));
    });
    for (const side of ['left', 'right'] as const) {
      const isLeft = side === 'left';
      panels.push(
        normalizePanelGeometry({
          id: `kit-${side}`,
          label: isLeft ? 'Lateral Esq.' : 'Lateral Dir.',
          widthMm: innerD,
          heightMm: H,
          nestedX: 0,
          nestedY: 0,
          paths: [
            {
              id: `kit-${side}-outer`,
              layerId: 'layer-cut',
              role: 'cut',
              closed: true,
              isHole: false,
              points: buildTabbedRectOutline(0, 0, innerD, H, t, kerfAdj, {
                bottom: lrTabs,
              }),
            },
          ],
          transform3D: {
            position: [isLeft ? -(innerW / 2 + t / 2) : innerW / 2 + t / 2, t + H / 2, 0],
            rotation: [0, Math.PI / 2, 0],
            explodeVector: [isLeft ? -30 : 30, 0, 0],
          },
        })
      );
    }
    const topPaths: VectorPath[] = [
      {
        id: 'kit-top-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: makeRoundedRectPoints(0, 0, W, D, 5, 4),
      },
      {
        id: 'kit-tissue-slot',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(W * 0.2, D * 0.34, W * 0.6, D * 0.32, D * 0.14, 6),
      },
    ];
    panels.push(
      normalizePanelGeometry({
        id: 'panel-lid',
        label: 'Tampa c/ Abertura Oval',
        widthMm: W,
        heightMm: D,
        nestedX: 0,
        nestedY: 0,
        paths: topPaths,
        transform3D: {
          position: [0, t + H + t / 2, 0],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 38, 0],
          lidAnimation: { kind: 'lift', openSlideVec: [0, 36, 0] },
        },
      })
    );
  }

  return panels;
}

// ─── 11. Gaming & Tabletop (2 models) ─────────────────────────────────────────

function buildGamingTabletopPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  if (variant === 'card-deck-box') {
    return buildSpecialtyBoxPanels(spec, material, 'keepsake-treasure-box');
  }
  // RPG Dice Tower: extended tray base + 2 tall walls with alternating internal baffle slots + back + upper front + 2 baffles + front tray lip
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(92, Math.min(140, spec.widthMm));
  const D = Math.max(145, Math.min(220, spec.depthMm));
  const H = Math.max(165, Math.min(245, spec.heightMm));
  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const towerD = Math.round(D * 0.48);
  const sideTabs = computeEvenTabs(10, towerD - 10, 2, 16);
  const fbTabs = computeEvenTabs(0, innerW, 2, 16);
  const baffleTabs = computeEvenTabs(8, towerD - 18, 1, 18);
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'dice-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 5, 4),
    },
  ];
  sideTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`dice-b-l-${i}`, inset, inset + s, slotT, len, true));
    basePaths.push(makeRectPath(`dice-b-r-${i}`, W - inset - slotT, inset + s, slotT, len, true));
  });
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`dice-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
    basePaths.push(makeRectPath(`dice-b-lip-${i}`, inset + t + s, D - inset - slotT, len, slotT, true));
  });

  const makeTowerWall = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const wPaths: VectorPath[] = [
      {
        id: `dice-wall-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, towerD, H, t, kerfAdj, {
          bottom: sideTabs,
        }),
      },
    ];
    baffleTabs.forEach((iv, i) => {
      const { s, len } = slotLen(iv);
      wPaths.push(makeRectPath(`dice-w-${side}-baf1-${i}`, s, Math.round(H * 0.3), len, slotT, true));
      wPaths.push(makeRectPath(`dice-w-${side}-baf2-${i}`, towerD - s - len, Math.round(H * 0.58), len, slotT, true));
    });
    return normalizePanelGeometry({
      id: `dice-wall-${side}`,
      label: isLeft ? 'Torre Lateral Esq.' : 'Torre Lateral Dir.',
      widthMm: towerD,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: wPaths,
      transform3D: {
        position: [isLeft ? -(innerW / 2 + t / 2) : innerW / 2 + t / 2, t + H / 2, -(D / 2 - inset - towerD / 2)],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  const makeBaffle = (idx: 1 | 2): CadPanel => {
    const bLen = towerD - 10;
    const bPaths: VectorPath[] = [
      {
        id: `dice-baffle-${idx}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, innerW, bLen, t, kerfAdj, {
          left: baffleTabs,
          right: baffleTabs,
        }),
      },
    ];
    const yLevel = idx === 1 ? H * 0.7 : H * 0.42;
    return normalizePanelGeometry({
      id: `dice-baffle-${idx}`,
      label: `Defletor Interno ${idx}`,
      widthMm: innerW,
      heightMm: bLen,
      nestedX: 0,
      nestedY: 0,
      paths: bPaths,
      transform3D: {
        position: [0, t + yLevel, -(D / 2 - inset - towerD / 2)],
        rotation: [-Math.PI / 2 + (idx === 1 ? 0.25 : -0.25), 0, 0],
        explodeVector: [0, 14 + idx * 14, 24],
      },
    });
  };

  const lipH = 26;
  const lipPaths: VectorPath[] = [
    {
      id: 'dice-lip-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, innerW, lipH, t, kerfAdj, {
        bottom: fbTabs,
      }),
    },
  ];
  if (spec.engraveText.trim()) {
    addSafeEngraveText(lipPaths, spec.engraveText, innerW / 2, lipH / 2, innerW * 0.78, 10, 'dice-lip');
  }

  return [
    normalizePanelGeometry({
      id: 'dice-base',
      label: 'Bandeja Receptora',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeTowerWall('left'),
    makeTowerWall('right'),
    normalizePanelGeometry({
      id: 'dice-back',
      label: 'Parede Traseira da Torre',
      widthMm: innerW,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'dice-back-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, innerW, H, t, kerfAdj, {
            bottom: fbTabs,
          }),
        },
      ],
      transform3D: {
        position: [0, t + H / 2, -(D / 2 - inset - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -34],
      },
    }),
    makeBaffle(1),
    makeBaffle(2),
    normalizePanelGeometry({
      id: 'dice-front-lip',
      label: 'Borda da Bandeja',
      widthMm: innerW,
      heightMm: lipH,
      nestedX: 0,
      nestedY: 0,
      paths: lipPaths,
      transform3D: {
        position: [0, t + lipH / 2, D / 2 - inset - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 32],
      },
    }),
  ];
}

// ─── 12. Planters & Shadow Boxes (2 models) ───────────────────────────────────

function buildPlanterShadowPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  variant: string
): CadPanel[] {
  const t = Math.max(1.5, Math.min(10, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const slotT = computeSafeSlotWidthMm(t, clearance);

  const W = Math.max(105, Math.min(260, spec.widthMm));
  const D = variant === 'deep-shadow-frame' ? Math.max(54, Math.min(90, spec.depthMm)) : Math.max(105, Math.min(220, spec.depthMm));
  const H = Math.max(85, Math.min(240, spec.heightMm));
  const inset = Math.max(7.5, t * 1.4);
  const innerW = W - 2 * inset - 2 * t;
  const innerD = D - 2 * inset - 2 * t;
  const fbTabs = computeEvenTabs(0, innerW, 2, 18);
  const lrTabs = computeEvenTabs(0, innerD, 2, Math.min(16, Math.max(9, innerD * 0.25)));
  const slotLen = (iv: TabInterval) => ({
    s: iv.start - clearance / 2,
    len: iv.end - iv.start + clearance,
  });

  const basePaths: VectorPath[] = [
    {
      id: 'pl-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 4, 4),
    },
  ];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`pl-b-f-${i}`, inset + t + s, D - inset - slotT, len, slotT, true));
    basePaths.push(makeRectPath(`pl-b-bk-${i}`, inset + t + s, inset, len, slotT, true));
  });
  lrTabs.forEach((iv, i) => {
    const { s, len } = slotLen(iv);
    basePaths.push(makeRectPath(`pl-b-l-${i}`, inset, inset + t + s, slotT, len, true));
    basePaths.push(makeRectPath(`pl-b-r-${i}`, W - inset - slotT, inset + t + s, slotT, len, true));
  });
  if (variant === 'succulent-planter-box') {
    basePaths.push(makeCircleHole('planter-drain', W / 2, D / 2, 5.5, 20));
  }

  const frontPaths: VectorPath[] = [
    {
      id: 'pl-front-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, innerW, H, t, kerfAdj, {
        bottom: fbTabs,
      }),
    },
  ];
  if (variant === 'deep-shadow-frame') {
    frontPaths.push({
      id: 'shadow-window',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      source: 'pattern',
      points: makeRoundedRectPoints(18, 18, innerW - 36, H - 36, 4, 4),
    });
  } else if (spec.engraveText.trim()) {
    addSafeEngraveText(frontPaths, spec.engraveText, innerW / 2, H / 2, innerW * 0.72, 12, 'pl-front');
  }

  return [
    normalizePanelGeometry({
      id: 'pl-base',
      label: variant === 'succulent-planter-box' ? 'Fundo c/ Drenagem' : 'Base do Quadro',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'pl-front',
      label: variant === 'deep-shadow-frame' ? 'Moldura Frontal' : 'Parede Frontal',
      widthMm: innerW,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: frontPaths,
      transform3D: {
        position: [0, t + H / 2, innerD / 2 + t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 34],
      },
    }),
    normalizePanelGeometry({
      id: 'pl-back',
      label: variant === 'deep-shadow-frame' ? 'Fundo Removível' : 'Parede Traseira',
      widthMm: innerW,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'pl-back-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, innerW, H, t, kerfAdj, {
            bottom: fbTabs,
          }),
        },
      ],
      transform3D: {
        position: [0, t + H / 2, -(innerD / 2 + t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -34],
        lidAnimation:
          variant === 'deep-shadow-frame'
            ? { kind: 'lift', openSlideVec: [0, 0, -36] }
            : undefined,
      },
    }),
    normalizePanelGeometry({
      id: 'pl-left',
      label: 'Lateral Esq.',
      widthMm: innerD,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'pl-left-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, innerD, H, t, kerfAdj, {
            bottom: lrTabs,
          }),
        },
      ],
      transform3D: {
        position: [-(innerW / 2 + t / 2), t + H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [-34, 0, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'pl-right',
      label: 'Lateral Dir.',
      widthMm: innerD,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'pl-right-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, innerD, H, t, kerfAdj, {
            bottom: lrTabs,
          }),
        },
      ],
      transform3D: {
        position: [innerW / 2 + t / 2, t + H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [34, 0, 0],
      },
    }),
  ];
}

// ─── Full 52-Model Registry ───────────────────────────────────────────────────

const REGISTRY: ExtendedModelConfig[] = [
  // 1. Tiered Risers (5)
  { archetype: 'tiered-riser', variant: 'cupcake-riser-3tier', meta: { id: 'cupcake-riser-3tier', title: 'Expositor de Cupcakes 3 Andares', shortTitle: 'Expositor Cupcakes', category: 'Decoração & Brindes', description: 'Display escalonado em 3 níveis para doces, mesas de festa e confeitaria.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('cupcake-riser-3tier', 'Expositor Cupcakes 3 Andares', 260, 195, 165, { engraveText: 'DOCERIA' }) } },
  { archetype: 'tiered-riser', variant: 'perfume-display-riser', meta: { id: 'perfume-display-riser', title: 'Expositor de Perfumes 3 Níveis', shortTitle: 'Expositor Perfumes', category: 'Organizadores', description: 'Prateleira em degraus para organizar perfumes, cosméticos e séruns.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('perfume-display-riser', 'Expositor Perfumes', 240, 180, 150, { engraveText: 'BEAUTY' }) } },
  { archetype: 'tiered-riser', variant: 'miniature-display-stand', meta: { id: 'miniature-display-stand', title: 'Stand para Miniaturas & Funkos', shortTitle: 'Stand Miniaturas', category: 'Suportes', description: 'Arquibancada 3 degraus para colecionáveis, RPG e action figures.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('miniature-display-stand', 'Stand Miniaturas', 250, 165, 138, { engraveText: 'COLECAO' }) } },
  { archetype: 'tiered-riser', variant: 'spice-rack-3tier', meta: { id: 'spice-rack-3tier', title: 'Porta-Temperos 3 Andares', shortTitle: 'Porta-Temperos', category: 'Organizadores', description: 'Organizador escalonado de bancada para frascos de temperos e condimentos.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('spice-rack-3tier', 'Porta-Temperos 3 Níveis', 270, 186, 144, { engraveText: 'TEMPEROS' }) } },
  { archetype: 'tiered-riser', variant: 'craft-fair-display', meta: { id: 'craft-fair-display', title: 'Expositor de Feira & Artesanato', shortTitle: 'Expositor Feira', category: 'Suportes', description: 'Display desmontável de 2 níveis para expor bijuterias, sabonetes e brindes.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('craft-fair-display', 'Expositor Feira', 280, 150, 118, { engraveText: 'ATELIE' }) } },

  // 2. Angled Cradles (5)
  { archetype: 'angled-cradle', variant: 'tablet-easel-stand', meta: { id: 'tablet-easel-stand', title: 'Cavalete para Tablet & iPad', shortTitle: 'Cavalete Tablet', category: 'Suportes', description: 'Suporte inclinado com vazado decorativo e passagem para cabo carregador.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('tablet-easel-stand', 'Cavalete Tablet', 155, 128, 165, { cableSlot: true, engraveText: 'TABLET' }) } },
  { archetype: 'angled-cradle', variant: 'cookbook-stand', meta: { id: 'cookbook-stand', title: 'Apoio de Livro de Receitas', shortTitle: 'Apoio Receitas', category: 'Suportes', description: 'Estante inclinada de bancada para livros abertos, Bíblia ou caderno.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('cookbook-stand', 'Apoio de Livros', 220, 140, 185, { engraveText: 'RECEITAS' }) } },
  { archetype: 'angled-cradle', variant: 'vinyl-now-playing-stand', meta: { id: 'vinyl-now-playing-stand', title: 'Suporte Disco de Vinil (Now Playing)', shortTitle: 'Suporte Vinil LP', category: 'Decoração & Brindes', description: 'Cavalete minimalista para destacar a capa do disco que está tocando.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('vinyl-now-playing-stand', 'Now Playing LP', 210, 120, 155, { lampPattern: 'slats', engraveText: 'NOW PLAYING' }) } },
  { archetype: 'angled-cradle', variant: 'plate-display-easel', meta: { id: 'plate-display-easel', title: 'Cavalete p/ Prato Decorativo', shortTitle: 'Cavalete Prato', category: 'Decoração & Brindes', description: 'Apoio decorado para pratos pintados, quadros pequenos e azulejos.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('plate-display-easel', 'Cavalete Prato', 130, 118, 152, { lampPattern: 'arches' }) } },
  { archetype: 'angled-cradle', variant: 'switch-console-stand', meta: { id: 'switch-console-stand', title: 'Suporte Console Portátil', shortTitle: 'Suporte Console', category: 'Suportes', description: 'Base ventilada com recorte traseiro de cabo para Switch / Steam Deck.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('switch-console-stand', 'Suporte Console', 168, 124, 145, { cableSlot: true, lampPattern: 'diamonds', engraveText: 'GAME ON' }) } },

  // 3. Slot Racks (5)
  { archetype: 'slot-rack', variant: 'vertical-laptop-dock', meta: { id: 'vertical-laptop-dock', title: 'Dock Vertical para Notebooks', shortTitle: 'Dock Notebook', category: 'Suportes', description: 'Organizador de mesa vertical com 2 baias para notebook e tablet.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('vertical-laptop-dock', 'Dock Notebook', 210, 125, 110, { compartments: 2, engraveText: 'SETUP' }) } },
  { archetype: 'slot-rack', variant: 'game-controller-rack', meta: { id: 'game-controller-rack', title: 'Rack de Controles Gamer', shortTitle: 'Rack Controles', category: 'Suportes', description: 'Berço organizador para controles PS5 / Xbox / fones sobre a mesa.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('game-controller-rack', 'Rack Controles', 240, 130, 120, { compartments: 3, engraveText: 'PLAYER 1' }) } },
  { archetype: 'slot-rack', variant: 'paint-bottle-rack', meta: { id: 'paint-bottle-rack', title: 'Organizador de Tintas Artesanais', shortTitle: 'Rack Tintas', category: 'Organizadores', description: 'Deck perfurado com furos Ø28 mm para frascos de tinta acrílica e cola.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('paint-bottle-rack', 'Rack de Tintas', 245, 128, 86, { engraveText: 'CORES' }) } },
  { archetype: 'slot-rack', variant: 'nail-polish-rack', meta: { id: 'nail-polish-rack', title: 'Organizador de Esmaltes & Óleos', shortTitle: 'Rack Esmaltes', category: 'Organizadores', description: 'Suporte com grade circular para esmaltes, essências e óleos essenciais.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('nail-polish-rack', 'Rack Esmaltes', 235, 122, 82, { engraveText: 'ESSENCIAS' }) } },
  { archetype: 'slot-rack', variant: 'eyeglass-display-rack', meta: { id: 'eyeglass-display-rack', title: 'Display Organizador de Óculos', shortTitle: 'Rack Óculos', category: 'Organizadores', description: 'Suporte de bancada ou vitrine com 4 compartimentos para óculos de sol/grau.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('eyeglass-display-rack', 'Rack de Óculos', 250, 126, 98, { compartments: 4, engraveText: 'OCULOS' }) } },

  // 4. Compartment Caddies (6)
  { archetype: 'compartment-caddy', variant: 'remote-control-caddy', meta: { id: 'remote-control-caddy', title: 'Porta-Controles Remotos de Sofá', shortTitle: 'Porta-Controles', category: 'Organizadores', description: 'Organizador baixo frontal com 3 divisões para controles TV e celular.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('remote-control-caddy', 'Porta-Controles', 195, 118, 108, { compartments: 3, engraveText: 'SALA TV' }) } },
  { archetype: 'compartment-caddy', variant: 'cutlery-picnic-caddy', meta: { id: 'cutlery-picnic-caddy', title: 'Porta-Talheres c/ Alça Central', shortTitle: 'Porta-Talheres', category: 'Organizadores', description: 'Caddy de mesa e churrasco com alça reforçada e divisões internas.', partsBadge: '8 peças', defaultSpec: makeDefaultSpec('cutlery-picnic-caddy', 'Porta-Talheres', 220, 140, 112, { compartments: 3, engraveText: 'CHURRASCO' }) } },
  { archetype: 'compartment-caddy', variant: 'makeup-brush-caddy', meta: { id: 'makeup-brush-caddy', title: 'Organizador de Pincéis & Maquiagem', shortTitle: 'Org. Maquiagem', category: 'Organizadores', description: 'Estação compacta com divisórias verticais para pincéis, batons e cremes.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('makeup-brush-caddy', 'Org. Maquiagem', 200, 118, 116, { compartments: 3, engraveText: 'MAKEUP' }) } },
  { archetype: 'compartment-caddy', variant: 'tool-screwdriver-caddy', meta: { id: 'tool-screwdriver-caddy', title: 'Caddy de Ferramentas de Bancada', shortTitle: 'Caddy Ferramentas', category: 'Organizadores', description: 'Caixa portátil aberta com alça para chaves, alicates e brocas.', partsBadge: '8 peças', defaultSpec: makeDefaultSpec('tool-screwdriver-caddy', 'Caddy Oficina', 250, 150, 124, { compartments: 3, engraveText: 'OFICINA' }) } },
  { archetype: 'compartment-caddy', variant: 'art-marker-organizer', meta: { id: 'art-marker-organizer', title: 'Organizador de Canetinhas & Marcadores', shortTitle: 'Org. Marcadores', category: 'Organizadores', description: '4 nichos amplos para lápis de cor, pincéis artísticos e marcadores Copic.', partsBadge: '8 peças', defaultSpec: makeDefaultSpec('art-marker-organizer', 'Org. Marcadores', 235, 118, 118, { compartments: 4, engraveText: 'ARTE' }) } },
  { archetype: 'compartment-caddy', variant: 'tea-chest-6comp', meta: { id: 'tea-chest-6comp', title: 'Caixa de Chá c/ Tampa & Divisórias', shortTitle: 'Caixa de Chá', category: 'Caixas', description: 'Caixa presenteável com 3 colunas internas e tampa vazada removível.', partsBadge: '8 peças', defaultSpec: makeDefaultSpec('tea-chest-6comp', 'Caixa de Chá', 220, 145, 88, { compartments: 3, engraveText: 'MOMENTO CHA' }) } },

  // 5. Countertop Signs & Clocks (5)
  { archetype: 'countertop-display', variant: 'qr-pix-counter-stand', meta: { id: 'qr-pix-counter-stand', title: 'Display de Balcão QR Code / PIX', shortTitle: 'Display PIX / QR', category: 'Decoração & Brindes', description: 'Placa vertical com base e escoras traseiras pronta para gravar seu PIX.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('qr-pix-counter-stand', 'Display QR PIX', 135, 82, 165, { engraveText: 'PAGUE COM PIX' }) } },
  { archetype: 'countertop-display', variant: 'menu-table-tent', meta: { id: 'menu-table-tent', title: 'Placa de Mesa Cardápio / Café', shortTitle: 'Placa Cardápio', category: 'Decoração & Brindes', description: 'Display elegante de restaurante ou cafeteria com moldura gravada.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('menu-table-tent', 'Placa Cardápio', 148, 86, 185, { engraveText: 'CARDAPIO' }) } },
  { archetype: 'countertop-display', variant: 'desk-nameplate-stand', meta: { id: 'desk-nameplate-stand', title: 'Placa de Nome p/ Escritório', shortTitle: 'Placa Nome Mesa', category: 'Decoração & Brindes', description: 'Display horizontal executivo com nome ou cargo gravado a laser.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('desk-nameplate-stand', 'Placa Executiva', 220, 74, 96, { engraveText: 'ATENDIMENTO' }) } },
  { archetype: 'countertop-display', variant: 'perpetual-desk-calendar', meta: { id: 'perpetual-desk-calendar', title: 'Porta-Calendário de Mesa', shortTitle: 'Calendário Mesa', category: 'Decoração & Brindes', description: 'Suporte de bancada minimalista para calendários mensais ou fotos.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('perpetual-desk-calendar', 'Calendário Mesa', 140, 82, 165, { engraveText: 'CALENDARIO' }) } },
  { archetype: 'countertop-display', variant: 'minimalist-desk-clock', meta: { id: 'minimalist-desk-clock', title: 'Relógio de Mesa Minimalista (Ø10mm)', shortTitle: 'Relógio de Mesa', category: 'Decoração & Brindes', description: 'Mostrador com 12 marcações radiais e furo central Ø10,4 mm p/ máquina quartz.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('minimalist-desk-clock', 'Relógio Minimalista', 160, 84, 160, { engraveText: 'HORA CERTA' }) } },

  // 6. Openwork Lanterns (5)
  { archetype: 'openwork-lantern', variant: 'moroccan-candle-lantern', meta: { id: 'moroccan-candle-lantern', title: 'Lanterna Marroquina p/ Vela LED', shortTitle: 'Lanterna Marroq.', category: 'Decoração & Brindes', description: 'Lanterna 4 faces vazadas em losangos com tampa removível ventilada.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('moroccan-candle-lantern', 'Lanterna Marroquina', 120, 120, 185, { lampPattern: 'diamonds' }) } },
  { archetype: 'openwork-lantern', variant: 'christmas-star-lantern', meta: { id: 'christmas-star-lantern', title: 'Lanterna Natalina de Estrelas', shortTitle: 'Lanterna Estrelas', category: 'Decoração & Brindes', description: 'Luminária natalina com recortes de estrelas nas 4 faces e base LED.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('christmas-star-lantern', 'Lanterna Estrelas', 118, 118, 178, { lampPattern: 'stars' }) } },
  { archetype: 'openwork-lantern', variant: 'japanese-kumiko-lamp', meta: { id: 'japanese-kumiko-lamp', title: 'Luminária Oriental Ripada', shortTitle: 'Abajur Ripado', category: 'Decoração & Brindes', description: 'Luminária minimalista em estilo Kumiko com ripas verticais suaves.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('japanese-kumiko-lamp', 'Luminária Ripada', 124, 124, 195, { lampPattern: 'slats' }) } },
  { archetype: 'openwork-lantern', variant: 'ambient-bedside-cube', meta: { id: 'ambient-bedside-cube', title: 'Cubo Luminoso de Cabeceira', shortTitle: 'Cubo Luminoso', category: 'Decoração & Brindes', description: 'Abajur quadrado compacto com arcos modernos e colar superior ventilado.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('ambient-bedside-cube', 'Cubo Luminoso', 112, 112, 145, { lampPattern: 'arches' }) } },
  { archetype: 'openwork-lantern', variant: 'incense-aroma-box', meta: { id: 'incense-aroma-box', title: 'Incensário Torre Vazado', shortTitle: 'Incensário Torre', category: 'Decoração & Brindes', description: 'Torre vertical com furo central para vareta de incenso e faces vazadas.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('incense-aroma-box', 'Incensário Torre', 102, 102, 195, { lampPattern: 'snowflakes' }) } },

  // 7. Cross-Slot 3D Sculptures (4)
  { archetype: 'cross-sculpture', variant: 'christmas-tree-3d', meta: { id: 'christmas-tree-3d', title: 'Árvore de Natal 3D Encaixada', shortTitle: 'Árvore Natal 3D', category: 'Decoração & Brindes', description: 'Escultura de mesa em encaixe cruzado 90° com furos para mini-enfeites.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('christmas-tree-3d', 'Árvore de Natal 3D', 148, 148, 210) } },
  { archetype: 'cross-sculpture', variant: 'reindeer-trophy-stand', meta: { id: 'reindeer-trophy-stand', title: 'Escultura Rena Geométrica 3D', shortTitle: 'Rena 3D Mesa', category: 'Decoração & Brindes', description: 'Centro de mesa decorativo em silhueta entrecruzada sobre pedestal octogonal.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('reindeer-trophy-stand', 'Rena Decorativa 3D', 140, 140, 195) } },
  { archetype: 'cross-sculpture', variant: 'geometric-star-topper', meta: { id: 'geometric-star-topper', title: 'Estrela 3D Decorativa de Mesa', shortTitle: 'Estrela 3D', category: 'Decoração & Brindes', description: 'Estrela de 5 pontas em duas placas perpendiculares para festas e vitrines.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('geometric-star-topper', 'Estrela 3D', 155, 155, 185) } },
  { archetype: 'cross-sculpture', variant: 'botanical-cactus-3d', meta: { id: 'botanical-cactus-3d', title: 'Cacto Botânico 3D Decorativo', shortTitle: 'Cacto 3D', category: 'Decoração & Brindes', description: 'Escultura Saguaro moderna de encaixe rápido em 3 peças sem cola.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('botanical-cactus-3d', 'Cacto 3D', 132, 132, 190) } },

  // 8. Wall Shelves & Holders (4)
  { archetype: 'wall-holder', variant: 'wall-floating-shelf', meta: { id: 'wall-floating-shelf', title: 'Prateleira de Parede c/ Mão Francesa', shortTitle: 'Prateleira Parede', category: 'Suportes', description: 'Nichinho decorativo com 2 furos de fixação e mãos francesas encaixadas.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('wall-floating-shelf', 'Prateleira Parede', 260, 102, 165, { engraveText: 'CASA' }) } },
  { archetype: 'wall-holder', variant: 'wall-mail-key-station', meta: { id: 'wall-mail-key-station', title: 'Estação de Entrada Cartas & Chaves', shortTitle: 'Estação Cartas', category: 'Organizadores', description: 'Prateleira suspensa de hall para correspondências, carteira e óculos.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('wall-mail-key-station', 'Estação Entrada', 240, 86, 155, { engraveText: 'BEM VINDO' }) } },
  { archetype: 'wall-holder', variant: 'medal-display-hanger', meta: { id: 'medal-display-hanger', title: 'Porta-Medalhas c/ Prateleira de Troféu', shortTitle: 'Porta-Medalhas', category: 'Suportes', description: 'Display de parede com 3 passadores de fita e prateleira para troféus.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('medal-display-hanger', 'Porta-Medalhas', 290, 92, 160, { engraveText: 'CAMPEAO' }) } },
  { archetype: 'wall-holder', variant: 'jewelry-earring-stand', meta: { id: 'jewelry-earring-stand', title: 'Expositor de Brincos & Bijuterias', shortTitle: 'Org. Brincos', category: 'Organizadores', description: 'Painel perfurado com furos Ø4,2 mm e bandeja inferior para anéis.', partsBadge: '4 peças', defaultSpec: makeDefaultSpec('jewelry-earring-stand', 'Expositor Brincos', 195, 84, 185, { engraveText: 'JOIAS' }) } },

  // 9. Specialty Gift Boxes & Crates (5)
  { archetype: 'specialty-box', variant: 'beer-6pack-carrier', meta: { id: 'beer-6pack-carrier', title: 'Engradado Porta-Cerveja 6 Long Neck', shortTitle: 'Carrier 6 Cervejas', category: 'Caixas', description: 'Caddy rústico presenteável com alça central reforçada e pegadores laterais.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('beer-6pack-carrier', 'Porta-Cervejas 6un', 245, 168, 175, { engraveText: 'CHOPP TIME' }) } },
  { archetype: 'specialty-box', variant: 'mini-wooden-crate', meta: { id: 'mini-wooden-crate', title: 'Caixote Feirinha Multiuso', shortTitle: 'Caixote Feirinha', category: 'Caixas', description: 'Mini engradado estilo feira com alças vazadas nas laterais.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('mini-wooden-crate', 'Caixote Feirinha', 210, 145, 102, { engraveText: 'ORGANICO' }) } },
  { archetype: 'specialty-box', variant: 'keepsake-treasure-box', meta: { id: 'keepsake-treasure-box', title: 'Caixa Recordações c/ Tampa Vazada', shortTitle: 'Caixa Recordações', category: 'Caixas', description: 'Bauzinho de lembranças com tampa decorada removível animada no 3D.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('keepsake-treasure-box', 'Caixa Recordações', 185, 138, 86, { lampPattern: 'stars', engraveText: 'MEMORIAS' }) } },
  { archetype: 'specialty-box', variant: 'watch-valet-box', meta: { id: 'watch-valet-box', title: 'Porta-Relógios & Acessórios', shortTitle: 'Caixa Relógios', category: 'Caixas', description: 'Estojo elegante de cabeceira com tampa vazada e encaixes calibrados.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('watch-valet-box', 'Caixa Relógios', 205, 128, 78, { lampPattern: 'diamonds', engraveText: 'TIME' }) } },
  { archetype: 'specialty-box', variant: 'pencil-case-box', meta: { id: 'pencil-case-box', title: 'Estojo Escolar c/ Tampa Deslizante', shortTitle: 'Estojo Deslizante', category: 'Caixas', description: 'Estojo longo para canetas e pincéis com tampa animada deslizando no 3D.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('pencil-case-box', 'Estojo Escolar', 225, 86, 58, { engraveText: 'DESENHO' }) } },

  // 10. Kitchen & Coffee Station (4)
  { archetype: 'kitchen-coffee', variant: 'napkin-holder-modern', meta: { id: 'napkin-holder-modern', title: 'Porta-Guardanapos Geométrico', shortTitle: 'Porta-Guardanapos', category: 'Decoração & Brindes', description: 'Suporte de mesa moderno com duas faces vazadas decorativas.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('napkin-holder-modern', 'Porta-Guardanapos', 155, 76, 108, { lampPattern: 'arches', engraveText: 'BOM APETITE' }) } },
  { archetype: 'kitchen-coffee', variant: 'coffee-filter-v60-holder', meta: { id: 'coffee-filter-v60-holder', title: 'Porta-Filtros de Café V60 / Melitta', shortTitle: 'Porta-Filtros Café', category: 'Organizadores', description: 'Display de bancada para organizar filtros de papel no cantinho do café.', partsBadge: '3 peças', defaultSpec: makeDefaultSpec('coffee-filter-v60-holder', 'Porta-Filtros V60', 175, 78, 126, { lampPattern: 'diamonds', engraveText: 'CAFE FRESCO' }) } },
  { archetype: 'kitchen-coffee', variant: 'coffee-station-tray', meta: { id: 'coffee-station-tray', title: 'Estação Cantinho do Café 3 Baias', shortTitle: 'Estação Café', category: 'Organizadores', description: 'Bandeja particionada para copos, mexedores e sachês de açúcar.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('coffee-station-tray', 'Estação do Café', 240, 145, 92, { compartments: 3, engraveText: 'COFFEE BAR' }) } },
  { archetype: 'kitchen-coffee', variant: 'tissue-box-cover', meta: { id: 'tissue-box-cover', title: 'Capa Porta-Lenços de Papel', shortTitle: 'Capa Lenços', category: 'Caixas', description: 'Capa decorativa para caixa de lenços com abertura oval superior.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('tissue-box-cover', 'Porta-Lenços', 235, 132, 92, { engraveText: 'HOME' }) } },

  // 11. Gaming & Tabletop (2)
  { archetype: 'gaming-tabletop', variant: 'rpg-dice-tower', meta: { id: 'rpg-dice-tower', title: 'Torre de Dados RPG c/ Bandeja', shortTitle: 'Torre Dados RPG', category: 'Decoração & Brindes', description: 'Torre vertical com 2 defletores internos encaixados e bandeja receptora.', partsBadge: '7 peças', defaultSpec: makeDefaultSpec('rpg-dice-tower', 'Torre de Dados RPG', 108, 178, 205, { engraveText: 'D20' }) } },
  { archetype: 'gaming-tabletop', variant: 'card-deck-box', meta: { id: 'card-deck-box', title: 'Deck Box TCG (Magic / Pokémon)', shortTitle: 'Deck Box TCG', category: 'Caixas', description: 'Caixa precisa para baralhos com tampa removível decorada.', partsBadge: '6 peças', defaultSpec: makeDefaultSpec('card-deck-box', 'Deck Box TCG', 112, 96, 106, { lampPattern: 'stars', engraveText: 'DECK' }) } },

  // 12. Planters & Shadow Boxes (2)
  { archetype: 'planter-shadow', variant: 'succulent-planter-box', meta: { id: 'succulent-planter-box', title: 'Cachepô para Suculentas c/ Drenagem', shortTitle: 'Cachepô Suculenta', category: 'Decoração & Brindes', description: 'Vasinho quadrado de encaixe com furo central de drenagem Ø11 mm.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('succulent-planter-box', 'Cachepô Suculenta', 120, 120, 96, { engraveText: 'NATUREZA' }) } },
  { archetype: 'planter-shadow', variant: 'deep-shadow-frame', meta: { id: 'deep-shadow-frame', title: 'Quadro Cofre / Shadow Box 3D', shortTitle: 'Shadow Box 3D', category: 'Caixas', description: 'Moldura profunda com janela frontal vazada e fundo traseiro removível.', partsBadge: '5 peças', defaultSpec: makeDefaultSpec('deep-shadow-frame', 'Shadow Box 3D', 195, 68, 195) } },
];

export const EXTENDED_MODELS_CATALOG: ExtendedModelMeta[] = REGISTRY.map((r) => r.meta);

const REGISTRY_MAP = new Map<string, ExtendedModelConfig>(
  REGISTRY.map((r) => [r.meta.id, r])
);

export function isExtendedModelId(id: string): id is ExtendedParametricModelId {
  return REGISTRY_MAP.has(id);
}

export function buildExtendedModelName(spec: ParametricModelSpec): string {
  const entry = REGISTRY_MAP.get(spec.modelId);
  if (!entry) return spec.name || 'Modelo Paramétrico';
  const cleanText = spec.engraveText.trim();
  return cleanText ? `${entry.meta.shortTitle} · ${cleanText}` : entry.meta.title;
}

export function generateExtendedModelPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const entry = REGISTRY_MAP.get(spec.modelId);
  if (!entry) return [];

  switch (entry.archetype) {
    case 'tiered-riser':
      return buildTieredRiserPanels(spec, material, entry.variant === 'craft-fair-display' ? 2 : 3);
    case 'angled-cradle':
      return buildAngledCradlePanels(spec, material, entry.variant);
    case 'slot-rack':
      return buildSlotRackPanels(spec, material, entry.variant);
    case 'compartment-caddy':
      return buildCompartmentCaddyPanels(spec, material, entry.variant);
    case 'countertop-display':
      return buildCountertopDisplayPanels(spec, material, entry.variant);
    case 'openwork-lantern':
      return buildOpenworkLanternPanels(spec, material, entry.variant);
    case 'cross-sculpture':
      return buildCrossSlotSculpturePanels(spec, material, entry.variant);
    case 'wall-holder':
      return buildWallHolderPanels(spec, material, entry.variant);
    case 'specialty-box':
      return buildSpecialtyBoxPanels(spec, material, entry.variant);
    case 'kitchen-coffee':
      return buildKitchenCoffeePanels(spec, material, entry.variant);
    case 'gaming-tabletop':
      return buildGamingTabletopPanels(spec, material, entry.variant);
    case 'planter-shadow':
      return buildPlanterShadowPanels(spec, material, entry.variant);
  }
}

export const EXTENDED_MODEL_OPENWORK_OPTIONS: Array<{ id: LampPatternStyle; label: string }> = [
  { id: 'diamonds', label: 'Losangos' },
  { id: 'arches', label: 'Arcos' },
  { id: 'stars', label: 'Estrelas' },
  { id: 'slats', label: 'Ripado' },
  { id: 'snowflakes', label: 'Círculos / Flocos' },
];
