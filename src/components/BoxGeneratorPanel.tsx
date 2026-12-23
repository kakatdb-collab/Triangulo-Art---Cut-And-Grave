import React, { useEffect, useState } from 'react';
import {
  Archive,
  Box,
  ChevronDown,
  ChevronUp,
  Coffee,
  Disc,
  Gift,
  Grid,
  Headphones,
  Image,
  KeyRound,
  Lamp,
  Laptop,
  Layers,
  LayoutGrid,
  Loader2,
  Package,
  QrCode,
  RotateCcw,
  Ruler,
  Search,
  Smartphone,
  Sparkles,
  Trees,
  Wine,
  X,
  Clock,
  CupSoda,
  Flower2,
  Frame,
  Gamepad2,
} from 'lucide-react';
import {
  CalibrationSpec,
  CoffeePodKind,
  DecorativeTrayOrnament,
  DecorativeTraySpec,
  FitMode,
  JointStyle,
  LampPatternStyle,
  LidType,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  ParametricModelId,
  ParametricModelSpec,
} from '../types/cad';
import {
  computeSafeSlotWidthMm,
  computeSafeTabKerfExpandMm,
  getClearanceOffset,
  getEffectiveClearanceOffset,
  resolveEffectiveFingerWidth,
} from '../engine/boxGenerator';
import {
  buildDecorativeTrayProjectName,
  DECORATIVE_TRAY_FONTS,
  DECORATIVE_TRAY_ORNAMENT_OPTIONS,
  DECORATIVE_TRAY_SIZE_PRESETS,
  DECORATIVE_TRAY_TEXT_PRESETS,
  DEFAULT_DECORATIVE_TRAY_SPEC,
} from '../engine/decorativeTrayGenerator';
import {
  EXTENDED_MODEL_OPENWORK_OPTIONS,
  isExtendedModelId,
} from '../engine/extendedModelsCatalog';
import {
  buildParametricModelName,
  COFFEE_POD_PRESETS,
  getDefaultModelSpec,
  LAMP_PATTERN_OPTIONS,
  PARAMETRIC_MODELS_CATALOG,
} from '../engine/modelsGenerator';

export type ActiveGeneratorKind = 'box' | 'tray' | 'model';

interface BoxGeneratorPanelProps {
  spec: ParametricBoxSpec;
  traySpec: DecorativeTraySpec;
  modelSpec: ParametricModelSpec;
  activeGeneratorKind: ActiveGeneratorKind;
  trayGenerating?: boolean;
  material: MaterialPreset;
  machine: MachineProfile;
  onChangeSpec: (next: ParametricBoxSpec) => void;
  onChangeTraySpec: (next: DecorativeTraySpec) => void;
  onChangeModelSpec: (next: ParametricModelSpec) => void;
  onSelectModel: (modelId: ParametricModelId) => void;
  onActivateGeneratorKind: (kind: ActiveGeneratorKind) => void;
  onGenerateCalibration: (spec: CalibrationSpec) => void;
  onOpenMeshSlicer?: () => void;
}

interface EditableNumberInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  onCommit: (next: number) => void;
}

/**
 * Combines free manual typing (clear & type any number without snapping back on keystrokes)
 * with tactile ▲/▼ adjustment buttons and ArrowUp/ArrowDown stepping.
 */
const EditableNumberInput: React.FC<EditableNumberInputProps> = ({
  value,
  min,
  max,
  step = 1,
  integer = false,
  disabled = false,
  ariaLabel,
  className = '',
  onCommit,
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const parseValue = (raw: string): number | null => {
    const normalized = raw.trim().replace(',', '.');
    if (normalized === '' || normalized === '-' || normalized === '.') return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const clampAndFormat = (n: number): number => {
    const clamped = Math.max(min, Math.min(max, n));
    if (integer) return Math.round(clamped);
    return Number(clamped.toFixed(3));
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    const base = parseValue(draft) ?? value;
    const next = clampAndFormat(base + delta);
    setDraft(String(next));
    onCommit(next);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!/^[0-9]*[.,]?[0-9]*$/.test(raw)) return;
    setDraft(raw);
    const parsed = parseValue(raw);
    if (parsed !== null && parsed >= min && parsed <= max) {
      onCommit(integer ? Math.round(parsed) : Number(parsed.toFixed(3)));
    }
  };

  const commitFinal = () => {
    setFocused(false);
    const parsed = parseValue(draft);
    if (parsed === null) {
      setDraft(String(value));
      return;
    }
    const finalVal = clampAndFormat(parsed);
    setDraft(String(finalVal));
    if (finalVal !== value) {
      onCommit(finalVal);
    }
  };

  return (
    <div className="relative flex items-stretch">
      <input
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        aria-label={ariaLabel}
        disabled={disabled}
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={handleChange}
        onBlur={commitFinal}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitFinal();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(String(value));
            setFocused(false);
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            stepBy(e.shiftKey ? step * 10 : step);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            stepBy(-(e.shiftKey ? step * 10 : step));
          }
        }}
        className={`${className} pr-6`}
      />
      <div className="absolute right-0.5 top-0.5 bottom-0.5 flex flex-col w-5 border-l border-hairline/70">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || value >= max}
          aria-label={ariaLabel ? `Aumentar ${ariaLabel}` : 'Aumentar'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => stepBy(step)}
          className="flex-1 flex items-center justify-center rounded-tr text-muted hover:text-[var(--text-primary)] hover:bg-[var(--accent-soft)] disabled:opacity-35 transition-colors"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || value <= min}
          aria-label={ariaLabel ? `Diminuir ${ariaLabel}` : 'Diminuir'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => stepBy(-step)}
          className="flex-1 flex items-center justify-center rounded-br border-t border-hairline/50 text-muted hover:text-[var(--text-primary)] hover:bg-[var(--accent-soft)] disabled:opacity-35 transition-colors"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
      checked ? 'bg-emerald-500' : 'bg-zinc-600/70'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-4.5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

const JointPreviewSvg: React.FC<{ style: JointStyle }> = ({ style }) => {
  const fill = '#c8a675';
  const stroke = '#7c5a32';
  const bg = '#0f131a';

  if (style === 'flex-tabs') {
    return (
      <svg viewBox="0 0 120 68" className="w-full h-14 rounded-md" style={{ background: bg }}>
        {/* Left & Right Flex Tabs with integral vertical relief slits */}
        <path
          d="M 14 56 L 14 38 L 24 38 L 24 14 Q 24 12 26 12 L 54 12 Q 56 12 56 14 L 56 38 L 64 38 L 64 14 Q 64 12 66 12 L 94 12 Q 96 12 96 14 L 96 38 L 106 38 L 106 56 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Spring relief slits */}
        <rect x="31" y="12" width="2.4" height="29" rx="1" fill={bg} />
        <rect x="46.6" y="12" width="2.4" height="29" rx="1" fill={bg} />
        <rect x="71" y="12" width="2.4" height="29" rx="1" fill={bg} />
        <rect x="86.6" y="12" width="2.4" height="29" rx="1" fill={bg} />
      </svg>
    );
  }

  if (style === 'fingers') {
    return (
      <svg viewBox="0 0 120 68" className="w-full h-14 rounded-md" style={{ background: bg }}>
        <path
          d="M 14 56 L 14 38 L 20 38 L 20 14 L 36 14 L 36 38 L 46 38 L 46 14 L 62 14 L 62 38 L 72 38 L 72 14 L 88 14 L 88 38 L 98 38 L 98 14 L 106 14 L 106 56 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="miter"
        />
      </svg>
    );
  }

  if (style === 'chamfered') {
    return (
      <svg viewBox="0 0 120 68" className="w-full h-14 rounded-md" style={{ background: bg }}>
        <path
          d="M 14 56 L 14 38 L 22 38 L 22 20 L 27 13 L 43 13 L 48 20 L 48 38 L 62 38 L 62 20 L 67 13 L 83 13 L 88 20 L 88 38 L 106 38 L 106 56 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Subtle 45° chamfer highlight lines */}
        <path d="M 22 20 L 27 13 M 48 20 L 43 13 M 62 20 L 67 13 M 88 20 L 83 13" stroke="#f5deb3" strokeWidth="1" opacity="0.8" />
      </svg>
    );
  }

  // t-slot (M3 captive nut + bolt)
  return (
    <svg viewBox="0 0 120 68" className="w-full h-14 rounded-md" style={{ background: bg }}>
      <path
        d="M 14 56 L 14 36 L 24 36 L 24 14 L 44 14 L 44 36 L 56 36 L 56 44 L 51 44 L 51 50 L 56 50 L 56 54 L 64 54 L 64 50 L 69 50 L 69 44 L 64 44 L 64 36 L 76 36 L 76 14 L 96 14 L 96 36 L 106 36 L 106 56 Z"
        fill={fill}
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
      {/* Captive M3 nut indicator */}
      <rect x="52.5" y="45" width="15" height="4" rx="0.6" fill="#94a3b8" opacity="0.9" />
      <rect x="58" y="34" width="4" height="19" rx="0.6" fill="#cbd5e1" opacity="0.85" />
    </svg>
  );
};

