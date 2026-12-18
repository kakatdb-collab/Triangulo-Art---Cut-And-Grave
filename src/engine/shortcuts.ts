export type ShortcutCategory = 'editing' | 'viewport' | 'tools' | 'project';

export type ShortcutActionId =
  | 'undo'
  | 'redo'
  | 'copySelected'
  | 'cutSelected'
  | 'pasteClipboard'
  | 'selectAllSheet'
  | 'duplicate'
  | 'deleteSelected'
  | 'autoFix'
  | 'repackSheets'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'
  | 'view2d'
  | 'view3d'
  | 'viewGcode'
  | 'viewSplit'
  | 'toggleLayers'
  | 'toolEdit'
  | 'toolPan'
  | 'toolMeasure'
  | 'toolLasso'
  | 'toolRect'
  | 'toolEllipse'
  | 'toolArc3pt'
  | 'toolArcCenter'
  | 'toolPen'
  | 'toolPencil'
  | 'groupSelected'
  | 'ungroupSelected'
  | 'addText'
  | 'openQrCode'
  | 'openCalibration'
  | 'openProjectInfo'
  | 'toggleLid3d'
  | 'toggleExplode3d'
  | 'saveProject'
  | 'openExport'
  | 'openLibrary'
  | 'openShortcuts';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  description: string;
  category: ShortcutCategory;
  defaultCombo: string;
  /** Optional secondary built-in alias (e.g. Ctrl+Shift+Z for redo) */
  secondaryDefaultCombo?: string;
}

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  editing: 'Edição & Histórico',
  viewport: 'Zoom & Visualização',
  tools: 'Ferramentas 2D & 3D',
  project: 'Projeto & Arquivo',
};

