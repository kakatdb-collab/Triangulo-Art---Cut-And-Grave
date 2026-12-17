/**
 * Client-side Google Drive v3 API service for Cut And Grave.
 * - Reads user's existing raw laser project folders (SVG, DXF, .lasercraft.json) via drive.readonly
 * - Creates & organizes the second cataloged reviewed library ("CutAndGrave_Revisados/<Categoria>/<Material>")
 *   via drive.file without ever modifying or risking the user's original files.
 */

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  description?: string;
  parents?: string[];
  webViewLink?: string;
  isFolder: boolean;
  fileExt: 'svg' | 'dxf' | 'json' | 'folder' | 'other';
}

export interface DriveListResult {
  items: DriveItem[];
  nextPageToken?: string;
}

export class DriveAuthExpiredError extends Error {
  constructor() {
    super('Sessão do Google Drive expirou. Clique em "Conectar Google Drive" para renovar.');
    this.name = 'DriveAuthExpiredError';
  }
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const REVIEWED_ROOT_FOLDER_NAME = 'CutAndGrave_Revisados';

function escapeQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function classifyExt(name: string, mimeType: string): DriveItem['fileExt'] {
  if (mimeType === FOLDER_MIME) return 'folder';
  const low = name.toLowerCase();
  if (low.endsWith('.svg') || mimeType === 'image/svg+xml') return 'svg';
  if (low.endsWith('.dxf')) return 'dxf';
  if (low.endsWith('.json') || mimeType === 'application/json') return 'json';
  return 'other';
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  if (resp.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Erro Google Drive (${resp.status}): ${errText.slice(0, 180) || resp.statusText}`);
  }
  return resp;
}

/**
 * Extracts a Google Drive folder ID from either a raw ID or a full Drive folder URL.
 */
export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

/**
 * Lists folders and supported laser project files (.svg, .dxf, .json) inside a Drive folder
 * (or root / search across Drive), supporting pagination for libraries with hundreds of files.
 */
export async function listDriveFolderContents(
  accessToken: string,
  options: {
    folderId?: string | null;
    search?: string;
    pageToken?: string;
    sharedWithMe?: boolean;
  }
): Promise<DriveListResult> {
  const clauses: string[] = ['trashed = false'];

  const search = options.search?.trim();
  if (search) {
    clauses.push(`name contains '${escapeQueryValue(search)}'`);
    if (options.folderId) {
      clauses.push(`'${escapeQueryValue(options.folderId)}' in parents`);
    }
  } else if (options.sharedWithMe) {
    clauses.push('sharedWithMe = true');
  } else if (options.folderId) {
    clauses.push(`'${escapeQueryValue(options.folderId)}' in parents`);
  } else {
    clauses.push(`'root' in parents`);
  }

  // Filter strictly to folders + laser vector/project file types
  clauses.push(
    `(mimeType = '${FOLDER_MIME}' or mimeType = 'image/svg+xml' or name contains '.svg' or name contains '.dxf' or name contains '.lasercraft.json')`
  );

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '100',
    orderBy: 'folder,name',
    fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size,description,parents,webViewLink)',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const resp = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = (await resp.json()) as {
    nextPageToken?: string;
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      size?: string;
      description?: string;
      parents?: string[];
      webViewLink?: string;
    }>;
  };

  const items: DriveItem[] = (data.files ?? [])
    .map((f) => {
      const fileExt = classifyExt(f.name, f.mimeType);
      return {
        ...f,
        isFolder: f.mimeType === FOLDER_MIME,
        fileExt,
      };
    })
    .filter((item) => item.isFolder || item.fileExt !== 'other');

  return {
    items,
    nextPageToken: data.nextPageToken,
  };
}

/**
 * Downloads a laser file's raw text content (SVG, DXF, or .lasercraft.json) from Google Drive.
 */
export async function downloadDriveFileText(accessToken: string, fileId: string): Promise<string> {
  const resp = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    accessToken
  );
  return resp.text();
}

/**
 * Finds or creates a single subfolder under parentId (or root).
 */
async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const parentClause = parentId
    ? `'${escapeQueryValue(parentId)}' in parents`
    : `'root' in parents`;
  const q = `mimeType = '${FOLDER_MIME}' and name = '${escapeQueryValue(name)}' and ${parentClause} and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name)',
    pageSize: '5',
  });

  const searchResp = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const searchData = (await searchResp.json()) as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createResp = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const created = (await createResp.json()) as { id: string };
  return created.id;
}

/**
 * Ensures the nested folder structure exists inside Google Drive:
 * e.g. ["CutAndGrave_Revisados", "Caixas & Embalagens", "MDF 3mm"]
 */