const JOINT_CARDS: Array<{
  id: JointStyle;
  label: string;
  tag?: string;
  desc: string;
}> = [
  {
    id: 'flex-tabs',
    label: 'Flex Tabs',
    desc: 'Abas com rasgos verticais de alívio que flexionam sob pressão — montagem firme sem cola e sem trincar MDF.',
  },
  {
    id: 'fingers',
    label: 'Fingers',
    desc: 'Dentes retos clássicos com máxima área de contato para colagem estrutural ou encaixe press-fit.',
  },
  {
    id: 'chamfered',
    label: 'Chanfrado 45°',
    tag: 'Sugestão',
    desc: 'Pontas chanfradas em 45° para encaixe rápido e sem lascar as quinas em compensado ou acrílico.',
  },
  {
    id: 't-slot',
    label: 'T-Slot M3',
    tag: 'Sugestão',
    desc: 'Adiciona alojamento em T para porca M3 e furo Ø3,2 mm nas juntas — ideal para caixas desmontáveis ou pesadas.',
  },
];

function resolveFitStrength(spec: ParametricBoxSpec): number {
  if (typeof spec.fitStrength === 'number' && Number.isFinite(spec.fitStrength)) {
    return Math.max(-1, Math.min(1, spec.fitStrength));
  }
  if (spec.fitMode === 'press') return 0.75;
  if (spec.fitMode === 'slip') return -0.85;
  return 0;
}

function getFitLabel(strength: number): string {
  if (strength <= -0.6) return 'Folgado (+0,20 mm)';
  if (strength <= -0.2) return 'Leve+ (+0,15 mm)';
  if (strength < 0.25) return 'Folga Leve (+0,10 mm)';
  if (strength < 0.7) return 'Firme (+0,07 mm)';
  return 'Justo Seguro (+0,05 mm)';
}

function fitModeFromStrength(strength: number): FitMode {
  if (strength <= -0.35) return 'slip';
  if (strength >= 0.45) return 'press';
  return 'glue';
}

type GalleryCategory = 'all' | 'caixas' | 'suportes' | 'organizacao' | 'decoracao';

interface GalleryEntry {
  key: string;
  kind: ActiveGeneratorKind;
  modelId?: ParametricModelId;
  title: string;
  subtitle: string;
  category: Exclude<GalleryCategory, 'all'>;
  partsBadge: string;
}

const MODEL_GALLERY_ENTRIES: GalleryEntry[] = [
  {
    key: 'box',
    kind: 'box',
    title: 'Caixa Paramétrica',
    subtitle: 'Tampas, flex-tabs e divisórias',
    category: 'caixas',
    partsBadge: '5–14 pçs',
  },
  {
    key: 'tray',
    kind: 'tray',
    title: 'Bandeja Decorativa',
    subtitle: 'Texto recortado e soldado',
    category: 'decoracao',
    partsBadge: '5 pçs',
  },
  ...PARAMETRIC_MODELS_CATALOG.map((m) => ({
    key: `model:${m.id}`,
    kind: 'model' as const,
    modelId: m.id,
    title: m.shortTitle,
    subtitle: m.description,
    category:
      m.category === 'Caixas'
        ? ('caixas' as const)
        : m.category === 'Suportes'
          ? ('suportes' as const)
          : m.category === 'Decoração & Brindes'
            ? ('decoracao' as const)
            : ('organizacao' as const),
    partsBadge: m.partsBadge,
  })),
];

const ModelGlyph: React.FC<{ entryKey: string; active: boolean }> = ({ entryKey, active }) => {
  const cls = `w-4 h-4 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-muted'}`;
  if (entryKey === 'box') return <Box className={cls} />;
  if (entryKey === 'tray') return <Gift className={cls} />;
  if (entryKey === 'model:phone-stand' || entryKey === 'model:tablet-easel-stand') return <Smartphone className={cls} />;
  if (entryKey === 'model:headphone-stand') return <Headphones className={cls} />;
  if (entryKey === 'model:desk-organizer') return <LayoutGrid className={cls} />;
  if (entryKey === 'model:table-lamp' || /lamp|lantern|bedside|incense/.test(entryKey)) return <Lamp className={cls} />;
  if (entryKey === 'model:key-holder' || /wall-mail/.test(entryKey)) return <KeyRound className={cls} />;
  if (entryKey === 'model:wine-bottle-carrier' || /beer-/.test(entryKey)) return <Wine className={cls} />;
  if (entryKey === 'model:laptop-stand' || /laptop-dock/.test(entryKey)) return <Laptop className={cls} />;
  if (entryKey === 'model:coaster-set' || /vinyl-/.test(entryKey)) return <Disc className={cls} />;
  if (entryKey === 'model:photo-frame' || /shadow-frame/.test(entryKey)) return <Frame className={cls} />;
  if (entryKey === 'model:drawer-organizer' || /box|crate|chest|watch/.test(entryKey)) return <Archive className={cls} />;
  if (/tree|cactus|reindeer|star/.test(entryKey)) return <Trees className={cls} />;
  if (/clock|calendar/.test(entryKey)) return <Clock className={cls} />;
  if (/qr-pix|menu-|nameplate/.test(entryKey)) return <QrCode className={cls} />;
  if (/dice|controller|switch-|card-deck/.test(entryKey)) return <Gamepad2 className={cls} />;
  if (/cupcake|coffee|napkin|tea/.test(entryKey)) return <CupSoda className={cls} />;
  if (/planter|makeup|jewelry/.test(entryKey)) return <Flower2 className={cls} />;
  if (/riser|display|stand|rack|shelf|hanger/.test(entryKey)) return <Package className={cls} />;
  if (/photo/.test(entryKey)) return <Image className={cls} />;
  return <Coffee className={cls} />;
};

