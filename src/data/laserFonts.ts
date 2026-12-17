export type LaserFontCategory =
  | 'stencil'
  | 'script'
  | 'bold-cut'
  | 'serif'
  | 'tech'
  | 'system'
  | 'uploaded';

export interface LaserFontEntry {
  id: string;
  family: string;
  label: string;
  category: LaserFontCategory;
  source: 'curated' | 'system' | 'uploaded';
  recommendedFor: 'cut' | 'engrave' | 'both';
  description: string;
  googleSpec?: string;
}

export const LASER_FONT_CATEGORY_LABELS: Record<LaserFontCategory, string> = {
  stencil: 'Stencil (Corte Vazado)',
  script: 'Caligráfica / Placas',
  'bold-cut': 'Grossa / Letras 3D',
  serif: 'Clássica / Elegante',
  tech: 'Técnica / Moderna',
  system: 'Fontes do Computador',
  uploaded: 'Importadas (.TTF/.OTF)',
};

/**
 * Curated public open-source Google Fonts database specifically selected for laser cutting & engraving.
 * Includes stencil fonts (no floating islands for cutouts), heavy bold fonts for 3D lettering,
 * cursive scripts for plaques/gifts, and crisp serif/tech fonts for deep filled engraving.
 */
export const CURATED_LASER_FONTS: LaserFontEntry[] = [
  // STENCIL (Corte Vazado sem ilhas soltas)
  {
    id: 'curated-black-ops-one',
    family: 'Black Ops One',
    label: 'Black Ops One (Stencil Militar)',
    category: 'stencil',
    source: 'curated',
    recommendedFor: 'cut',
    description: 'Pontes reforçadas em todas as letras; ideal para corte vazado em MDF e acrílico.',
    googleSpec: 'Black+Ops+One',
  },
  {
    id: 'curated-allerta-stencil',
    family: 'Allerta Stencil',
    label: 'Allerta Stencil (Industrial Limpa)',
    category: 'stencil',
    source: 'curated',
    recommendedFor: 'cut',
    description: 'Stencil geométrica moderna com alta legibilidade em cortes vazados.',
    googleSpec: 'Allerta+Stencil',
  },
  {
    id: 'curated-stardos-stencil',
    family: 'Stardos Stencil',
    label: 'Stardos Stencil (Clássica)',
    category: 'stencil',
    source: 'curated',
    recommendedFor: 'cut',
    description: 'Stencil serifada estilo caixa de madeira vintage; mantém ilhas presas.',
    googleSpec: 'Stardos+Stencil:wght@400;700',
  },
  {
    id: 'curated-sirin-stencil',
    family: 'Sirin Stencil',
    label: 'Sirin Stencil (Decorativa)',
    category: 'stencil',
    source: 'curated',
    recommendedFor: 'cut',
    description: 'Stencil artística elegante para luminárias, caixas e fachadas vazadas.',
    googleSpec: 'Sirin+Stencil',
  },
  {
    id: 'curated-big-shoulders-stencil',
    family: 'Big Shoulders Stencil Display',
    label: 'Big Shoulders Stencil (Alta)',
    category: 'stencil',
    source: 'curated',
    recommendedFor: 'cut',
    description: 'Stencil condensada alta, ótima para placas compridas e tampas.',
    googleSpec: 'Big+Shoulders+Stencil+Display:wght@700;900',
  },

  // CALIGRÁFICAS & PLACAS / PRESENTES
  {
    id: 'curated-pacifico',
    family: 'Pacifico',
    label: 'Pacifico (Cursiva Grossa)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Traços contínuos grossos — excelente para nomes recortados ligados e gravação preenchida.',
    googleSpec: 'Pacifico',
  },
  {
    id: 'curated-lobster',
    family: 'Lobster',
    label: 'Lobster (Script Forte)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Cursiva robusta que não quebra no MDF 3mm ao recortar nomes.',
    googleSpec: 'Lobster',
  },
  {
    id: 'curated-great-vibes',
    family: 'Great Vibes',
    label: 'Great Vibes (Casamento / Luxo)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Caligrafia refinada para convites, caixas de padrinhos e topos de bolo (use traço extra p/ corte).',
    googleSpec: 'Great+Vibes',
  },
  {
    id: 'curated-dancing-script',
    family: 'Dancing Script',
    label: 'Dancing Script (Manuscrita)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Manuscrita fluida com peso variável; fica ótima preenchida em MDF e couro.',
    googleSpec: 'Dancing+Script:wght@600;700',
  },
  {
    id: 'curated-satisfy',
    family: 'Satisfy',
    label: 'Satisfy (Assinatura)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Estilo assinatura pincelada para placas decorativas e brindes.',
    googleSpec: 'Satisfy',
  },
  {
    id: 'curated-kaushan-script',
    family: 'Kaushan Script',
    label: 'Kaushan Script (Pincelada)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Traço firme estilo pincel, resistente para gravação funda e recorte.',
    googleSpec: 'Kaushan+Script',
  },
  {
    id: 'curated-sacramento',
    family: 'Sacramento',
    label: 'Sacramento (Fina Elegante)',
    category: 'script',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Monoline cursiva delicada; ideal para gravação fina ou engrossada com traço extra.',
    googleSpec: 'Sacramento',
  },

  // GROSSAS / LETRAS 3D & RECORTE
  {
    id: 'curated-anton',
    family: 'Anton',
    label: 'Anton (Ultra Bold Impacto)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Letras muito grossas e sólidas para fachadas, letreiros 3D e gravação escura.',
    googleSpec: 'Anton',
  },
  {
    id: 'curated-bebas-neue',
    family: 'Bebas Neue',
    label: 'Bebas Neue (Placas & Letreiros)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Caixa alta limpa e profissional, muito usada em placas de acrílico e MDF.',
    googleSpec: 'Bebas+Neue',
  },
  {
    id: 'curated-archivo-black',
    family: 'Archivo Black',
    label: 'Archivo Black (Pesada Sólida)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Espessura uniforme e resistente para corte recortado sem pontas frágeis.',
    googleSpec: 'Archivo+Black',
  },
  {
    id: 'curated-bungee',
    family: 'Bungee',
    label: 'Bungee (Letreiro Urbano)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Geometria maciça perfeita para placas comerciais e gravação preenchida.',
    googleSpec: 'Bungee',
  },
  {
    id: 'curated-oswald',
    family: 'Oswald',
    label: 'Oswald (Condensada Forte)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Aproveita muito bem espaços estreitos em caixas e chaveiros.',
    googleSpec: 'Oswald:wght@500;700',
  },
  {
    id: 'curated-righteous',
    family: 'Righteous',
    label: 'Righteous (Geométrica Arredondada)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Curvas suaves que cortam rápido no laser sem vibração nos cantos.',
    googleSpec: 'Righteous',
  },
  {
    id: 'curated-russo-one',
    family: 'Russo One',
    label: 'Russo One (Esportiva / Robusta)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Hastes largas e visual técnico forte para troféus e medalhas.',
    googleSpec: 'Russo+One',
  },
  {
    id: 'curated-titan-one',
    family: 'Titan One',
    label: 'Titan One (Arredondada Infantil)',
    category: 'bold-cut',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Super grossa e divertida; ótima para nomes infantis em MDF pintado.',
    googleSpec: 'Titan+One',
  },

  // CLÁSSICAS / GRAVAÇÃO ELEGANTE
  {
    id: 'curated-cinzel',
    family: 'Cinzel',
    label: 'Cinzel (Romana / Troféus)',
    category: 'serif',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Inspirada em inscrições clássicas; espetacular em madeira nobre, ardósia e acrílico.',
    googleSpec: 'Cinzel:wght@600;800',
  },
  {
    id: 'curated-playfair-display',
    family: 'Playfair Display',
    label: 'Playfair Display (Editorial)',
    category: 'serif',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Serifada sofisticada para caixas de vinho, presentes corporativos e placas.',
    googleSpec: 'Playfair+Display:ital,wght@0,700;1,700',
  },
  {
    id: 'curated-cormorant-garamond',
    family: 'Cormorant Garamond',
    label: 'Cormorant Garamond (Clássica)',
    category: 'serif',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Elegância clássica com excelente definição em gravação preenchida.',
    googleSpec: 'Cormorant+Garamond:wght@600;700',
  },
  {
    id: 'curated-libre-baskerville',
    family: 'Libre Baskerville',
    label: 'Libre Baskerville (Tradicional)',
    category: 'serif',
    source: 'curated',
    recommendedFor: 'engrave',
    description: 'Legibilidade exemplar em textos menores e placas comemorativas.',
    googleSpec: 'Libre+Baskerville:wght@700',
  },

  // TÉCNICAS & MODERNAS
  {
    id: 'curated-montserrat',
    family: 'Montserrat',
    label: 'Montserrat (Moderna Versátil)',
    category: 'tech',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Geométrica limpa, favorita para logotipos, chaveiros e sinalização.',
    googleSpec: 'Montserrat:wght@500;700;900',
  },
  {
    id: 'curated-raleway',
    family: 'Raleway',
    label: 'Raleway (Minimalista)',
    category: 'tech',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Traços elegantes e modernos para decoração e branding.',
    googleSpec: 'Raleway:wght@600;800',
  },
  {
    id: 'curated-orbitron',
    family: 'Orbitron',
    label: 'Orbitron (Futurista / Gamer)',
    category: 'tech',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Geometria sci-fi para placas LED, setups gamer e painéis CNC.',
    googleSpec: 'Orbitron:wght@600;800',
  },
  {
    id: 'curated-space-grotesk',
    family: 'Space Grotesk',
    label: 'Space Grotesk (Industrial)',
    category: 'tech',
    source: 'curated',
    recommendedFor: 'both',
    description: 'Precisa e técnica para etiquetas industriais, réguas e gabaritos.',
    googleSpec: 'Space+Grotesk:wght@600;700',
  },
];

