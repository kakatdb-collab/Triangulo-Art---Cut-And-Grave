import {
  AutosaveRecoveryEntry,
  MachineProfile,
  MaterialPreset,
  SavedLaserProject,
  ThemeId,
} from '../types/cad';

const KEYS = {
  theme: 'cutandgrave_theme_v1',
  projects: 'cutandgrave_projects_v1',
  materials: 'cutandgrave_custom_materials_v1',
  machines: 'cutandgrave_custom_machines_v1',
  autosaveHistory: 'cutandgrave_autosave_history_v1',
  autosaveDirtyFlag: 'cutandgrave_session_dirty_v1',
  lastCleanSaveFingerprint: 'cutandgrave_last_clean_fp_v1',
};

export const AUTOSAVE_INTERVAL_MS = 10 * 60 * 1000; // 10 minutos
const MAX_AUTOSAVE_ENTRIES = 5;

export function loadSavedTheme(): ThemeId {
  try {
    const val = localStorage.getItem(KEYS.theme);
    if (val === 'cad-dark' || val === 'drafting-light' || val === 'minimal-dark') {
      return val;
    }
  } catch {
    // ignore storage restrictions
  }
  return 'cad-dark';
}

export function saveThemePreference(theme: ThemeId) {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // ignore
  }
}

export function loadLocalProjects(): SavedLaserProject[] {
  try {
    const raw = localStorage.getItem(KEYS.projects);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalProject(project: SavedLaserProject): SavedLaserProject[] {
  const current = loadLocalProjects();
  const next: SavedLaserProject = {
    ...project,
    storage: 'local',
    updatedAt: new Date().toISOString(),
  };
  const filtered = current.filter((p) => p.id !== next.id);
  const updated = [next, ...filtered].slice(0, 40);
  try {
    localStorage.setItem(KEYS.projects, JSON.stringify(updated));
  } catch {
    // ignore quota
  }
  return updated;
}

export function deleteLocalProject(id: string): SavedLaserProject[] {
  const updated = loadLocalProjects().filter((p) => p.id !== id);
  try {
    localStorage.setItem(KEYS.projects, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function loadCustomMaterials(): MaterialPreset[] {
  try {
    const raw = localStorage.getItem(KEYS.materials);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomMaterial(material: MaterialPreset): MaterialPreset[] {
  const current = loadCustomMaterials();
  const filtered = current.filter((m) => m.id !== material.id);
  const updated = [{ ...material, isCustom: true }, ...filtered];
  try {
    localStorage.setItem(KEYS.materials, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function loadCustomMachines(): MachineProfile[] {
  try {
    const raw = localStorage.getItem(KEYS.machines);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadAutosaveRecoveryHistory(): AutosaveRecoveryEntry[] {
  try {
    const raw = localStorage.getItem(KEYS.autosaveHistory);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AutosaveRecoveryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveAutosaveRecoverySnapshot(
  entry: AutosaveRecoveryEntry
): AutosaveRecoveryEntry[] {
  const current = loadAutosaveRecoveryHistory();
  // Avoid duplicating identical consecutive snapshots unless reason is explicit manual backup
  const filtered =
    current.length > 0 &&
    current[0].fingerprint === entry.fingerprint &&
    entry.reason !== 'manual-backup'
      ? current.slice(1)
      : current;

  // Compact heavy raster preview data URLs if needed to keep localStorage well within 5MB quota
  const safeEntry: AutosaveRecoveryEntry = {
    ...entry,
    data: {
      ...entry.data,
      artworkElements: entry.data.artworkElements.map((a) => ({
        ...a,
        materialPreviewDataUrl:
          a.materialPreviewDataUrl && a.materialPreviewDataUrl.length > 140000
            ? undefined
            : a.materialPreviewDataUrl,
        previewDataUrl:
          a.previewDataUrl && a.previewDataUrl.length > 140000 ? undefined : a.previewDataUrl,
        sourceDataUrl:
          a.sourceDataUrl && a.sourceDataUrl.length > 140000 ? undefined : a.sourceDataUrl,
      })),
    },
  };

  let next = [safeEntry, ...filtered].slice(0, MAX_AUTOSAVE_ENTRIES);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      localStorage.setItem(KEYS.autosaveHistory, JSON.stringify(next));
      return next;
    } catch {
      // Storage tight -> keep fewer rolling backups
      next = next.slice(0, Math.max(1, next.length - 2));
    }
  }
  return next;
}

export function markSessionDirtyState(dirty: boolean, cleanFingerprint?: string): void {
  try {
    localStorage.setItem(KEYS.autosaveDirtyFlag, dirty ? '1' : '0');
    if (!dirty && cleanFingerprint) {
      localStorage.setItem(KEYS.lastCleanSaveFingerprint, cleanFingerprint);
    }
  } catch {
    // ignore
  }
}

export function getPendingCrashRecovery(): {
  shouldPrompt: boolean;
  latest: AutosaveRecoveryEntry | null;
  history: AutosaveRecoveryEntry[];
} {
  const history = loadAutosaveRecoveryHistory();
  if (history.length === 0) {
    return { shouldPrompt: false, latest: null, history: [] };
  }
  const latest = history[0];
  try {
    const wasDirty = localStorage.getItem(KEYS.autosaveDirtyFlag) === '1';
    const lastCleanFp = localStorage.getItem(KEYS.lastCleanSaveFingerprint) || '';
    const hasUnsavedDiff = latest.fingerprint !== lastCleanFp;
    return {
      shouldPrompt: wasDirty || hasUnsavedDiff,
      latest,
      history,
    };
  } catch {
    return { shouldPrompt: false, latest, history };
  }
}

export function dismissPendingCrashRecovery(cleanFingerprint?: string): void {
  try {
    localStorage.setItem(KEYS.autosaveDirtyFlag, '0');
    if (cleanFingerprint) {
      localStorage.setItem(KEYS.lastCleanSaveFingerprint, cleanFingerprint);
    }
  } catch {
    // ignore
  }
}

export function clearAllAutosaveHistory(): void {
  try {
    localStorage.removeItem(KEYS.autosaveHistory);
    localStorage.setItem(KEYS.autosaveDirtyFlag, '0');
  } catch {
    // ignore
  }
}