export const BoxGeneratorPanel: React.FC<BoxGeneratorPanelProps> = ({
  spec,
  traySpec,
  modelSpec,
  activeGeneratorKind,
  trayGenerating = false,
  material,
  machine,
  onChangeSpec,
  onChangeTraySpec,
  onChangeModelSpec,
  onSelectModel,
  onActivateGeneratorKind,
  onGenerateCalibration,
  onOpenMeshSlicer,
}) => {
  const [subMode, setSubMode] = useState<'box' | 'tray' | 'model' | 'calibration'>(
    activeGeneratorKind
  );
  const [galleryCategory, setGalleryCategory] = useState<GalleryCategory>('all');
  const [gallerySearch, setGallerySearch] = useState<string>('');
  const [galleryOpen, setGalleryOpen] = useState<boolean>(true);
  const [calSpec, setCalSpec] = useState<CalibrationSpec>({
    kind: 'kerf-comb',
    kerfStartMm: 0.06,
    kerfStepMm: 0.02,
    kerfSlots: 8,
    speedMin: 180,
    speedMax: 600,
    powerMin: 40,
    powerMax: 100,
    gridCols: 5,
    gridRows: 5,
  });

  useEffect(() => {
    if (subMode !== 'calibration') {
      setSubMode(activeGeneratorKind);
    }
  }, [activeGeneratorKind]);

  const t = Math.max(1, Math.min(18, material.thicknessMm));
  const dimensionMode = spec.dimensionMode ?? 'external';
  const topThicknessExtra =
    spec.lidType === 'open' ? t : spec.lidType === 'sliding' ? 3 * t : 2 * t;

  const counterpartW =
    dimensionMode === 'internal'
      ? Math.round(spec.widthMm + 2 * t)
      : Math.max(10, Math.round(spec.widthMm - 2 * t));
  const counterpartD =
    dimensionMode === 'internal'
      ? Math.round(spec.depthMm + 2 * t)
      : Math.max(10, Math.round(spec.depthMm - 2 * t));
  const counterpartH =
    dimensionMode === 'internal'
      ? Math.round(spec.heightMm + topThicknessExtra)
      : Math.max(10, Math.round(spec.heightMm - topThicknessExtra));

  const jointStyle: JointStyle = spec.jointStyle ?? 'fingers';
  const fitStrength = resolveFitStrength(spec);
  const autoTabWidth = Boolean(spec.autoTabWidth);
  const dividerJoints = spec.dividerJoints !== false;
  const effectiveFingerWidth = resolveEffectiveFingerWidth(spec, t);

  const clearance = getEffectiveClearanceOffset(spec);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  const programmedSlotMm = computeSafeSlotWidthMm(t, clearance);
  const tabW = effectiveFingerWidth + kerfAdj;
  const slotW = effectiveFingerWidth + clearance;
  const effectiveFit = programmedSlotMm - t;

  const update = <K extends keyof ParametricBoxSpec>(key: K, value: ParametricBoxSpec[K]) => {
    onChangeSpec({ ...spec, [key]: value });
  };

  const updateTray = (patch: Partial<DecorativeTraySpec>) => {
    const merged: DecorativeTraySpec = { ...traySpec, ...patch };
    if (patch.name === undefined) {
      merged.name = buildDecorativeTrayProjectName(merged);
    }
    onChangeTraySpec(merged);
  };

  const applyTrayProportionScale = (factor: number) => {
    const nextW = Math.max(130, Math.min(560, Math.round(traySpec.widthMm * factor)));
    const nextD = Math.max(85, Math.min(420, Math.round(traySpec.depthMm * factor)));
    const nextH = Math.max(38, Math.min(140, Math.round(traySpec.sideHeightMm * factor)));
    const nextExtra = Math.max(8, Math.min(40, Math.round(traySpec.frontTextExtraHeightMm * factor)));
    const nextRail = Math.max(11, Math.min(28, Math.round(traySpec.bottomRailHeightMm * factor)));
    updateTray({
      widthMm: nextW,
      depthMm: nextD,
      sideHeightMm: nextH,
      frontTextExtraHeightMm: nextExtra,
      bottomRailHeightMm: nextRail,
    });
  };

  const updateFitStrength = (nextStrength: number) => {
    const clamped = Math.max(-1, Math.min(1, Number(nextStrength.toFixed(2))));
    onChangeSpec({
      ...spec,
      fitStrength: clamped,
      fitMode: fitModeFromStrength(clamped),
    });
  };

  const selectedJointMeta = JOINT_CARDS.find((c) => c.id === jointStyle) ?? JOINT_CARDS[1];

  const updateModel = (patch: Partial<ParametricModelSpec>) => {
    const merged: ParametricModelSpec = { ...modelSpec, ...patch };
    if (patch.name === undefined) {
      merged.name = buildParametricModelName(merged);
    }
    onChangeModelSpec(merged);
  };

  const applyModelProportionScale = (factor: number) => {
    const maxH = modelSpec.modelId === 'wine-bottle-carrier' ? 390 : 310;
    const minH =
      modelSpec.modelId === 'wine-bottle-carrier'
        ? 255
        : modelSpec.modelId === 'coaster-set'
          ? 38
          : modelSpec.modelId === 'drawer-organizer'
            ? 66
            : 85;
    const maxD = modelSpec.modelId === 'laptop-stand' ? 280 : 240;
    const nextW = Math.max(70, Math.min(340, Math.round(modelSpec.widthMm * factor)));
    const nextD = Math.max(40, Math.min(maxD, Math.round(modelSpec.depthMm * factor)));
    const nextH = Math.max(minH, Math.min(maxH, Math.round(modelSpec.heightMm * factor)));
    const nextFrontH = modelSpec.frontHeightMm
      ? Math.max(16, Math.min(nextH - 22, Math.round(modelSpec.frontHeightMm * factor)))
      : modelSpec.frontHeightMm;
    updateModel({
      widthMm: nextW,
      depthMm: modelSpec.modelId === 'table-lamp' ? nextW : nextD,
      heightMm: nextH,
      frontHeightMm: nextFrontH,
    });
  };

  const activeEntryKey =
    subMode === 'calibration'
      ? 'calibration'
      : subMode === 'box'
        ? 'box'
        : subMode === 'tray'
          ? 'tray'
          : `model:${modelSpec.modelId}`;

  const activeCatalogMeta =
    PARAMETRIC_MODELS_CATALOG.find((m) => m.id === modelSpec.modelId) ??
    PARAMETRIC_MODELS_CATALOG[0];

  const normalizedQuery = gallerySearch.trim().toLowerCase();
  const filteredEntries = MODEL_GALLERY_ENTRIES.filter((e) => {
    const matchesCat = galleryCategory === 'all' || e.category === galleryCategory;
    if (!matchesCat) return false;
    if (!normalizedQuery) return true;
    return (
      e.title.toLowerCase().includes(normalizedQuery) ||
      e.subtitle.toLowerCase().includes(normalizedQuery) ||
      (e.modelId?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  });

  const categoryCounts: Record<GalleryCategory, number> = {
    all: MODEL_GALLERY_ENTRIES.length,
    caixas: MODEL_GALLERY_ENTRIES.filter((e) => e.category === 'caixas').length,
    suportes: MODEL_GALLERY_ENTRIES.filter((e) => e.category === 'suportes').length,
    organizacao: MODEL_GALLERY_ENTRIES.filter((e) => e.category === 'organizacao').length,
    decoracao: MODEL_GALLERY_ENTRIES.filter((e) => e.category === 'decoracao').length,
  };

  const selectedEntryTitle =
    subMode === 'calibration'
      ? 'Gabaritos de Calibração'
      : MODEL_GALLERY_ENTRIES.find((e) => e.key === activeEntryKey)?.title ?? 'Modelos';

  return (
    <div className="flex flex-col h-full overflow-y-auto text-xs">
      {/* Top Mode Bar: Biblioteca de Modelos vs Calibração */}
      <div className="p-3 border-b border-hairline space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setGalleryOpen((o) => !o)}
            className="flex items-center gap-1.5 text-left min-w-0 group"
          >
            <Layers className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="font-display font-semibold text-xs truncate">
              Modelos ({MODEL_GALLERY_ENTRIES.length})
            </span>
            <span className="text-[10px] text-subtle truncate">· {selectedEntryTitle}</span>
            {galleryOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-muted shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-muted shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              setSubMode((cur) => (cur === 'calibration' ? activeGeneratorKind : 'calibration'))
            }
            className={`px-2 py-1 rounded-md text-[10.5px] font-medium flex items-center gap-1 border transition-colors shrink-0 ${
              subMode === 'calibration'
                ? 'btn-accent border-transparent'
                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Grid className="w-3 h-3" />
            Calibrar
          </button>

          {onOpenMeshSlicer && (
            <button
              type="button"
              onClick={onOpenMeshSlicer}
              className="px-2 py-1 rounded-md text-[10.5px] font-medium flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition-colors shrink-0"
              title="Fatiador 3D (STL / OBJ → Camadas Empilhadas ou Grade Waffle)"
            >
              <Box className="w-3 h-3" />
              Fatiar 3D
            </button>
          )}
        </div>

        {/* Collapsible Model Gallery */}
        {galleryOpen && subMode !== 'calibration' && (
          <div className="space-y-2">
            {/* Search bar for 65+ models */}
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={gallerySearch}
                onChange={(e) => setGallerySearch(e.target.value)}
                placeholder={`Buscar entre ${MODEL_GALLERY_ENTRIES.length} modelos...`}
                aria-label="Buscar modelo paramétrico"
                className="w-full pl-7 pr-7 py-1.5 rounded-md border border-hairline surface-elevated text-[11px] focus:outline-none focus:border-[var(--accent)]"
              />
              {gallerySearch && (
                <button
                  type="button"
                  onClick={() => setGallerySearch('')}
                  aria-label="Limpar busca"
                  className="absolute right-1.5 p-0.5 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(
                [
                  ['all', 'Todos'],
                  ['caixas', 'Caixas'],
                  ['suportes', 'Suportes'],
                  ['organizacao', 'Organizar'],
                  ['decoracao', 'Decoração'],
                ] as Array<[GalleryCategory, string]>
              ).map(([catId, label]) => (
                <button
                  key={catId}
                  type="button"
                  onClick={() => setGalleryCategory(catId)}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap transition-colors ${
                    galleryCategory === catId
                      ? 'bg-[var(--accent)] text-white'
                      : 'surface-elevated text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label} ({categoryCounts[catId]})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5 max-h-[280px] overflow-y-auto pr-1">
              {filteredEntries.length === 0 && (
                <div className="col-span-2 py-6 text-center text-[11px] text-muted">
                  Nenhum modelo encontrado para &ldquo;{gallerySearch}&rdquo;.
                </div>
              )}
              {filteredEntries.map((entry) => {
                const isActive = activeEntryKey === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      if (entry.kind === 'box') {
                        setSubMode('box');
                        onActivateGeneratorKind('box');
                      } else if (entry.kind === 'tray') {
                        setSubMode('tray');
                        onActivateGeneratorKind('tray');
                      } else if (entry.modelId) {
                        setSubMode('model');
                        onSelectModel(entry.modelId);
                      }
                    }}
                    className={`flex flex-col p-2 rounded-lg border text-left transition-all ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]/35'
                        : 'border-hairline surface-elevated hover:border-zinc-500/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full mb-1">
                      <ModelGlyph entryKey={entry.key} active={isActive} />
                      <span className="text-[9.5px] font-mono text-subtle tabular-nums">
                        {entry.partsBadge}
                      </span>
                    </div>
                    <div
                      className={`text-[11px] font-medium leading-tight truncate ${
                        isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-primary)]/90'
                      }`}
                    >
                      {entry.title}
                    </div>
                    <div className="text-[9.5px] text-subtle leading-snug mt-0.5 line-clamp-1">
                      {entry.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {subMode === 'box' ? (
        <div className="p-3.5 space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-muted mb-1">Nome do Projeto</label>
            <input
              type="text"
              value={spec.name}
              onChange={(e) => update('name', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Dimensions W x D x H with External / Internal mode + Free Typing */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted">Medidas do Projeto (mm)</span>
              <div className="inline-flex rounded-md border border-hairline surface-elevated p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => update('dimensionMode', 'external')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    dimensionMode === 'external'
                      ? 'bg-[var(--accent)] text-white font-medium'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  Externas
                </button>
                <button
                  type="button"
                  onClick={() => update('dimensionMode', 'internal')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    dimensionMode === 'internal'
                      ? 'bg-[var(--accent)] text-white font-medium'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  Internas
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['widthMm', 'Largura (X)', 20, 1200],
                  ['depthMm', 'Profund. (Y)', 20, 1200],
                  ['heightMm', 'Altura (Z)', 15, 600],
                ] as const
              ).map(([field, lbl, min, max]) => (
                <div key={field}>
                  <span className="block text-[10px] text-subtle mb-1">{lbl}</span>
                  <EditableNumberInput
                    ariaLabel={lbl}
                    value={spec[field]}
                    min={min}
                    max={max}
                    onCommit={(val) => update(field, val)}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-[10px] text-subtle font-mono tabular-nums">
              <span>
                {dimensionMode === 'internal' ? 'Externo:' : 'Interno:'} {counterpartW}×{counterpartD}×{counterpartH} mm
              </span>
              <span>
                Mesa {machine.bedWidthMm}×{machine.bedHeightMm}
              </span>
            </div>
          </div>

          {/* Lid Type */}
          <div>
            <span className="block text-[11px] font-medium text-muted mb-1.5">Tipo de Tampa / Estrutura</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['open', 'Aberta (Sem tampa)'],
                  ['finger', 'Tampa Encaixada'],
                  ['sliding', 'Tampa Deslizante'],
                  ['hinged', 'Articulada (Hinge)'],
                  ['living-hinge', 'Curva (Living Hinge)'],
                ] as Array<[LidType, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => update('lidType', id)}
                  className={`px-2.5 py-1.5 rounded-md border text-left transition-colors ${
                    spec.lidType === id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-subtle">
              {spec.lidType === 'hinged' &&
                'Dobradiça real a laser: pinos pivô integrados na tampa, orelhas reforçadas com furo nas laterais e trava frontal chanfrada.'}
              {spec.lidType === 'living-hinge' &&
                'Caixa curva dobrável (Living Hinge): capa flexível com fendas alternadas de alívio + laterais arredondadas e frente encaixada.'}
              {spec.lidType === 'sliding' &&
                'Canal cativo a laser: 2 trilhos inferiores encaixados em rasgos nas laterais + 2 guias superiores de travamento.'}
              {spec.lidType === 'finger' &&
                'Tampa removível com dentes nas 4 bordas e compensação de kerf.'}
              {spec.lidType === 'open' &&
                'Caixa organizadora aberta no topo com encaixes nas 4 paredes e fundo.'}
            </p>
          </div>

          {/* Dividers with Interlocking Finger Joints */}
          <div className="pt-2.5 border-t border-hairline space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">Divisórias Internas</span>
              <span className="text-[10px] text-subtle font-mono">
                {(spec.dividersX + 1) * (spec.dividersY + 1)} nichos
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-1">Divisórias X (Colunas)</span>
                <EditableNumberInput
                  ariaLabel="Divisórias X"
                  value={spec.dividersX}
                  min={0}
                  max={8}
                  integer
                  onCommit={(val) => update('dividersX', val)}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-1">Divisórias Y (Linhas)</span>
                <EditableNumberInput
                  ariaLabel="Divisórias Y"
                  value={spec.dividersY}
                  min={0}
                  max={8}
                  integer
                  onCommit={(val) => update('dividersY', val)}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-hairline surface-elevated">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--text-primary)]">
                  Dentes de encaixe nas divisórias
                </div>
                <div className="text-[10px] text-subtle leading-snug">
                  {dividerJoints
                    ? 'Gera dentes nas divisórias + rasgos exatos no fundo e paredes.'
                    : 'Divisórias retas sem rasgos no fundo/paredes.'}
                </div>
              </div>
              <ToggleSwitch
                checked={dividerJoints}
                onChange={(next) => update('dividerJoints', next)}
                ariaLabel="Dentes de encaixe nas divisórias"
              />
            </div>
          </div>

          {/* Visual Joints Selector (Flex Tabs, Fingers, Chamfered, T-Slot) */}
          <div className="pt-2.5 border-t border-hairline space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">Encaixes (Joints)</span>
              <span className="text-[10px] font-mono text-subtle">
                {selectedJointMeta.label}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {JOINT_CARDS.map((card) => {
                const active = jointStyle === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => update('jointStyle', card.id)}
                    className={`group flex flex-col p-1.5 rounded-lg border text-left transition-all ${
                      active
                        ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/35'
                        : 'border-hairline surface-elevated hover:border-zinc-500/70'
                    }`}
                  >
                    <div className="relative w-full">
                      <JointPreviewSvg style={card.id} />
                      {card.tag && (
                        <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-black/75 text-amber-300 border border-amber-400/30">
                          {card.tag}
                        </span>
                      )}
                    </div>
                    <span
                      className={`mt-1.5 text-center text-[11px] font-medium ${
                        active ? 'text-[var(--text-primary)]' : 'text-muted group-hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {card.label}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] leading-relaxed text-subtle">{selectedJointMeta.desc}</p>
          </div>

          {/* Fit Slider + Auto Tab Width + Auto Kerf (matching reference layout) */}
          <div className="pt-2.5 border-t border-hairline space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted">Aperto (Fit)</span>
                  <button
                    type="button"
                    onClick={() => updateFitStrength(0)}
                    title="Voltar para o aperto padrão"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-hairline surface-elevated text-[10px] text-muted hover:text-[var(--text-primary)] transition-colors"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Padrão
                  </button>
                </div>
                <span className="px-2 py-0.5 rounded border border-hairline surface-elevated text-[11px] font-medium text-[var(--text-primary)]">
                  {getFitLabel(fitStrength)}
                </span>
              </div>

              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={fitStrength}
                onChange={(e) => updateFitStrength(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
                aria-label="Aperto do encaixe"
              />
              <div className="flex items-center justify-between text-[10px] text-subtle">
                <span>Folgado (+0,22)</span>
                <span>Folga Leve (+0,10)</span>
                <span>Firme (+0,05)</span>
              </div>
            </div>

            {/* Auto tab width toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-medium text-[var(--text-primary)]">
                    Largura auto. do dente
                  </span>
                  <span className="ml-1.5 text-[10px] font-mono text-subtle">
                    ({effectiveFingerWidth} mm)
                  </span>
                </div>
                <ToggleSwitch
                  checked={autoTabWidth}
                  onChange={(next) => update('autoTabWidth', next)}
                  ariaLabel="Largura automática do dente"
                />
              </div>

              {!autoTabWidth && (
                <div className="flex items-center justify-between gap-2 pl-2 border-l-2 border-hairline">
                  <span className="text-[10px] text-subtle">Largura manual do dente (mm)</span>
                  <EditableNumberInput
                    ariaLabel="Largura do dente em mm"
                    value={spec.fingerWidthMm}
                    min={4}
                    max={40}
                    onCommit={(val) => update('fingerWidthMm', val)}
                    className="w-20 px-2 py-1 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs text-right focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              )}
            </div>

            {/* Auto kerf toggle */}
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-medium text-[var(--text-primary)]">
                  Kerf automático
                </span>
                <span className="ml-1.5 text-[10px] font-mono text-subtle">
                  ({material.kerfMm.toFixed(2)} mm)
                </span>
              </div>
              <ToggleSwitch
                checked={spec.kerfCompensation}
                onChange={(next) => update('kerfCompensation', next)}
                ariaLabel="Compensação de kerf automática"
              />
            </div>

            {/* Cross-Section Kerf & Material Preview */}
            <div className="p-2.5 rounded-lg border border-hairline surface-elevated">
              <div className="flex items-center justify-between text-[10px] text-muted mb-1.5">
                <span className="flex items-center gap-1">
                  <Ruler className="w-3 h-3" /> Corte Transversal da Junta
                </span>
                <span className="font-mono tabular-nums">Espessura {material.thicknessMm.toFixed(1)} mm</span>
              </div>
              <svg viewBox="0 0 220 56" className="w-full h-14">
                <rect x="8" y="18" width="90" height="24" fill={material.colorHex} opacity="0.75" stroke={material.edgeBurnHex} strokeWidth="1" />
                <rect x={102 + Math.max(0, material.kerfMm * 18)} y="18" width="104" height="24" fill={material.colorHex} opacity="0.75" stroke={material.edgeBurnHex} strokeWidth="1" />
                <line x1="100" y1="2" x2="100" y2="48" stroke="#38bdf8" strokeWidth={Math.max(1.5, material.kerfMm * 14)} opacity="0.85" />
                <polygon points="94,2 106,2 101,18 99,18" fill="#38bdf8" opacity="0.35" />
                <text x="114" y="12" fill="currentColor" fontSize="8.5" fontFamily="JetBrains Mono, monospace" opacity="0.85">
                  Kerf {material.kerfMm.toFixed(2)} mm · Spot {machine.spotSizeMm} mm
                </text>
                <text x="10" y="53" fill="currentColor" fontSize="7.8" fontFamily="JetBrains Mono, monospace" opacity="0.8">
                  Furo: {programmedSlotMm.toFixed(2)}mm (≥{t.toFixed(1)}mm · +{effectiveFit.toFixed(2)}mm) · Dente: {tabW.toFixed(2)}→{slotW.toFixed(2)}mm
                </text>
              </svg>
            </div>
          </div>

          {/* Engraved Label & Spacing */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline">
            <div className="col-span-2">
              <span className="block text-[10px] text-subtle mb-1">Texto Gravado na Frente</span>
              <input
                type="text"
                maxLength={24}
                value={spec.engraveLabel}
                onChange={(e) => update('engraveLabel', e.target.value)}
                placeholder="Ex: OFICINA 20W"
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <span className="block text-[10px] text-subtle mb-1">Espaço (mm)</span>
              <EditableNumberInput
                ariaLabel="Espaçamento entre peças em mm"
                value={spec.partSpacingMm}
                min={1}
                max={30}
                onCommit={(val) => update('partSpacingMm', val)}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        </div>
      ) : subMode === 'tray' ? (
        /* Decorative Cutout-Text Tray Studio */
        <div className="p-3.5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-xs flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                Bandeja com Texto Recortado
              </h3>
              <p className="text-[10.5px] text-muted mt-0.5 leading-snug">
                5 peças encaixáveis em {material.name} ({material.thicknessMm} mm) com letras soldadas sem peças soltas.
              </p>
            </div>
            {trayGenerating && (
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0 mt-0.5" />
            )}
          </div>

          {/* 1-Click Occasion / Text Presets */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium text-muted">Temas & Frases Prontas</span>
              <button
                type="button"
                onClick={() => onChangeTraySpec({ ...DEFAULT_DECORATIVE_TRAY_SPEC })}
                className="text-[10px] text-subtle hover:text-[var(--text-primary)] flex items-center gap-1"
                title="Restaurar modelo padrão"
              >
                <RotateCcw className="w-3 h-3" />
                Padrão
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {DECORATIVE_TRAY_TEXT_PRESETS.map((preset) => {
                const active =
                  traySpec.frontText.trim().toLowerCase() === preset.frontText.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateTray({
                        frontText: preset.frontText,
                        ornament: preset.ornament,
                        fontFamily: preset.fontFamily,
                        fontWeight: preset.fontWeight,
                        strokeBoostMm: preset.strokeBoostMm,
                      })
                    }
                    className={`px-2 py-1 rounded-md border text-[10.5px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Front Text Input & Font */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div>
              <label className="block text-[11px] font-medium text-muted mb-1">
                Texto Frontal Customizado
              </label>
              <input
                type="text"
                maxLength={32}
                value={traySpec.frontText}
                onChange={(e) => updateTray({ frontText: e.target.value })}
                placeholder="Ex: Te Amo, Feliz Natal, Parabéns..."
                className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs font-medium focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-medium text-muted mb-1">
                Tipografia do Recorte
              </label>
              <select
                value={traySpec.fontFamily}
                onChange={(e) => {
                  const chosen = DECORATIVE_TRAY_FONTS.find((f) => f.family === e.target.value);
                  updateTray({
                    fontFamily: e.target.value,
                    fontWeight: chosen?.weight ?? 400,
                    strokeBoostMm: chosen?.recommendedStrokeMm ?? traySpec.strokeBoostMm,
                  });
                }}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated text-xs focus:outline-none focus:border-[var(--accent)]"
              >
                {DECORATIVE_TRAY_FONTS.map((f) => (
                  <option key={f.family} value={f.family}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Decorative Flanking Ornaments */}
            <div>
              <span className="block text-[10.5px] font-medium text-muted mb-1">
                Ornamentos Laterais na Frente
              </span>
              <div className="grid grid-cols-3 gap-1">
                {DECORATIVE_TRAY_ORNAMENT_OPTIONS.map((opt) => {
                  const active = traySpec.ornament === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      onClick={() => updateTray({ ornament: opt.id as DecorativeTrayOrnament })}
                      className={`py-1.5 px-1.5 rounded-md border text-[10.5px] font-medium transition-colors truncate ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sizes & Proportions */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted flex items-center gap-1">
                <Ruler className="w-3.5 h-3.5" />
                Tamanhos & Proporções
              </span>
              <span className="text-[10px] font-mono text-subtle tabular-nums">
                Frente H: {Math.round(traySpec.sideHeightMm + traySpec.frontTextExtraHeightMm)} mm
              </span>
            </div>

            {/* Quick Size / Proportion Presets */}
            <div className="grid grid-cols-2 gap-1.5">
              {DECORATIVE_TRAY_SIZE_PRESETS.map((sz) => {
                const active =
                  Math.round(traySpec.widthMm) === sz.widthMm &&
                  Math.round(traySpec.depthMm) === sz.depthMm &&
                  Math.round(traySpec.sideHeightMm) === sz.sideHeightMm;
                return (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() =>
                      updateTray({
                        widthMm: sz.widthMm,
                        depthMm: sz.depthMm,
                        sideHeightMm: sz.sideHeightMm,
                        frontTextExtraHeightMm: sz.frontTextExtraHeightMm,
                        bottomRailHeightMm: sz.bottomRailHeightMm,
                      })
                    }
                    className={`p-1.5 rounded-md border text-left transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-hairline surface-elevated hover:border-[var(--text-muted)]'
                    }`}
                  >
                    <div
                      className={`text-[11px] font-medium ${
                        active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {sz.label}
                    </div>
                    <div className="text-[9.5px] font-mono text-subtle tabular-nums">
                      {sz.subtitle} mm
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Proportional Quick Resizer */}
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] text-subtle">Escala proporcional:</span>
              <div className="flex gap-1">
                {[
                  { label: '-15%', factor: 0.85 },
                  { label: '-10%', factor: 0.9 },
                  { label: '+10%', factor: 1.1 },
                  { label: '+20%', factor: 1.2 },
                ].map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => applyTrayProportionScale(s.factor)}
                    className="px-1.5 py-0.5 rounded border border-hairline surface-elevated text-[10px] font-mono text-muted hover:text-[var(--text-primary)] hover:border-[var(--accent)]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exact Manual Dimensions (W, D, Side H) */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Largura (X)</span>
                <EditableNumberInput
                  ariaLabel="Largura da bandeja em mm"
                  value={traySpec.widthMm}
                  min={120}
                  max={600}
                  step={5}
                  integer
                  onCommit={(val) => updateTray({ widthMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Profund. (Y)</span>
                <EditableNumberInput
                  ariaLabel="Profundidade da bandeja em mm"
                  value={traySpec.depthMm}
                  min={80}
                  max={450}
                  step={5}
                  integer
                  onCommit={(val) => updateTray({ depthMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Altura Lat. (Z)</span>
                <EditableNumberInput
                  ariaLabel="Altura das laterais em mm"
                  value={traySpec.sideHeightMm}
                  min={34}
                  max={150}
                  step={2}
                  integer
                  onCommit={(val) => updateTray({ sideHeightMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* Front Text Relief Height, Bottom Rail & Stroke Reinforcement */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Relevo Texto (+mm)</span>
                <EditableNumberInput
                  ariaLabel="Altura extra do texto frontal em mm"
                  value={traySpec.frontTextExtraHeightMm}
                  min={0}
                  max={45}
                  step={2}
                  integer
                  onCommit={(val) => updateTray({ frontTextExtraHeightMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Barra Base (mm)</span>
                <EditableNumberInput
                  ariaLabel="Altura da barra inferior frontal em mm"
                  value={traySpec.bottomRailHeightMm}
                  min={11}
                  max={32}
                  step={1}
                  integer
                  onCommit={(val) => updateTray({ bottomRailHeightMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10.5px] text-muted">Reforço da Espessura das Letras</span>
                <span className="font-mono text-[10.5px] text-[var(--accent)] tabular-nums">
                  +{traySpec.strokeBoostMm.toFixed(2)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={2.0}
                step={0.05}
                value={traySpec.strokeBoostMm}
                onChange={(e) => updateTray({ strokeBoostMm: Number(e.target.value) })}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] text-subtle">
                <span>Fina (delicada)</span>
                <span>Média (MDF 3mm)</span>
                <span>Extra resistente</span>
              </div>
            </div>
          </div>

          {/* Handles & Joinery Fit */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">Alças Vazadas nas Laterais</span>
              <ToggleSwitch
                checked={traySpec.includeSideHandles}
                onChange={(checked) => updateTray({ includeSideHandles: checked })}
                ariaLabel="Incluir alças vazadas nas laterais"
              />
            </div>

            {traySpec.includeSideHandles && (
              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] text-subtle">Abertura da Alça</span>
                  <span className="text-[10px] font-mono tabular-nums text-muted">
                    {Math.round((traySpec.handleWidthPct || 0.42) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.28}
                  max={0.62}
                  step={0.02}
                  value={traySpec.handleWidthPct}
                  onChange={(e) => updateTray({ handleWidthPct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">Compensação de Kerf ({material.kerfMm.toFixed(2)} mm)</span>
              <ToggleSwitch
                checked={traySpec.kerfCompensation}
                onChange={(checked) => updateTray({ kerfCompensation: checked })}
                ariaLabel="Compensação de kerf na bandeja"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[10.5px] text-muted mb-1">
                <span>Folga dos Furos/Encaixes</span>
                <span className="font-mono text-[10px] text-emerald-400">
                  Furo {computeSafeSlotWidthMm(t, getClearanceOffset(traySpec.fitMode)).toFixed(2)} mm (≥ {t.toFixed(1)} mm)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'press', label: 'Firme (+0,05)' },
                    { id: 'glue', label: 'Leve (+0,10)' },
                    { id: 'slip', label: 'Folgado (+0,20)' },
                  ] as Array<{ id: FitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => updateTray({ fitMode: mode.id })}
                    className={`py-1 px-1.5 rounded border text-[10px] font-medium transition-colors ${
                      traySpec.fitMode === mode.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : subMode === 'model' ? (
        /* Parametric Model Configurator for the 6 new laser-cut models */
        <div className="p-3.5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-xs flex items-center gap-1.5">
                <ModelGlyph entryKey={`model:${modelSpec.modelId}`} active />
                {activeCatalogMeta.title}
              </h3>
              <p className="text-[10.5px] text-muted mt-0.5 leading-snug">
                {activeCatalogMeta.description} ({activeCatalogMeta.partsBadge} em{' '}
                {material.name} {material.thicknessMm} mm).
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeModelSpec(getDefaultModelSpec(modelSpec.modelId))}
              className="text-[10px] text-subtle hover:text-[var(--text-primary)] flex items-center gap-1 shrink-0 mt-0.5"
              title="Restaurar medidas padrão deste modelo"
            >
              <RotateCcw className="w-3 h-3" />
              Padrão
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-muted mb-1">Nome do Projeto</label>
            <input
              type="text"
              value={modelSpec.name}
              onChange={(e) => updateModel({ name: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Dimensions & Quick Proportional Scaling */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted flex items-center gap-1">
                <Ruler className="w-3.5 h-3.5" />
                Dimensões (mm)
              </span>
              <div className="flex gap-1">
                {[
                  { label: '-15%', factor: 0.85 },
                  { label: '-10%', factor: 0.9 },
                  { label: '+10%', factor: 1.1 },
                  { label: '+20%', factor: 1.2 },
                ].map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => applyModelProportionScale(s.factor)}
                    className="px-1.5 py-0.5 rounded border border-hairline surface-elevated text-[10px] font-mono text-muted hover:text-[var(--text-primary)] hover:border-[var(--accent)]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {modelSpec.modelId === 'table-lamp' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Lado Quadrado (X/Y)</span>
                  <EditableNumberInput
                    ariaLabel="Largura da luminária em mm"
                    value={modelSpec.widthMm}
                    min={88}
                    max={175}
                    step={5}
                    integer
                    onCommit={(val) => updateModel({ widthMm: val, depthMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Altura (Z)</span>
                  <EditableNumberInput
                    ariaLabel="Altura da luminária em mm"
                    value={modelSpec.heightMm}
                    min={130}
                    max={265}
                    step={5}
                    integer
                    onCommit={(val) => updateModel({ heightMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Largura (X)</span>
                  <EditableNumberInput
                    ariaLabel="Largura do modelo em mm"
                    value={modelSpec.widthMm}
                    min={70}
                    max={340}
                    step={5}
                    integer
                    onCommit={(val) => updateModel({ widthMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Profund. (Y)</span>
                  <EditableNumberInput
                    ariaLabel="Profundidade do modelo em mm"
                    value={modelSpec.depthMm}
                    min={40}
                    max={modelSpec.modelId === 'laptop-stand' ? 280 : 240}
                    step={5}
                    integer
                    onCommit={(val) => updateModel({ depthMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-subtle mb-0.5">Altura (Z)</span>
                  <EditableNumberInput
                    ariaLabel="Altura do modelo em mm"
                    value={modelSpec.heightMm}
                    min={
                      modelSpec.modelId === 'wine-bottle-carrier'
                        ? 255
                        : modelSpec.modelId === 'coaster-set'
                          ? 38
                          : modelSpec.modelId === 'drawer-organizer'
                            ? 66
                            : 85
                    }
                    max={modelSpec.modelId === 'wine-bottle-carrier' ? 390 : 310}
                    step={5}
                    integer
                    onCommit={(val) => updateModel({ heightMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Model-Specific Parametric Controls */}
          <div className="space-y-3 pt-2 border-t border-hairline">
            <span className="block text-[11px] font-medium text-muted">
              Personalização do Modelo
            </span>

            {modelSpec.modelId === 'phone-stand' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] text-muted">Ângulo de Inclinação</span>
                    <span className="font-mono text-[10.5px] text-[var(--accent)] tabular-nums">
                      {modelSpec.tiltAngleDeg}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={55}
                    max={76}
                    step={1}
                    value={modelSpec.tiltAngleDeg}
                    onChange={(e) => updateModel({ tiltAngleDeg: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] cursor-pointer"
                  />
                  <div className="flex justify-between text-[9.5px] text-subtle">
                    <span>55° (Mais inclinado)</span>
                    <span>65° (Ideal)</span>
                    <span>76° (Mais vertical)</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">Recorte Passagem de Cabo USB</span>
                  <ToggleSwitch
                    checked={modelSpec.cableSlot}
                    onChange={(checked) => updateModel({ cableSlot: checked })}
                    ariaLabel="Recorte passagem de cabo"
                  />
                </div>
              </>
            )}

            {modelSpec.modelId === 'headphone-stand' && (
              <div>
                <span className="block text-[10.5px] text-muted mb-1">
                  Largura do Apoio do Arco (mm)
                </span>
                <EditableNumberInput
                  ariaLabel="Largura do apoio superior"
                  value={modelSpec.frontHeightMm}
                  min={44}
                  max={82}
                  step={2}
                  integer
                  onCommit={(val) => updateModel({ frontHeightMm: val })}
                  className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}

            {modelSpec.modelId === 'desk-organizer' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Número de Compartimentos
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => updateModel({ compartments: n })}
                        className={`py-1.5 rounded border text-[11px] font-medium transition-colors ${
                          modelSpec.compartments === n
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {n} nichos
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Altura da Parede Frontal (mm)
                  </span>
                  <EditableNumberInput
                    ariaLabel="Altura frontal do organizador"
                    value={modelSpec.frontHeightMm}
                    min={36}
                    max={Math.max(40, modelSpec.heightMm - 22)}
                    step={2}
                    integer
                    onCommit={(val) => updateModel({ frontHeightMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </>
            )}

            {modelSpec.modelId === 'table-lamp' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Padrão Vazado de Luz (4 Faces)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LAMP_PATTERN_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateModel({ lampPattern: opt.id as LampPatternStyle })}
                        className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                          modelSpec.lampPattern === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] text-muted">Furo do Soquete na Base (mm)</span>
                    <div className="flex gap-1">
                      {[
                        { label: 'LED Ø28', val: 28 },
                        { label: 'E27 Ø38', val: 38 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => updateModel({ socketDiameterMm: p.val })}
                          className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono ${
                            modelSpec.socketDiameterMm === p.val
                              ? 'border-[var(--accent)] text-[var(--accent)]'
                              : 'border-hairline text-subtle hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <EditableNumberInput
                    ariaLabel="Diâmetro do furo do soquete"
                    value={modelSpec.socketDiameterMm}
                    min={24}
                    max={60}
                    step={1}
                    integer
                    onCommit={(val) => updateModel({ socketDiameterMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">Furo Traseiro p/ Fio Elétrico</span>
                  <ToggleSwitch
                    checked={modelSpec.cableSlot}
                    onChange={(checked) => updateModel({ cableSlot: checked })}
                    ariaLabel="Furo traseiro para cabo elétrico"
                  />
                </div>
              </>
            )}

            {modelSpec.modelId === 'key-holder' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Quantidade de Ganchos Inferiores
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {[4, 5, 6, 7].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => updateModel({ hookCount: n })}
                        className={`py-1.5 rounded border text-[11px] font-mono font-medium transition-colors ${
                          modelSpec.hookCount === n
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Altura do Bolso Porta-Cartas (mm)
                  </span>
                  <EditableNumberInput
                    ariaLabel="Altura do bolso porta-cartas"
                    value={modelSpec.frontHeightMm}
                    min={52}
                    max={Math.max(60, Math.round(modelSpec.heightMm * 0.55))}
                    step={2}
                    integer
                    onCommit={(val) => updateModel({ frontHeightMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </>
            )}

            {modelSpec.modelId === 'coffee-dispenser' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Formato das Cápsulas / Sachês
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {(Object.entries(COFFEE_POD_PRESETS) as Array<
                      [
                        CoffeePodKind,
                        { label: string; colWidthMm: number; depthMm: number; pickupHeightMm: number },
                      ]
                    >).map(([podId, preset]) => (
                      <button
                        key={podId}
                        type="button"
                        onClick={() => {
                          const cols = modelSpec.compartments || 3;
                          const nextW = Math.max(120, Math.min(280, cols * preset.colWidthMm + 28));
                          updateModel({
                            coffeePodKind: podId,
                            widthMm: nextW,
                            depthMm: preset.depthMm + 8,
                          });
                        }}
                        className={`py-1.5 px-2.5 rounded border text-left transition-colors flex items-center justify-between ${
                          modelSpec.coffeePodKind === podId
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="text-[11px] font-medium">{preset.label}</span>
                        <span className="text-[9.5px] font-mono opacity-80">
                          {preset.colWidthMm}mm / col
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Colunas de Armazenamento
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          const preset = COFFEE_POD_PRESETS[modelSpec.coffeePodKind];
                          const nextW = Math.max(120, Math.min(280, n * preset.colWidthMm + 28));
                          updateModel({ compartments: n, widthMm: nextW });
                        }}
                        className={`py-1.5 rounded border text-[11px] font-medium transition-colors ${
                          modelSpec.compartments === n
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {n} colunas
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {modelSpec.modelId === 'wine-bottle-carrier' && (() => {
              const tMat = Math.max(1.5, material.thicknessMm);
              const insetMm = Math.max(4.5, tMat * 1.45);
              const innerW = Math.max(0, Math.round(modelSpec.widthMm - 2 * insetMm - 2 * tMat));
              const innerD = Math.max(0, Math.round(modelSpec.depthMm - 2 * tMat));
              return (
                <>
                  <div>
                    <span className="block text-[10.5px] text-muted mb-1">
                      Tipo de Garrafa (Preset Rápido)
                    </span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {[
                        { label: 'Vinho 750ml Padrão', w: 112, d: 104, h: 355, fh: 72, info: 'Ø até 92mm' },
                        { label: 'Espumante / Champagne', w: 120, d: 112, h: 365, fh: 78, info: 'Ø até 100mm' },
                        { label: 'Garrafa Compacta / Azeite', w: 98, d: 92, h: 295, fh: 64, info: 'Ø até 80mm' },
                      ].map((preset) => {
                        const active =
                          modelSpec.widthMm === preset.w &&
                          modelSpec.depthMm === preset.d &&
                          modelSpec.heightMm === preset.h;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              updateModel({
                                widthMm: preset.w,
                                depthMm: preset.d,
                                heightMm: preset.h,
                                frontHeightMm: preset.fh,
                              })
                            }
                            className={`py-1.5 px-2.5 rounded border text-left transition-colors flex items-center justify-between ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="text-[11px] font-medium">{preset.label}</span>
                            <span className="text-[9.5px] font-mono opacity-80">{preset.info}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[10.5px] text-muted mb-1">
                      Padrão Vazado Decorativo
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {LAMP_PATTERN_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateModel({ lampPattern: opt.id as LampPatternStyle })}
                          className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                            modelSpec.lampPattern === opt.id
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[10.5px] text-muted mb-1">
                      Altura das Laterais do Berço (mm)
                    </span>
                    <EditableNumberInput
                      ariaLabel="Altura das laterais do berço"
                      value={modelSpec.frontHeightMm}
                      min={54}
                      max={Math.min(125, Math.round(modelSpec.heightMm * 0.34))}
                      step={2}
                      integer
                      onCommit={(val) => updateModel({ frontHeightMm: val })}
                      className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div className="px-2.5 py-2 rounded-md border border-hairline surface-elevated text-[10.5px] text-muted flex items-center justify-between">
                    <span>Vão interno livre p/ garrafa</span>
                    <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                      {innerW} × {innerD} mm
                    </span>
                  </div>
                </>
              );
            })()}

            {modelSpec.modelId === 'laptop-stand' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Tamanho do Notebook (Preset Rápido)
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {[
                      { label: 'Notebook 13–14"', w: 235, d: 230, h: 130, ang: 22, info: '235×230mm' },
                      { label: 'Notebook 15–16"', w: 270, d: 255, h: 145, ang: 24, info: '270×255mm' },
                      { label: 'MacBook / Tablet Pro', w: 200, d: 195, h: 112, ang: 20, info: '200×195mm' },
                    ].map((preset) => {
                      const active =
                        modelSpec.widthMm === preset.w &&
                        modelSpec.depthMm === preset.d &&
                        modelSpec.heightMm === preset.h;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            updateModel({
                              widthMm: preset.w,
                              depthMm: preset.d,
                              heightMm: preset.h,
                              tiltAngleDeg: preset.ang,
                            })
                          }
                          className={`py-1.5 px-2.5 rounded border text-left transition-colors flex items-center justify-between ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="text-[11px] font-medium">{preset.label}</span>
                          <span className="text-[9.5px] font-mono opacity-80">{preset.info}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] text-muted">Ângulo de Elevação</span>
                    <span className="font-mono text-[10.5px] text-[var(--accent)] tabular-nums">
                      {modelSpec.tiltAngleDeg}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={32}
                    step={1}
                    value={Math.max(14, Math.min(32, modelSpec.tiltAngleDeg))}
                    onChange={(e) => updateModel({ tiltAngleDeg: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] cursor-pointer"
                  />
                  <div className="flex justify-between text-[9.5px] text-subtle">
                    <span>14° (Baixo)</span>
                    <span>22° (Ergonômico)</span>
                    <span>32° (Alto)</span>
                  </div>
                </div>
              </>
            )}

            {modelSpec.modelId === 'coaster-set' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Quantidade de Porta-Copos
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[4, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => updateModel({ compartments: n })}
                        className={`py-1.5 rounded border text-[11px] font-medium transition-colors ${
                          (modelSpec.compartments >= 6 ? 6 : 4) === n
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {n} porta-copos
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Formato dos Porta-Copos
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'hexagon', label: 'Hexagonal' },
                      { id: 'circle', label: 'Redondo' },
                      { id: 'rounded-square', label: 'Quadrado' },
                    ] as const).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => updateModel({ coasterShape: s.id })}
                        className={`py-1.5 px-1 rounded border text-[10.5px] font-medium transition-colors ${
                          (modelSpec.coasterShape ?? 'hexagon') === s.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Desenho Gravado (sem vazado)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LAMP_PATTERN_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateModel({ lampPattern: opt.id as LampPatternStyle })}
                        className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                          modelSpec.lampPattern === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {modelSpec.modelId === 'photo-frame' && (
              <>
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Tamanho da Foto (Preset Rápido)
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {[
                      { label: '10×15 cm', w: 146, h: 196, info: 'Clássico' },
                      { label: '13×18 cm', w: 176, h: 226, info: 'Mesa' },
                      { label: '15×21 cm (A5)', w: 196, h: 256, info: 'Destaque' },
                    ].map((preset) => {
                      const isLand = modelSpec.frameOrientation === 'landscape';
                      const pw = isLand ? preset.h : preset.w;
                      const ph = isLand ? preset.w : preset.h;
                      const active = modelSpec.widthMm === pw && modelSpec.heightMm === ph;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => updateModel({ widthMm: pw, heightMm: ph })}
                          className={`py-1.5 px-2.5 rounded border text-left transition-colors flex items-center justify-between ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="text-[11px] font-medium">{preset.label}</span>
                          <span className="text-[9.5px] font-mono opacity-80">{preset.info}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] text-muted mb-1">Orientação</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'portrait', label: 'Retrato' },
                      { id: 'landscape', label: 'Paisagem' },
                    ] as const).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          const minDim = Math.min(modelSpec.widthMm, modelSpec.heightMm);
                          const maxDim = Math.max(modelSpec.widthMm, modelSpec.heightMm);
                          updateModel({
                            frameOrientation: o.id,
                            widthMm: o.id === 'landscape' ? maxDim : minDim,
                            heightMm: o.id === 'landscape' ? minDim : maxDim,
                          });
                        }}
                        className={`py-1.5 rounded border text-[11px] font-medium transition-colors ${
                          (modelSpec.frameOrientation ?? 'portrait') === o.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] text-muted mb-1">
                    Largura da Moldura (mm)
                  </span>
                  <EditableNumberInput
                    ariaLabel="Largura da moldura do porta-retrato"
                    value={modelSpec.frontHeightMm}
                    min={16}
                    max={36}
                    step={2}
                    integer
                    onCommit={(val) => updateModel({ frontHeightMm: val })}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </>
            )}

            {modelSpec.modelId === 'drawer-organizer' && (() => {
              const tMat = Math.max(1.5, Math.min(12, material.thicknessMm));
              const shellPad = Math.max(6, tMat * 1.15);
              const cavityW = modelSpec.widthMm - 2 * shellPad - 2 * tMat;
              const cavityD = modelSpec.depthMm - shellPad - tMat;
              const cavityH = modelSpec.heightMm - 2 * tMat;
              const dW = Math.max(0, Math.round(cavityW - 3.2 - 2 * Math.max(5.5, tMat * 1.1) - 2 * tMat));
              const dD = Math.max(0, Math.round(cavityD - 2.2 - 2 * Math.max(5.5, tMat * 1.1) - 2 * tMat));
              const dH = Math.max(0, Math.round(cavityH - 2.6 - tMat));
              return (
                <>
                  <div>
                    <span className="block text-[10.5px] text-muted mb-1">
                      Tamanho da Caixa (Preset Rápido)
                    </span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {[
                        { label: 'Compacta', w: 132, d: 118, h: 78, info: '132×118×78mm' },
                        { label: 'Escritório', w: 165, d: 145, h: 92, info: '165×145×92mm' },
                        { label: 'Grande', w: 220, d: 185, h: 112, info: '220×185×112mm' },
                      ].map((preset) => {
                        const active =
                          modelSpec.widthMm === preset.w &&
                          modelSpec.depthMm === preset.d &&
                          modelSpec.heightMm === preset.h;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              updateModel({ widthMm: preset.w, depthMm: preset.d, heightMm: preset.h })
                            }
                            className={`py-1.5 px-2.5 rounded border text-left transition-colors flex items-center justify-between ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="text-[11px] font-medium">{preset.label}</span>
                            <span className="text-[9.5px] font-mono opacity-80">{preset.info}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="px-2.5 py-2 rounded-md border border-hairline surface-elevated text-[10.5px] text-muted space-y-1">
                    <div className="flex items-center justify-between">
                      <span>Vão interno útil da gaveta</span>
                      <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                        {dW}×{dD}×{dH} mm
                      </span>
                    </div>
                    <div className="text-[10px] text-subtle leading-snug">
                      Use o botão <strong className="text-[var(--text-primary)]">Abrir Tampa</strong> no 3D para deslizar a gaveta.
                    </div>
                  </div>
                </>
              );
            })()}

            {/* Extended catalog models: openwork style & quick compartments selector */}
            {isExtendedModelId(modelSpec.modelId) && (
              <div className="space-y-2.5 pt-1">
                <div>
                  <span className="block text-[10.5px] text-muted mb-1">Estilo de Vazado Decorativo</span>
                  <div className="grid grid-cols-3 gap-1">
                    {EXTENDED_MODEL_OPENWORK_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateModel({ lampPattern: opt.id })}
                        className={`py-1 px-1.5 rounded border text-[10px] font-medium transition-colors ${
                          modelSpec.lampPattern === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/caddy|organizer|rack|dock|chest|station|tray/.test(modelSpec.modelId) && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-muted">Compartimentos / Divisões</span>
                    <EditableNumberInput
                      ariaLabel="Compartimentos do modelo"
                      value={modelSpec.compartments}
                      min={2}
                      max={4}
                      integer
                      onCommit={(val) => updateModel({ compartments: val })}
                      className="w-20 px-2 py-1 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs text-right focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Engraved text field for all models except lamp */}
            {modelSpec.modelId !== 'table-lamp' && (
              <div>
                <label className="block text-[10.5px] text-muted mb-1">
                  Texto Gravado a Laser (opcional)
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={modelSpec.engraveText}
                  onChange={(e) => updateModel({ engraveText: e.target.value })}
                  placeholder="Deixe vazio para não gravar"
                  className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated font-mono text-xs focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}
          </div>

          {/* Joinery Fit, Kerf & Part Spacing */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted">
                Compensação de Kerf ({material.kerfMm.toFixed(2)} mm)
              </span>
              <ToggleSwitch
                checked={modelSpec.kerfCompensation}
                onChange={(checked) => updateModel({ kerfCompensation: checked })}
                ariaLabel="Compensação de kerf no modelo"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[10.5px] text-muted mb-1">
                <span>Folga dos Furos/Encaixes</span>
                <span className="font-mono text-[10px] text-emerald-400">
                  Furo {computeSafeSlotWidthMm(t, getClearanceOffset(modelSpec.fitMode)).toFixed(2)} mm (≥ {t.toFixed(1)} mm)
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'press', label: 'Firme (+0,05)' },
                    { id: 'glue', label: 'Leve (+0,10)' },
                    { id: 'slip', label: 'Folgado (+0,20)' },
                  ] as Array<{ id: FitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => updateModel({ fitMode: mode.id })}
                    className={`py-1 px-1.5 rounded border text-[10px] font-medium transition-colors ${
                      modelSpec.fitMode === mode.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-muted">Espaçamento entre peças (mm)</span>
              <EditableNumberInput
                ariaLabel="Espaçamento entre peças"
                value={modelSpec.partSpacingMm}
                min={2}
                max={24}
                step={1}
                integer
                onCommit={(val) => updateModel({ partSpacingMm: val })}
                className="w-20 px-2 py-1 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs text-right focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        </div>
      ) : (
        /* Calibration Wizards */
        <div className="p-3.5 space-y-4">
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-sm">Assistentes de Calibração</h3>
            <p className="text-muted leading-relaxed">
              Gere gabaritos prontos para calibrar o kerf real e a potência ideal da sua{' '}
              <strong>{machine.name}</strong> em <strong>{material.name}</strong>.
            </p>
          </div>

          <div className="p-3 rounded-lg border border-hairline space-y-2.5">
            <div className="font-medium">1. Pente Medidor de Kerf (Encaixes)</div>
            <p className="text-[11px] text-muted">
              Corta {calSpec.kerfSlots} rasgos variando de {calSpec.kerfStartMm.toFixed(2)} mm com passo de{' '}
              {calSpec.kerfStepMm.toFixed(2)} mm + espiga de teste. O rasgo mais firme indica o kerf exato.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Início (mm)</span>
                <EditableNumberInput
                  ariaLabel="Kerf inicial"
                  value={calSpec.kerfStartMm}
                  min={0.01}
                  max={0.5}
                  step={0.01}
                  onCommit={(val) => setCalSpec((s) => ({ ...s, kerfStartMm: val }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Passo (mm)</span>
                <EditableNumberInput
                  ariaLabel="Passo de kerf"
                  value={calSpec.kerfStepMm}
                  min={0.005}
                  max={0.1}
                  step={0.01}
                  onCommit={(val) => setCalSpec((s) => ({ ...s, kerfStepMm: val }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Rasgos</span>
                <EditableNumberInput
                  ariaLabel="Número de rasgos"
                  value={calSpec.kerfSlots}
                  min={4}
                  max={12}
                  integer
                  onCommit={(val) => setCalSpec((s) => ({ ...s, kerfSlots: val }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onGenerateCalibration({ ...calSpec, kind: 'kerf-comb' })}
              className="w-full py-2 px-3 rounded-md btn-accent font-medium transition-colors"
            >
              Gerar Pente de Kerf na Mesa
            </button>
          </div>

          <div className="p-3 rounded-lg border border-hairline space-y-2.5">
            <div className="font-medium">2. Grade Potência × Velocidade ({machine.laserPowerWatts}W)</div>
            <p className="text-[11px] text-muted">
              Cria matriz rotulada para descobrir a combinação ideal sem carbonização em novos lotes de chapa.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Vel. Mín / Máx (mm/min)</span>
                <div className="flex gap-1">
                  <EditableNumberInput
                    ariaLabel="Velocidade mínima"
                    value={calSpec.speedMin}
                    min={50}
                    max={6000}
                    integer
                    onCommit={(val) => setCalSpec((s) => ({ ...s, speedMin: val }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                  <EditableNumberInput
                    ariaLabel="Velocidade máxima"
                    value={calSpec.speedMax}
                    min={100}
                    max={12000}
                    integer
                    onCommit={(val) => setCalSpec((s) => ({ ...s, speedMax: val }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Potência Mín / Máx (%)</span>
                <div className="flex gap-1">
                  <EditableNumberInput
                    ariaLabel="Potência mínima"
                    value={calSpec.powerMin}
                    min={5}
                    max={100}
                    integer
                    onCommit={(val) => setCalSpec((s) => ({ ...s, powerMin: val }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                  <EditableNumberInput
                    ariaLabel="Potência máxima"
                    value={calSpec.powerMax}
                    min={10}
                    max={100}
                    integer
                    onCommit={(val) => setCalSpec((s) => ({ ...s, powerMax: val }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onGenerateCalibration({ ...calSpec, kind: 'power-speed-grid' })}
              className="w-full py-2 px-3 rounded-md border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium transition-colors"
            >
              Gerar Grade de Teste na Mesa
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