// Standard cross-platform OS fonts available as instant fallback if browser lacks queryLocalFonts()
const FALLBACK_OS_FONTS: string[] = [
  'Arial',
  'Arial Black',
  'Impact',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Comic Sans MS',
  'Brush Script MT',
  'Copperplate',
  'Futura',
  'Helvetica',
  'Segoe UI',
];

const loadedGoogleSpecs = new Set<string>();
const CUSTOM_UPLOADED_FONTS_KEY = 'cutandgrave_uploaded_font_names_v1';

/**
 * Dynamically loads a Google Font stylesheet and waits for the browser FontFaceSet to resolve.
 */
export async function ensureFontFamilyLoaded(
  family: string,
  weight = 700,
  italic = false
): Promise<void> {
  if (!family || typeof document === 'undefined') return;

  const curated = CURATED_LASER_FONTS.find(
    (f) => f.family.toLowerCase() === family.toLowerCase()
  );

  if (curated?.googleSpec && !loadedGoogleSpecs.has(curated.googleSpec)) {
    loadedGoogleSpecs.add(curated.googleSpec);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${curated.googleSpec}&display=swap`;
    document.head.appendChild(link);
  }

  if (document.fonts && typeof document.fonts.load === 'function') {
    const stylePrefix = italic ? 'italic ' : '';
    const descriptor = `${stylePrefix}${weight} 48px "${family}"`;
    try {
      await Promise.race([
        document.fonts.load(descriptor),
        new Promise((resolve) => window.setTimeout(resolve, 1800)),
      ]);
    } catch {
      // Non-fatal: continue with system/fallback font
    }
  }
}

/**
 * Preloads the curated Google Fonts stylesheet in a single batched link so previews render in their true typeface.
 */
let curatedPreviewBatchInjected = false;
export function preloadCuratedLaserFontPreviews(): void {
  if (curatedPreviewBatchInjected || typeof document === 'undefined') return;
  curatedPreviewBatchInjected = true;
  const specs = CURATED_LASER_FONTS.map((f) => f.googleSpec).filter(Boolean) as string[];
  if (specs.length === 0) return;
  // Split into 2 compact batches to avoid overly long URLs
  const half = Math.ceil(specs.length / 2);
  const batches = [specs.slice(0, half), specs.slice(half)];
  for (const batch of batches) {
    const query = batch.map((s) => `family=${s}`).join('&');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${query}&display=swap`;
    document.head.appendChild(link);
  }
}

