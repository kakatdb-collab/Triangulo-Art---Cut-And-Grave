const INSTANCE_ID_KEY = 'cag_tab_instance_id';
const INSTANCE_LABEL_KEY = 'cag_tab_instance_label';

function randomShortTag(): string {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export function getInstanceId(): string {
  let id = sessionStorage.getItem(INSTANCE_ID_KEY);
  if (!id) {
    const raw =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `inst-${Date.now()}-${randomShortTag()}`;
    id = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    sessionStorage.setItem(INSTANCE_ID_KEY, id);
  }
  return id;
}

export function getInstanceLabel(): string {
  let label = sessionStorage.getItem(INSTANCE_LABEL_KEY);
  if (!label) {
    label = `Estação #${randomShortTag()}`;
    sessionStorage.setItem(INSTANCE_LABEL_KEY, label);
  }
  return label;
}

export function setInstanceLabel(next: string): string {
  const clean = next.trim().slice(0, 50) || getInstanceLabel();
  sessionStorage.setItem(INSTANCE_LABEL_KEY, clean);
  return clean;
}
