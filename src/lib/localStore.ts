import { MachineProfile, MaterialPreset, SavedLaserProject, ThemeId } from '../types/cad';

const KEYS = {
  theme: 'cutandgrave_theme_v1',
  projects: 'cutandgrave_projects_v1',
  materials: 'cutandgrave_custom_materials_v1',
  machines: 'cutandgrave_custom_machines_v1',
};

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