export const DEFAULT_SHORTCUTS: ShortcutDefinition[] = [
  // Editing & History
  {
    id: 'undo',
    label: 'Desfazer',
    description: 'Reverte a última alteração de peças, textos, padrões ou caixa',
    category: 'editing',
    defaultCombo: 'Ctrl+Z',
  },
  {
    id: 'redo',
    label: 'Refazer',
    description: 'Refaz a última ação desfeita no histórico',
    category: 'editing',
    defaultCombo: 'Ctrl+Y',
    secondaryDefaultCombo: 'Ctrl+Shift+Z',
  },
  {
    id: 'copySelected',
    label: 'Copiar Selecionado',
    description: 'Copia peças, texto ou arte selecionada para colar na mesma ou em outra chapa',
    category: 'editing',
    defaultCombo: 'Ctrl+C',
  },
  {
    id: 'cutSelected',
    label: 'Recortar Selecionado',
    description: 'Recorta peças, texto ou arte para mover de uma chapa para outra',
    category: 'editing',
    defaultCombo: 'Ctrl+X',
  },
  {
    id: 'pasteClipboard',
    label: 'Colar na Chapa Ativa',
    description: 'Cola as peças, textos ou artes copiadas/recortadas na chapa aberta',
    category: 'editing',
    defaultCombo: 'Ctrl+V',
  },
  {
    id: 'selectAllSheet',
    label: 'Selecionar Tudo na Chapa',
    description: 'Seleciona todas as peças visíveis da chapa ativa de uma vez',
    category: 'editing',
    defaultCombo: 'Ctrl+A',
  },
  {
    id: 'duplicate',
    label: 'Duplicar Selecionado',
    description: 'Duplica o texto ou a peça selecionada na chapa ativa',
    category: 'editing',
    defaultCombo: 'Ctrl+D',
  },
  {
    id: 'deleteSelected',
    label: 'Excluir Selecionado',
    description: 'Remove o texto, arte ou peça selecionada',
    category: 'editing',
    defaultCombo: 'Delete',
  },
  {
    id: 'autoFix',
    label: 'Auto-Corrigir Vetores',
    description: 'Fecha contornos abertos, cria pontes de sustentação e ajusta chapas',
    category: 'editing',
    defaultCombo: 'Ctrl+Shift+F',
  },
  {
    id: 'repackSheets',
    label: 'Reorganizar Chapas (Auto-Nesting)',
    description: 'Redistribui todas as peças automaticamente nas chapas de corte',
    category: 'editing',
    defaultCombo: 'Ctrl+Shift+R',
  },

  // Zoom & Viewport
  {
    id: 'zoomIn',
    label: 'Aproximar Zoom (+)',
    description: 'Aumenta o zoom na área de trabalho ativa (2D, 3D ou G-Code)',
    category: 'viewport',
    defaultCombo: 'Ctrl+=',
    secondaryDefaultCombo: 'Ctrl++',
  },
  {
    id: 'zoomOut',
    label: 'Afastar Zoom (-)',
    description: 'Diminui o zoom na área de trabalho ativa (2D, 3D ou G-Code)',
    category: 'viewport',
    defaultCombo: 'Ctrl+-',
  },
  {
    id: 'zoomFit',
    label: 'Enquadrar na Tela (Reset Zoom)',
    description: 'Centraliza e ajusta o zoom da chapa 2D, câmera 3D ou G-Code',
    category: 'viewport',
    defaultCombo: 'Ctrl+0',
  },
  {
    id: 'view2d',
    label: 'Vista 2D CAD',
    description: 'Alterna o viewport principal para edição 2D da chapa',
    category: 'viewport',
    defaultCombo: 'Alt+1',
  },
  {
    id: 'view3d',
    label: 'Vista 3D Montagem',
    description: 'Alterna o viewport principal para simulação 3D em tela cheia',
    category: 'viewport',
    defaultCombo: 'Alt+2',
  },
  {
    id: 'viewGcode',
    label: 'Vista Simulador G-Code',
    description: 'Alterna o viewport principal para simulação de percurso do laser',
    category: 'viewport',
    defaultCombo: 'Alt+3',
  },
  {
    id: 'viewSplit',
    label: 'Vista Dividida 2D + 3D',
    description: 'Exibe Canvas 2D e Simulador 3D lado a lado',
    category: 'viewport',
    defaultCombo: 'Alt+4',
  },
  {
    id: 'toggleLayers',
    label: 'Mostrar / Ocultar Camadas',
    description: 'Alterna a barra inferior de camadas de corte e gravação',
    category: 'viewport',
    defaultCombo: 'Alt+C',
  },

  // Tools 2D & 3D
  {
    id: 'toolEdit',
    label: 'Ferramenta Editar / Selecionar',
    description: 'Seleciona, arrasta e redimensiona peças e textos no Canvas 2D',
    category: 'tools',
    defaultCombo: 'V',
  },
  {
    id: 'toolPan',
    label: 'Ferramenta Pan (Mão)',
    description: 'Move a câmera do Canvas 2D livremente sem arrastar peças',
    category: 'tools',
    defaultCombo: 'H',
  },
  {
    id: 'toolMeasure',
    label: 'Régua / Paquímetro CAD 2D',
    description: 'Mede distâncias (mm/cm), ΔX, ΔY, ângulos e diâmetros de furos com snap inteligente',
    category: 'tools',
    defaultCombo: 'M',
  },
  {
    id: 'toolLasso',
    label: 'Ferramenta Laço Unir Vetores',
    description: 'Contorne vetores abertos no 2D para fechá-los automaticamente',
    category: 'tools',
    defaultCombo: 'L',
  },
  {
    id: 'toolRect',
    label: 'Desenhar Retângulo',
    description: 'Ativa a ferramenta Retângulo no Canvas 2D (Shift = quadrado)',
    category: 'tools',
    defaultCombo: 'R',
  },
  {
    id: 'toolEllipse',
    label: 'Desenhar Elipse / Círculo',
    description: 'Ativa a ferramenta Elipse no Canvas 2D (Shift = círculo)',
    category: 'tools',
    defaultCombo: 'E',
  },
  {
    id: 'toolArc3pt',
    label: 'Desenhar Arco de 3 Pontos',
    description: 'Cria um arco vetorial clicando em 3 pontos no Canvas 2D',
    category: 'tools',
    defaultCombo: 'A',
  },
  {
    id: 'toolArcCenter',
    label: 'Desenhar Arco de Ponto Central',
    description: 'Cria um arco vetorial a partir do centro no Canvas 2D',
    category: 'tools',
    defaultCombo: 'Alt+A',
  },
  {
    id: 'toolPen',
    label: 'Caneta Vetorial (Polilinha)',
    description: 'Desenha linhas e polígonos precisos ponto a ponto',
    category: 'tools',
    defaultCombo: 'P',
  },
  {
    id: 'toolPencil',
    label: 'Lápis à Mão Livre',
    description: 'Desenho livre com suavização automática de curvas',
    category: 'tools',
    defaultCombo: 'Shift+P',
  },
  {
    id: 'groupSelected',
    label: 'Agrupar Objetos',
    description: 'Agrupa os objetos selecionados para mover juntos',
    category: 'editing',
    defaultCombo: 'Ctrl+G',
  },
  {
    id: 'ungroupSelected',
    label: 'Desagrupar Objetos',
    description: 'Separa um grupo de objetos selecionados',
    category: 'editing',
    defaultCombo: 'Ctrl+Shift+G',
  },
  {
    id: 'addText',
    label: 'Adicionar Texto na Chapa',
    description: 'Insere um novo elemento de texto editável na peça ou chapa ativa',
    category: 'tools',
    defaultCombo: 'T',
  },
  {
    id: 'openQrCode',
    label: 'Gerar Código QR / Código de Barras',
    description: 'Abre o gerador de QR Code (Conteúdo, Wi-Fi, Contato) e Código de Barras',
    category: 'tools',
    defaultCombo: 'Alt+Q',
  },
  {
    id: 'openCalibration',
    label: 'Calibração de Materiais (Matriz)',
    description: 'Abre o gerador de matriz de teste Potência × Velocidade',
    category: 'tools',
    defaultCombo: 'Alt+M',
  },
  {
    id: 'openProjectInfo',
    label: 'Informações do Projeto',
    description: 'Abre a ficha completa de informações, peças e perfil do projeto',
    category: 'project',
    defaultCombo: 'Alt+I',
  },
  {
    id: 'toggleLid3d',
    label: 'Abrir / Fechar Tampa (3D)',
    description: 'Aciona a animação da tampa no simulador 3D',
    category: 'tools',
    defaultCombo: 'O',
  },
  {
    id: 'toggleExplode3d',
    label: 'Separar / Unir Peças (3D)',
    description: 'Alterna entre montagem 100% fechada e vista explodida no 3D',
    category: 'tools',
    defaultCombo: 'X',
  },

  // Project & File
  {
    id: 'saveProject',
    label: 'Salvar Projeto',
    description: 'Salva o projeto atual na biblioteca local (e nuvem se conectado)',
    category: 'project',
    defaultCombo: 'Ctrl+S',
  },
  {
    id: 'openExport',
    label: 'Exportar (SVG / DXF / G-Code / .LAC)',
    description: 'Abre o assistente de exportação para corte e gravação',
    category: 'project',
    defaultCombo: 'Ctrl+E',
  },
  {
    id: 'openLibrary',
    label: 'Abrir Biblioteca de Projetos',
    description: 'Abre projetos salvos localmente, na nuvem e no Google Drive',
    category: 'project',
    defaultCombo: 'Ctrl+O',
  },
  {
    id: 'openShortcuts',
    label: 'Abrir Painel de Comandos',
    description: 'Abre este painel para executar ou customizar atalhos de teclado',
    category: 'project',
    defaultCombo: 'Ctrl+K',
  },
];