export async function ensureDriveFolderPath(
  accessToken: string,
  folderSegments: string[]
): Promise<{ folderId: string; pathLabel: string }> {
  let parentId: string | undefined = undefined;
  const cleanSegments = folderSegments.map((s) => s.trim().replace(/[\\/]+/g, '-')).filter(Boolean);
  for (const seg of cleanSegments) {
    parentId = await findOrCreateFolder(accessToken, seg, parentId);
  }
  return {
    folderId: parentId!,
    pathLabel: cleanSegments.join(' / '),
  };
}

/**
 * Uploads (creates or updates) a text file inside a specific Drive folder using multipart upload.
 */
async function upsertDriveTextFile(
  accessToken: string,
  params: {
    name: string;
    mimeType: string;
    content: string;
    parentId: string;
    description?: string;
  }
): Promise<{ id: string; name: string; webViewLink?: string }> {
  // Check if file created by this app already exists in that exact folder
  const q = `name = '${escapeQueryValue(params.name)}' and '${escapeQueryValue(params.parentId)}' in parents and trashed = false`;
  const checkResp = await driveFetch(
    `${DRIVE_API_BASE}/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' }).toString()}`,
    accessToken
  );
  const checkData = (await checkResp.json()) as { files?: Array<{ id: string }> };
  const existingId = checkData.files?.[0]?.id;

  const boundary = 'cut_and_grave_boundary_2026';
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: params.mimeType,
    ...(params.description ? { description: params.description } : {}),
    ...(!existingId ? { parents: [params.parentId] } : {}),
  };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const uploadUrl = existingId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingId)}?uploadType=multipart&fields=id,name,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,webViewLink`;

  const resp = await driveFetch(uploadUrl, accessToken, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  return resp.json();
}

/**
 * Saves a reviewed, corrected laser project into the second organized Google Drive library:
 * CutAndGrave_Revisados / <Category> / <Material> /
 * Uploads both the 1:1 mm SVG file(s) and the editable .lasercraft.json catalog file.
 */
export async function uploadReviewedProjectToDrive(
  accessToken: string,
  params: {
    baseFileName: string;
    category: string;
    materialFolder: string;
    description: string;
    svgFiles: Array<{ filename: string; content: string }>;
    projectJsonFilename: string;
    projectJsonContent: string;
  }
): Promise<{ folderPath: string; uploadedCount: number; folderId: string }> {
  const { folderId, pathLabel } = await ensureDriveFolderPath(accessToken, [
    REVIEWED_ROOT_FOLDER_NAME,
    params.category,
    params.materialFolder,
  ]);

  let uploadedCount = 0;
  for (const svg of params.svgFiles) {
    await upsertDriveTextFile(accessToken, {
      name: svg.filename,
      mimeType: 'image/svg+xml',
      content: svg.content,
      parentId: folderId,
      description: params.description,
    });
    uploadedCount++;
  }

  await upsertDriveTextFile(accessToken, {
    name: params.projectJsonFilename,
    mimeType: 'application/json',
    content: params.projectJsonContent,
    parentId: folderId,
    description: params.description,
  });
  uploadedCount++;

  return { folderPath: pathLabel, uploadedCount, folderId };
}

/**
 * Finds the root "CutAndGrave_Revisados" folder in the user's Google Drive (if already created).
 */
export async function findReviewedRootFolder(accessToken: string): Promise<string | null> {
  const q = `mimeType = '${FOLDER_MIME}' and name = '${REVIEWED_ROOT_FOLDER_NAME}' and 'root' in parents and trashed = false`;
  const resp = await driveFetch(
    `${DRIVE_API_BASE}/files?${new URLSearchParams({ q, fields: 'files(id,name)', pageSize: '1' }).toString()}`,
    accessToken
  );
  const data = (await resp.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export const DEFAULT_USER_DRIVE_FOLDER_ID = '1brYlxtl2NxI0C2Ac3R0PfsjyqdVTX7ol';

export interface CollectedDriveLaserFile extends DriveItem {
  relativeFolderPath: string;
}

/**
 * Breadth-first scan inside a Drive folder (and its subfolders) to collect up to `maxFiles`
 * supported laser files (.svg, .dxf, .lasercraft.json) for automated batch review.
 */
export async function collectDriveLaserFilesRecursive(
  accessToken: string,
  rootFolderId: string,
  maxFiles = 10,
  onProgress?: (found: number, scannedFolders: number) => void
): Promise<CollectedDriveLaserFile[]> {
  const collected: CollectedDriveLaserFile[] = [];
  const queue: Array<{ id: string; path: string }> = [{ id: rootFolderId, path: '' }];
  const visited = new Set<string>([rootFolderId]);
  let scannedFolders = 0;

  while (queue.length > 0 && collected.length < maxFiles && scannedFolders < 25) {
    const current = queue.shift()!;
    scannedFolders++;
    let pageToken: string | undefined = undefined;

    do {
      const res = await listDriveFolderContents(accessToken, {
        folderId: current.id,
        pageToken,
      });
      for (const item of res.items) {
        if (item.isFolder) {
          if (!visited.has(item.id) && queue.length < 40) {
            visited.add(item.id);
            queue.push({
              id: item.id,
              path: current.path ? `${current.path}/${item.name}` : item.name,
            });
          }
        } else if (item.fileExt === 'svg' || item.fileExt === 'dxf' || item.fileExt === 'json') {
          collected.push({
            ...item,
            relativeFolderPath: current.path || '/',
          });
          if (collected.length >= maxFiles) break;
        }
      }
      pageToken = res.nextPageToken;
      onProgress?.(collected.length, scannedFolders);
    } while (pageToken && collected.length < maxFiles);
  }

  return collected.slice(0, maxFiles);
}

export interface BatchRevisionUploadInput {
  targetFolderId: string | null;
  batchDateLabel: string;
  logFilename: string;
  logText: string;
  logJsonFilename: string;
  logJson: string;
  revisedItems: Array<{
    svgFilename: string;
    svgContent: string;
    description: string;
  }>;
}

export interface BatchRevisionUploadResult {
  reviewedFolderPath: string;
  reviewedFolderId: string;
  logPlacedInSourceFolder: boolean;
  logDestinationNote: string;
  uploadedFilesCount: number;
}

/**
 * Uploads revised SVG copies into `CutAndGrave_Revisados / Lote_Revisado_<date>`
 * and writes the correction log file directly inside the source Drive folder when permitted,
 * with a guaranteed copy inside the reviewed batch folder (safe under `drive.file` scope).
 */
export async function uploadBatchRevisionResultToDrive(
  accessToken: string,
  input: BatchRevisionUploadInput
): Promise<BatchRevisionUploadResult> {
  const { folderId: batchFolderId, pathLabel: reviewedFolderPath } = await ensureDriveFolderPath(
    accessToken,
    [REVIEWED_ROOT_FOLDER_NAME, `Lote_Revisado_${input.batchDateLabel}`]
  );

  let uploadedFilesCount = 0;

  for (const item of input.revisedItems) {
    await upsertDriveTextFile(accessToken, {
      name: item.svgFilename,
      mimeType: 'image/svg+xml',
      content: item.svgContent,
      parentId: batchFolderId,
      description: item.description,
    });
    uploadedFilesCount++;
  }

  // Always save log copies inside the app-owned Reviewed Batch folder
  await upsertDriveTextFile(accessToken, {
    name: input.logFilename,
    mimeType: 'text/plain',
    content: input.logText,
    parentId: batchFolderId,
    description: 'Log detalhado de revisão e correções automáticas — Cut And Grave',
  });
  uploadedFilesCount++;

  await upsertDriveTextFile(accessToken, {
    name: input.logJsonFilename,
    mimeType: 'application/json',
    content: input.logJson,
    parentId: batchFolderId,
    description: 'Relatório estruturado de revisão em lote — Cut And Grave',
  });
  uploadedFilesCount++;

  // Also attempt to write the correction log directly into the source Drive folder
  let logPlacedInSourceFolder = false;
  let logDestinationNote = `Log salvo em "${reviewedFolderPath}/${input.logFilename}".`;

  if (input.targetFolderId && input.targetFolderId !== batchFolderId) {
    try {
      await upsertDriveTextFile(accessToken, {
        name: input.logFilename,
        mimeType: 'text/plain',
        content: input.logText,
        parentId: input.targetFolderId,
        description: 'Log de revisão e correções automáticas gerado pelo Cut And Grave',
      });
      logPlacedInSourceFolder = true;
      uploadedFilesCount++;
      logDestinationNote = `Log gravado direto na pasta de origem E em "${reviewedFolderPath}/${input.logFilename}".`;
    } catch {
      logPlacedInSourceFolder = false;
      logDestinationNote = `A permissão de segurança do Google Drive (drive.file) restringiu escrita direta na pasta original; por segurança, o log e os arquivos corrigidos foram salvos em "${reviewedFolderPath}".`;
    }
  }

  return {
    reviewedFolderPath,
    reviewedFolderId: batchFolderId,
    logPlacedInSourceFolder,
    logDestinationNote,
    uploadedFilesCount,
  };
}