/**
 * Enumerates ALL fonts installed on the user's computer using the Web Local Font Access API
 * (Chrome/Edge desktop). Falls back cleanly to standard OS fonts on browsers without the API.
 */
export async function loadInstalledComputerFonts(): Promise<{
  fonts: LaserFontEntry[];
  usedLocalApi: boolean;
  message: string;
}> {
  const win = window as unknown as {
    queryLocalFonts?: () => Promise<Array<{ family: string; fullName?: string; style?: string }>>;
  };

  if (typeof win.queryLocalFonts === 'function') {
    try {
      const localList = await win.queryLocalFonts();
      const uniqueFamilies = new Set<string>();
      for (const item of localList) {
        if (item.family && item.family.trim()) {
          uniqueFamilies.add(item.family.trim());
        }
      }
      const sorted = Array.from(uniqueFamilies).sort((a, b) => a.localeCompare(b));
      if (sorted.length > 0) {
        return {
          fonts: sorted.map((family) => ({
            id: `sys-${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            family,
            label: family,
            category: 'system',
            source: 'system',
            recommendedFor: 'both',
            description: 'Fonte instalada neste computador.',
          })),
          usedLocalApi: true,
          message: `${sorted.length} fontes instaladas no seu computador carregadas com sucesso!`,
        };
      }
    } catch {
      // User denied permission or iframe policy blocked Local Font Access
    }
  }

  return {
    fonts: FALLBACK_OS_FONTS.map((family) => ({
      id: `sys-${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      family,
      label: family,
      category: 'system',
      source: 'system',
      recommendedFor: 'both',
      description: 'Fonte padrão do sistema (ou digite o nome exato / importe .TTF/.OTF).',
    })),
    usedLocalApi: false,
    message:
      'Seu navegador bloqueou a leitura automática das fontes locais. Você pode escolher da lista padrão, digitar o nome de qualquer fonte do seu PC ou importar um arquivo .TTF/.OTF.',
  };
}

/**
 * Loads a local .TTF / .OTF / .WOFF / .WOFF2 font file directly from the user's computer into the browser FontFaceSet.
 */
export async function loadLocalFontFile(file: File): Promise<LaserFontEntry> {
  const rawName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const family = (rawName || `Fonte ${Date.now()}`).slice(0, 48);
  const buffer = await file.arrayBuffer();
  const face = new FontFace(family, buffer);
  await face.load();
  document.fonts.add(face);

  try {
    const existing = JSON.parse(localStorage.getItem(CUSTOM_UPLOADED_FONTS_KEY) || '[]') as string[];
    const merged = Array.from(new Set([family, ...existing])).slice(0, 20);
    localStorage.setItem(CUSTOM_UPLOADED_FONTS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }

  return {
    id: `uploaded-${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
    family,
    label: `${family} (Arquivo Local)`,
    category: 'uploaded',
    source: 'uploaded',
    recommendedFor: 'both',
    description: `Fonte importada de ${file.name} pronta para vetorizar ou gravar.`,
  };
}