const STORAGE_KEY = 'cutandgrave_custom_shortcuts_v1';

export type ShortcutMap = Record<ShortcutActionId, string>;

export function getDefaultShortcutMap(): ShortcutMap {
  const map = {} as ShortcutMap;
  for (const def of DEFAULT_SHORTCUTS) {
    map[def.id] = def.defaultCombo;
  }
  return map;
}

export function loadShortcutMap(): ShortcutMap {
  const defaults = getDefaultShortcutMap();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<ShortcutActionId, string>>;
    const merged: ShortcutMap = { ...defaults };
    for (const def of DEFAULT_SHORTCUTS) {
      const val = parsed[def.id];
      if (typeof val === 'string') {
        merged[def.id] = val;
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveShortcutMap(map: ShortcutMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota failure
  }
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'CapsLock', 'NumLock', 'ScrollLock']);

export interface KeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function normalizeKeyToken(rawKey: string, code?: string): string {
  if (rawKey === ' ') return 'Space';
  if (rawKey === '+' || code === 'NumpadAdd' || code === 'Equal') return '=';
  if (rawKey === '_' || code === 'NumpadSubtract' || code === 'Minus') return '-';
  if (rawKey === 'Backspace') return 'Backspace';
  if (rawKey === 'Delete') return 'Delete';
  if (rawKey === 'Escape') return 'Escape';
  if (rawKey === 'Enter') return 'Enter';
  if (rawKey === 'Tab') return 'Tab';
  if (rawKey.startsWith('Arrow')) return rawKey;
  if (/^F\d{1,2}$/i.test(rawKey)) return rawKey.toUpperCase();
  if (code && /^Digit([0-9])$/.test(code)) {
    return code.replace('Digit', '');
  }
  if (code && /^Numpad([0-9])$/.test(code)) {
    return code.replace('Numpad', '');
  }
  if (rawKey.length === 1) {
    return rawKey.toUpperCase();
  }
  return rawKey;
}

/**
 * Converts a browser or React KeyboardEvent into a canonical shortcut string such as
 * "Ctrl+Z", "Ctrl+Shift+Z", "Alt+1", "Delete", "V", or null if only a modifier key was pressed.
 */
export function keyboardEventToCombo(e: KeyboardEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) {
    // Don't require Shift token when the user simply pressed '+' (which is Shift+'=' on US keyboards)
    const isPlusKey = e.key === '+' || e.code === 'NumpadAdd';
    if (!isPlusKey) {
      parts.push('Shift');
    }
  }

  const keyToken = normalizeKeyToken(e.key, e.code);
  parts.push(keyToken);
  return parts.join('+');
}

export function normalizeStoredCombo(combo: string): string {
  if (!combo.trim()) return '';
  const tokens = combo
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean);
  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (low === 'ctrl' || low === 'cmd' || low === 'meta' || low === 'control') hasCtrl = true;
    else if (low === 'alt' || low === 'option') hasAlt = true;
    else if (low === 'shift') hasShift = true;
    else mainKey = normalizeKeyToken(tok);
  }
  // Handle trailing '+' like "Ctrl++"
  if (!mainKey && combo.endsWith('++')) mainKey = '=';
  if (!mainKey) return '';

  const out: string[] = [];
  if (hasCtrl) out.push('Ctrl');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(mainKey);
  return out.join('+');
}

export function formatComboForDisplay(combo: string): string {
  if (!combo) return 'Sem atalho';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  return combo
    .split('+')
    .map((tok) => {
      if (tok === 'Ctrl') return isMac ? '⌘ / Ctrl' : 'Ctrl';
      if (tok === '=') return '+';
      if (tok === 'Delete') return 'Del';
      if (tok === 'Space') return 'Espaço';
      return tok;
    })
    .join(' + ');
}

export function matchShortcutAction(
  e: KeyboardEventLike,
  shortcutMap: ShortcutMap
): ShortcutActionId | null {
  const pressed = keyboardEventToCombo(e);
  if (!pressed) return null;

  // Pass 1: exact match against explicit bindings (user customizations always win)
  for (const def of DEFAULT_SHORTCUTS) {
    const bound = normalizeStoredCombo(shortcutMap[def.id] || '');
    if (bound && bound === pressed) {
      return def.id;
    }
  }

  // Pass 2: secondary built-in aliases (e.g., Ctrl+Shift+Z for Redo) if unbound elsewhere
  for (const def of DEFAULT_SHORTCUTS) {
    if (
      def.secondaryDefaultCombo &&
      normalizeStoredCombo(shortcutMap[def.id] || '') === normalizeStoredCombo(def.defaultCombo) &&
      normalizeStoredCombo(def.secondaryDefaultCombo) === pressed
    ) {
      return def.id;
    }
  }
  return null;
}
