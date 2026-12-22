import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  setPersistence,
  browserLocalPersistence,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  query,
  where,
  limit,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  orderBy,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AccountStatus,
  AppAccessConfig,
  AuditLogCategory,
  AuditLogEntry,
  GrblMachineState,
  LiveCutMeta,
  PostProcessorId,
  RemoteCameraCommand,
  RemoteControlCommand,
  RemoteCutJob,
  RemoteCutStation,
  RemoteJobStatus,
  RemoteLiveAction,
  RemoteLiveFeedDoc,
  RemoteMonitorSession,
  RemoteStationWorkspaceDoc,
  RemoteWorkspaceSnapshotData,
  SaasPlanConfig,
  SaasPlanId,
  SaasUserProfile,
  SavedLaserProject,
  UserRole,
} from '../types/cad';

export const BOOTSTRAP_ADMIN_EMAIL = 'kakatdb@gmail.com';

export function isStrictGoogleAdminUser(user: User | null): boolean {
  if (!user) return false;
  const emailMatch = user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  const hasGoogleProvider = user.providerData?.some((p) => p.providerId === 'google.com') ?? false;
  return Boolean(emailMatch && user.emailVerified && hasGoogleProvider);
}

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
];

export const DEFAULT_SAAS_PLANS: SaasPlanConfig[] = [
  {
    id: 'free',
    name: 'Maker Gratuito',
    tagline: 'Para iniciar testes, calibrar kerf e validar projetos na sua oficina.',
    priceMonthlyBRL: 0,
    maxCloudProjects: 5,
    maxRemoteCameras: 1,
    aiAuditsPerMonth: 10,
    driveSyncEnabled: false,
    multiSheetEnabled: true,
    isPublic: true,
  },
  {
    id: 'pro',
    name: 'Oficina Pro',
    tagline: 'Biblioteca Revisada no Google Drive, múltiplas câmeras e auditoria IA.',
    priceMonthlyBRL: 49,
    maxCloudProjects: 100,
    maxRemoteCameras: 3,
    aiAuditsPerMonth: 100,
    driveSyncEnabled: true,
    multiSheetEnabled: true,
    isPublic: true,
  },
  {
    id: 'studio',
    name: 'Studio Indústria',
    tagline: 'Produção em escala com várias estações simultâneas e monitoramento ilimitado.',
    priceMonthlyBRL: 129,
    maxCloudProjects: 1000,
    maxRemoteCameras: 10,
    aiAuditsPerMonth: 500,
    driveSyncEnabled: true,
    multiSheetEnabled: true,
    isPublic: true,
  },
];

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-71b30a3c-9f20-4b0a-a2f7-4ce8c1064137';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});
const googleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => googleProvider.addScope(scope));

// Complete any pending Google redirect login (used automatically in iOS/Android standalone PWA)
void getRedirectResult(auth)
  .then((res) => {
    if (res) {
      const credential = GoogleAuthProvider.credentialFromResult(res);
      if (credential?.accessToken) {
        cachedDriveAccessToken = credential.accessToken;
      }
    }
  })
  .catch(() => {});

// In-memory cache ONLY for Google Drive OAuth access token (never persisted to storage)
let cachedDriveAccessToken: string | null = null;

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase offline — verifique a configuração do banco Firestore.');
    }
  }
}
void testConnection();

function toIsoDate(val: unknown): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100);
  return cleaned || `proj-${Date.now()}`;
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedDriveAccessToken = null;
    }
    cb(user);
  });
}

export async function signInWithGoogle(): Promise<{ user: User | null; accessToken: string | null; redirected?: boolean }> {
  try {
    const res = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(res);
    cachedDriveAccessToken = credential?.accessToken ?? null;
    return { user: res.user, accessToken: cachedDriveAccessToken };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    const isStandalonePwa =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true);
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      (isStandalonePwa && code === 'auth/cancelled-popup-request')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return { user: null, accessToken: null, redirected: true };
    }
    throw err;
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim().slice(0, 80) || email.split('@')[0] || 'Usuário';
  await updateProfile(cred.user, { displayName: cleanName });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-blocking if email verification delivery is throttled
  }
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function sendResetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('Nenhuma conta conectada.');
  await sendEmailVerification(auth.currentUser);
}

export async function signOutGoogle(): Promise<void> {
  cachedDriveAccessToken = null;
  await signOut(auth);
}

// ============================================================================
// SaaS User Account Profiles & Admin Management
// ============================================================================

function mapUserDoc(uid: string, data: Record<string, unknown>): SaasUserProfile {
  return {
    uid,
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? 'Usuário'),
    role: data.role === 'admin' ? 'admin' : 'user',
    planId: data.planId === 'pro' || data.planId === 'studio' ? data.planId : 'free',
    accountStatus:
      data.accountStatus === 'trial' || data.accountStatus === 'suspended'
        ? data.accountStatus
        : 'active',
    customMaxCloudProjects:
      typeof data.customMaxCloudProjects === 'number' ? data.customMaxCloudProjects : undefined,
    customMaxCameras:
      typeof data.customMaxCameras === 'number' ? data.customMaxCameras : undefined,
    adminNotes: typeof data.adminNotes === 'string' ? data.adminNotes : undefined,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
    lastSeenAt: toIsoDate(data.lastSeenAt),
  };
}

export async function ensureUserProfile(user: User): Promise<SaasUserProfile> {
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  const safeName =
    (user.displayName || user.email?.split('@')[0] || 'Usuário Cut And Grave').trim().slice(0, 100);
  const safeEmail = (user.email || `${user.uid}@local.user`).trim().slice(0, 160);
  const isBootstrapOwner = isStrictGoogleAdminUser(user);

  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const existingData = snap.data();
      try {
        await updateDoc(docRef, {
          displayName: existingData.displayName || safeName,
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal if timestamp refresh fails
      }
      const mapped = mapUserDoc(user.uid, existingData);
      if (isBootstrapOwner && mapped.role !== 'admin') {
        try {
          await updateDoc(docRef, {
            role: 'admin',
            planId: 'studio',
            updatedAt: serverTimestamp(),
          });
          return { ...mapped, role: 'admin', planId: 'studio' };
        } catch {
          return { ...mapped, role: 'admin' };
        }
      }
      return mapped;
    }

    const initialDoc = {
      uid: user.uid,
      email: safeEmail,
      displayName: safeName,
      role: isBootstrapOwner ? 'admin' : 'user',
      planId: isBootstrapOwner ? 'studio' : 'free',
      accountStatus: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    };
    await setDoc(docRef, initialDoc);

    const nowIso = new Date().toISOString();
    return {
      uid: user.uid,
      email: safeEmail,
      displayName: safeName,
      role: isBootstrapOwner ? 'admin' : 'user',
      planId: isBootstrapOwner ? 'studio' : 'free',
      accountStatus: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
      lastSeenAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listSaasPlans(): Promise<SaasPlanConfig[]> {
  if (!auth.currentUser) return DEFAULT_SAAS_PLANS;
  try {
    const q = query(collection(db, 'plans'), where('isPublic', '==', true), limit(10));
    const snap = await getDocs(q);
    if (snap.empty) return DEFAULT_SAAS_PLANS;
    const byId = new Map<string, SaasPlanConfig>(DEFAULT_SAAS_PLANS.map((p) => [p.id, p]));
    for (const d of snap.docs) {
      const data = d.data();
      const id = d.id as SaasPlanId;
      if (id === 'free' || id === 'pro' || id === 'studio') {
        byId.set(id, {
          id,
          name: String(data.name ?? byId.get(id)?.name ?? id),
          tagline: String(data.tagline ?? byId.get(id)?.tagline ?? ''),
          priceMonthlyBRL: Number(data.priceMonthlyBRL ?? 0),
          maxCloudProjects: Number(data.maxCloudProjects ?? 5),
          maxRemoteCameras: Number(data.maxRemoteCameras ?? 1),
          aiAuditsPerMonth: Number(data.aiAuditsPerMonth ?? 10),
          driveSyncEnabled: Boolean(data.driveSyncEnabled),
          multiSheetEnabled: Boolean(data.multiSheetEnabled),
          isPublic: Boolean(data.isPublic),
        });
      }
    }
    return ['free', 'pro', 'studio'].map((id) => byId.get(id)!);
  } catch {
    return DEFAULT_SAAS_PLANS;
  }
}

export async function saveSaasPlan(plan: SaasPlanConfig): Promise<void> {
  const path = `plans/${plan.id}`;
  try {
    const docRef = doc(db, 'plans', plan.id);
    const snap = await getDoc(docRef);
    const payload = {
      name: plan.name.trim().slice(0, 60) || plan.id,
      tagline: plan.tagline.trim().slice(0, 160) || 'Plano Cut And Grave',
      priceMonthlyBRL: Math.max(0, Math.min(100000, Number(plan.priceMonthlyBRL) || 0)),
      maxCloudProjects: Math.max(1, Math.min(10000, Math.round(Number(plan.maxCloudProjects) || 5))),
      maxRemoteCameras: Math.max(0, Math.min(100, Math.round(Number(plan.maxRemoteCameras) || 1))),
      aiAuditsPerMonth: Math.max(0, Math.min(10000, Math.round(Number(plan.aiAuditsPerMonth) || 10))),
      driveSyncEnabled: Boolean(plan.driveSyncEnabled),
      multiSheetEnabled: Boolean(plan.multiSheetEnabled),
      isPublic: Boolean(plan.isPublic),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        id: plan.id,
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAllUsersForAdmin(): Promise<SaasUserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUserDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserAccountByAdmin(
  targetUid: string,
  patch: {
    displayName?: string;
    role?: UserRole;
    planId?: SaasPlanId;
    accountStatus?: AccountStatus;
    customMaxCloudProjects?: number | null;
    customMaxCameras?: number | null;
    adminNotes?: string;
  }
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    const docRef = doc(db, 'users', targetUid);
    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.displayName !== undefined) {
      updatePayload.displayName = patch.displayName.trim().slice(0, 100) || 'Usuário';
    }
    if (patch.role !== undefined) updatePayload.role = patch.role;
    if (patch.planId !== undefined) updatePayload.planId = patch.planId;
    if (patch.accountStatus !== undefined) updatePayload.accountStatus = patch.accountStatus;
    if (patch.customMaxCloudProjects !== undefined) {
      updatePayload.customMaxCloudProjects =
        patch.customMaxCloudProjects === null
          ? deleteField()
          : Math.max(0, Math.min(10000, Math.round(patch.customMaxCloudProjects)));
    }
    if (patch.customMaxCameras !== undefined) {
      updatePayload.customMaxCameras =
        patch.customMaxCameras === null
          ? deleteField()
          : Math.max(0, Math.min(100, Math.round(patch.customMaxCameras)));
    }
    if (patch.adminNotes !== undefined) {
      updatePayload.adminNotes = patch.adminNotes.trim().slice(0, 400);
    }

    await updateDoc(docRef, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Lightweight Remote Monitor Session Metadata (No video blobs in Firestore!)
// ============================================================================

function mapMonitorSessionDoc(id: string, data: Record<string, unknown>): RemoteMonitorSession {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    ownerEmail: String(data.ownerEmail ?? ''),
    instanceId: String(data.instanceId ?? ''),
    instanceLabel: String(data.instanceLabel ?? 'Estação'),
    machineName: String(data.machineName ?? 'Máquina Laser'),
    projectName: String(data.projectName ?? 'Projeto'),
    sheetLabel: String(data.sheetLabel ?? 'Chapa 1'),
    status: (data.status as GrblMachineState['status']) ?? 'Idle',
    shareToken: String(data.shareToken ?? ''),
    isLive: Boolean(data.isLive),
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

export async function publishMonitorSessionDoc(input: {
  sessionId: string;
  instanceId: string;
  instanceLabel: string;
  machineName: string;
  projectName: string;
  sheetLabel: string;
  status: GrblMachineState['status'];
  shareToken: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const safeId = sanitizeId(input.sessionId);
  const path = `monitorSessions/${safeId}`;
  try {
    await setDoc(doc(db, 'monitorSessions', safeId), {
      ownerId: user.uid,
      ownerEmail: (user.email || `${user.uid}@local.user`).slice(0, 160),
      instanceId: input.instanceId.slice(0, 80),
      instanceLabel: input.instanceLabel.slice(0, 60) || 'Estação',
      machineName: input.machineName.slice(0, 100) || 'Máquina Laser',
      projectName: input.projectName.slice(0, 120) || 'Projeto',
      sheetLabel: input.sheetLabel.slice(0, 60) || 'Chapa 1',
      status: input.status,
      shareToken: input.shareToken.slice(0, 96),
      isLive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMonitorSessionStatusDoc(
  sessionId: string,
  patch: {
    machineName?: string;
    projectName?: string;
    sheetLabel?: string;
    status?: GrblMachineState['status'];
    isLive?: boolean;
  }
): Promise<void> {
  if (!auth.currentUser) return;
  const safeId = sanitizeId(sessionId);
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.machineName) payload.machineName = patch.machineName.slice(0, 100);
    if (patch.projectName) payload.projectName = patch.projectName.slice(0, 120);
    if (patch.sheetLabel) payload.sheetLabel = patch.sheetLabel.slice(0, 60);
    if (patch.status) payload.status = patch.status;
    if (patch.isLive !== undefined) payload.isLive = patch.isLive;
    await updateDoc(doc(db, 'monitorSessions', safeId), payload);
  } catch {
    // Non-fatal metadata sync failure
  }
}

export async function stopMonitorSessionDoc(sessionId: string): Promise<void> {
  if (!auth.currentUser) return;
  const safeId = sanitizeId(sessionId);
  try {
    await deleteDoc(doc(db, 'monitorSessions', safeId));
  } catch {
    // Ignore if already deleted
  }
}

export async function listMyActiveMonitorSessions(): Promise<RemoteMonitorSession[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'monitorSessions'),
      where('ownerId', '==', uid),
      where('isLive', '==', true),
      limit(12)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapMonitorSessionDoc(d.id, d.data()));
  } catch {
    return [];
  }
}

export function subscribeMyActiveMonitorSessions(
  uid: string,
  cb: (sessions: RemoteMonitorSession[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'monitorSessions';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    where('isLive', '==', true),
    limit(12)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapMonitorSessionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      cb(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // already logged
      }
    }
  );
}

export async function listAllActiveMonitorSessionsForAdmin(): Promise<RemoteMonitorSession[]> {
  const path = 'monitorSessions';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapMonitorSessionDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// Cloud Projects CRUD
// ============================================================================

export async function listCloudProjects(): Promise<SavedLaserProject[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const path = 'projects';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? 'Projeto sem nome'),
        sourceType: data.sourceType ?? 'parametric-box',
        updatedAt: toIsoDate(data.updatedAt),
        storage: 'cloud',
        materialId: 'custom',
        materialName: String(data.materialName ?? 'MDF 3mm'),
        thicknessMm: Number(data.thicknessMm ?? 3),
        kerfMm: Number(data.kerfMm ?? 0.14),
        parametricSpec: data.parametricSpec,
        decorativeTraySpec: data.decorativeTraySpec,
        layers: Array.isArray(data.layers) ? data.layers : [],
        svgSource: typeof data.svgSource === 'string' ? data.svgSource : undefined,
        sheetConfig: data.sheetConfig,
        sheetCount: typeof data.sheetCount === 'number' ? data.sheetCount : undefined,
        patternConfig: data.patternConfig,
        textElements: Array.isArray(data.textElements) ? data.textElements : undefined,
        catalogStatus: data.catalogStatus === 'reviewed' ? 'reviewed' : 'draft',
        category: data.category,
        tags: Array.isArray(data.tags) ? data.tags : undefined,
        reviewNotes: typeof data.reviewNotes === 'string' ? data.reviewNotes : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudProject(project: SavedLaserProject): Promise<SavedLaserProject> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Faça login para salvar na nuvem.');
  }
  const safeId = sanitizeId(project.id);
  const path = `projects/${safeId}`;
  try {
    const boundedLayers = (project.layers ?? []).slice(0, 12).map((l) => ({
      id: l.id,
      name: l.name.slice(0, 60),
      role: l.role,
      color: l.color,
      enabled: Boolean(l.enabled),
      visible: Boolean(l.visible),
      speedMmMin: Number(l.speedMmMin),
      powerPct: Number(l.powerPct),
      minPowerPct: Number(l.minPowerPct),
      passes: Number(l.passes),
      zStepMm: Number(l.zStepMm),
      airAssist: Boolean(l.airAssist),
      kerfOffsetMm: Number(l.kerfOffsetMm),
      order: Number(l.order),
    }));

    const docRef = doc(db, 'projects', safeId);
    const existingSnap = await getDoc(docRef);

    const baseFields: Record<string, unknown> = {
      name: project.name.trim().slice(0, 120) || 'Projeto Cut And Grave',
      sourceType: project.sourceType,
      materialName: project.materialName.trim().slice(0, 80) || 'MDF 3mm',
      thicknessMm: Math.min(50, Math.max(0.1, Number(project.thicknessMm) || 3)),
      kerfMm: Math.min(2, Math.max(0, Number(project.kerfMm) || 0.14)),
      layers: boundedLayers,
      updatedAt: serverTimestamp(),
    };

    if (project.parametricSpec) {
      baseFields.parametricSpec = project.parametricSpec;
    }
    if (project.decorativeTraySpec) {
      baseFields.decorativeTraySpec = project.decorativeTraySpec;
    }
    if (project.svgSource && project.svgSource.length <= 200000) {
      baseFields.svgSource = project.svgSource;
    }
    if (project.sheetConfig) {
      baseFields.sheetConfig = project.sheetConfig;
    }
    if (typeof project.sheetCount === 'number') {
      baseFields.sheetCount = Math.max(1, Math.min(50, Math.round(project.sheetCount)));
    }
    if (project.patternConfig) {
      baseFields.patternConfig = project.patternConfig;
    }
    if (Array.isArray(project.textElements)) {
      baseFields.textElements = project.textElements.slice(0, 40).map((t) => {
        const { cachedNormalizedPaths: _omit, ...cleanText } = t;
        return cleanText;
      });
    }
    baseFields.catalogStatus = project.catalogStatus === 'reviewed' ? 'reviewed' : 'draft';
    if (project.category) {
      baseFields.category = project.category.slice(0, 60);
    }
    if (Array.isArray(project.tags)) {
      baseFields.tags = project.tags.slice(0, 12).map((t) => String(t).slice(0, 32));
    }
    if (project.reviewNotes) {
      baseFields.reviewNotes = project.reviewNotes.slice(0, 300);
    }

    if (existingSnap.exists()) {
      await updateDoc(docRef, baseFields);
    } else {
      await setDoc(docRef, {
        ...baseFields,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
    return { ...project, id: safeId, storage: 'cloud', updatedAt: new Date().toISOString() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudProject(projectId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(projectId);
  const path = `projects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'projects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Immutable Append-Only Activity Audit Logs (Admin Panel Visibility)
// ============================================================================

const recentAuditLogTimestamps = new Map<string, number>();
const AUDIT_LOG_DEDUPE_MS = 15_000;

export async function logUserActivity(input: {
  category: AuditLogCategory;
  action: string;
  summary: string;
  details?: string;
  instanceId?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    const cleanAction = input.action.trim().slice(0, 64) || 'action';
    const cleanSummary = input.summary.trim().slice(0, 240) || 'Ação registrada';
    const dedupeKey = `${input.category}:${cleanAction}:${cleanSummary}`;
    const now = Date.now();
    const prevAt = recentAuditLogTimestamps.get(dedupeKey) ?? 0;
    if (now - prevAt < AUDIT_LOG_DEDUPE_MS) {
      return;
    }
    recentAuditLogTimestamps.set(dedupeKey, now);
    if (recentAuditLogTimestamps.size > 120) {
      for (const [k, ts] of recentAuditLogTimestamps.entries()) {
        if (now - ts >= AUDIT_LOG_DEDUPE_MS) recentAuditLogTimestamps.delete(k);
      }
    }

    const rand = Math.random().toString(36).slice(2, 8);
    const logId = sanitizeId(`log_${now}_${rand}`);
    const payload: Record<string, unknown> = {
      userId: user.uid,
      userEmail: (user.email || `${user.uid}@local.user`).trim().slice(0, 160),
      userName: (user.displayName || user.email?.split('@')[0] || 'Usuário').trim().slice(0, 100),
      category: input.category,
      action: cleanAction,
      summary: cleanSummary,
      instanceId: (input.instanceId || 'inst_local').trim().slice(0, 80),
      createdAt: serverTimestamp(),
    };
    if (input.details && input.details.trim()) {
      payload.details = input.details.trim().slice(0, 600);
    }
    await setDoc(doc(db, 'auditLogs', logId), payload);
  } catch {
    // Non-blocking: activity telemetry must never interrupt laser CAD/CAM workflows
  }
}

export async function listAuditLogsForAdmin(maxRows = 150): Promise<AuditLogEntry[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(Math.max(10, Math.min(300, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId ?? ''),
        userEmail: String(data.userEmail ?? ''),
        userName: String(data.userName ?? 'Usuário'),
        category: (data.category as AuditLogCategory) || 'project',
        action: String(data.action ?? ''),
        summary: String(data.summary ?? ''),
        details: typeof data.details === 'string' ? data.details : undefined,
        instanceId: String(data.instanceId ?? ''),
        createdAt: toIsoDate(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// Remote Cutting Machine Stations & Fire-and-Forget Remote Job Queue
// ============================================================================

function mapRemoteStationDoc(id: string, data: Record<string, unknown>): RemoteCutStation {
  const rawPost = data.postProcessor;
  const postProcessor: PostProcessorId | undefined =
    rawPost === 'grbl-laser' ||
    rawPost === 'grblhal' ||
    rawPost === 'fluidnc' ||
    rawPost === 'marlin'
      ? rawPost
      : undefined;

  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    stationName: String(data.stationName ?? 'Estação Laser'),
    machineName: String(data.machineName ?? 'Laser GRBL'),
    portLabel: String(data.portLabel ?? 'Desconectado'),
    laserPowerWatts: Number(data.laserPowerWatts ?? 20),
    connected: Boolean(data.connected),
    acceptingRemoteJobs: Boolean(data.acceptingRemoteJobs),
    machineStatus: (data.machineStatus as GrblMachineState['status']) ?? 'Offline',
    activeJobId: typeof data.activeJobId === 'string' ? data.activeJobId : undefined,
    activeProjectName: typeof data.activeProjectName === 'string' ? data.activeProjectName : undefined,
    progressPct: Number(data.progressPct ?? 0),
    bedWidthMm: typeof data.bedWidthMm === 'number' ? data.bedWidthMm : undefined,
    bedHeightMm: typeof data.bedHeightMm === 'number' ? data.bedHeightMm : undefined,
    sMax: typeof data.sMax === 'number' ? data.sMax : undefined,
    postProcessor,
    materialName: typeof data.materialName === 'string' ? data.materialName : undefined,
    thicknessMm: typeof data.thicknessMm === 'number' ? data.thicknessMm : undefined,
    kerfMm: typeof data.kerfMm === 'number' ? data.kerfMm : undefined,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

function mapRemoteJobDoc(id: string, data: Record<string, unknown>): RemoteCutJob {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    targetStationId: String(data.targetStationId ?? ''),
    targetStationName: String(data.targetStationName ?? 'Estação Laser'),
    senderInstanceLabel: String(data.senderInstanceLabel ?? 'PC Remoto'),
    projectName: String(data.projectName ?? 'Corte Remoto'),
    materialName: String(data.materialName ?? 'MDF 3mm'),
    machineName: String(data.machineName ?? 'Laser GRBL'),
    gcodeText: String(data.gcodeText ?? ''),
    totalLines: Number(data.totalLines ?? 1),
    currentLine: Number(data.currentLine ?? 0),
    progressPct: Number(data.progressPct ?? 0),
    estimatedSeconds: Number(data.estimatedSeconds ?? 0),
    status: (data.status as RemoteJobStatus) ?? 'queued',
    controlCommand: (data.controlCommand as RemoteControlCommand) ?? 'none',
    errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : undefined,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
    finishedAt: data.finishedAt ? toIsoDate(data.finishedAt) : undefined,
  };
}

export async function upsertRemoteStation(input: {
  stationId: string;
  stationName: string;
  machineName: string;
  portLabel: string;
  laserPowerWatts: number;
  connected: boolean;
  acceptingRemoteJobs: boolean;
  machineStatus: GrblMachineState['status'];
  activeJobId?: string | null;
  activeProjectName?: string | null;
  progressPct: number;
  bedWidthMm?: number;
  bedHeightMm?: number;
  sMax?: number;
  postProcessor?: PostProcessorId;
  materialName?: string;
  thicknessMm?: number;
  kerfMm?: number;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(input.stationId);
  const path = `remoteStations/${safeId}`;
  try {
    const ref = doc(db, 'remoteStations', safeId);
    const snap = await getDoc(ref);
    const updatePayload: Record<string, unknown> = {
      stationName: input.stationName.trim().slice(0, 80) || 'Estação Laser',
      machineName: input.machineName.trim().slice(0, 100) || 'Laser GRBL',
      portLabel: input.portLabel.trim().slice(0, 100) || 'Desconectado',
      laserPowerWatts: Math.max(0, Math.min(1000, Number(input.laserPowerWatts) || 20)),
      connected: Boolean(input.connected),
      acceptingRemoteJobs: Boolean(input.acceptingRemoteJobs),
      machineStatus: input.machineStatus,
      progressPct: Math.max(0, Math.min(100, Math.round(Number(input.progressPct) || 0))),
      updatedAt: serverTimestamp(),
    };

    if (typeof input.bedWidthMm === 'number' && Number.isFinite(input.bedWidthMm)) {
      updatePayload.bedWidthMm = Math.max(50, Math.min(5000, Math.round(input.bedWidthMm)));
    }
    if (typeof input.bedHeightMm === 'number' && Number.isFinite(input.bedHeightMm)) {
      updatePayload.bedHeightMm = Math.max(50, Math.min(5000, Math.round(input.bedHeightMm)));
    }
    if (typeof input.sMax === 'number' && Number.isFinite(input.sMax)) {
      updatePayload.sMax = Math.max(100, Math.min(10000, Math.round(input.sMax)));
    }
    if (
      input.postProcessor === 'grbl-laser' ||
      input.postProcessor === 'grblhal' ||
      input.postProcessor === 'fluidnc' ||
      input.postProcessor === 'marlin'
    ) {
      updatePayload.postProcessor = input.postProcessor;
    }
    if (typeof input.materialName === 'string' && input.materialName.trim()) {
      updatePayload.materialName = input.materialName.trim().slice(0, 80);
    }
    if (typeof input.thicknessMm === 'number' && Number.isFinite(input.thicknessMm)) {
      updatePayload.thicknessMm = Math.max(0.1, Math.min(50, Number(input.thicknessMm.toFixed(2))));
    }
    if (typeof input.kerfMm === 'number' && Number.isFinite(input.kerfMm)) {
      updatePayload.kerfMm = Math.max(0, Math.min(2, Number(input.kerfMm.toFixed(3))));
    }

    if (snap.exists()) {
      if (input.activeJobId) {
        updatePayload.activeJobId = sanitizeId(input.activeJobId);
      } else {
        updatePayload.activeJobId = deleteField();
      }
      if (input.activeProjectName) {
        updatePayload.activeProjectName = input.activeProjectName.trim().slice(0, 120);
      } else {
        updatePayload.activeProjectName = deleteField();
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        ...updatePayload,
        ownerId: uid,
        createdAt: serverTimestamp(),
      };
      if (input.activeJobId) {
        createPayload.activeJobId = sanitizeId(input.activeJobId);
      }
      if (input.activeProjectName) {
        createPayload.activeProjectName = input.activeProjectName.trim().slice(0, 120);
      }
      await setDoc(ref, createPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeMyRemoteStations(
  uid: string,
  cb: (stations: RemoteCutStation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'remoteStations';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapRemoteStationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      cb(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // already logged
      }
    }
  );
}

export function subscribeMyRemoteJobs(
  uid: string,
  cb: (jobs: RemoteCutJob[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'remoteJobs';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapRemoteJobDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      cb(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // already logged
      }
    }
  );
}

export async function dispatchRemoteCutJob(input: {
  targetStationId: string;
  targetStationName: string;
  senderInstanceLabel: string;
  projectName: string;
  materialName: string;
  machineName: string;
  gcodeLines: string[];
  estimatedSeconds: number;
}): Promise<RemoteCutJob> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Faça login com sua conta para enviar cortes remotos.');
  }
  const executableCount = input.gcodeLines.reduce((acc, l) => {
    const clean = l.split(';')[0].trim();
    return acc + (clean.length > 0 ? 1 : 0);
  }, 0);
  if (executableCount === 0) {
    throw new Error('Nenhum comando G-Code válido encontrado para envio remoto.');
  }
  const preservedLines = input.gcodeLines
    .map((l) => {
      const trimmed = l.trim();
      if (trimmed.startsWith('; @PART:')) return trimmed.slice(0, 120);
      return trimmed.split(';')[0].trim();
    })
    .filter((l) => l.length > 0);
  const gcodeText = preservedLines.join('\n');
  if (gcodeText.length > 395000) {
    throw new Error(
      'Este G-Code excede o limite remoto de 395 KB. Simplifique vetores ou divida em chapas antes de enviar remotamente.'
    );
  }
  const jobId = sanitizeId(`job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const safeTargetId = sanitizeId(input.targetStationId);
  const path = `remoteJobs/${jobId}`;
  try {
    const payload = {
      ownerId: uid,
      targetStationId: safeTargetId,
      targetStationName: input.targetStationName.trim().slice(0, 80) || 'Estação Laser',
      senderInstanceLabel: input.senderInstanceLabel.trim().slice(0, 80) || 'PC Remoto',
      projectName: input.projectName.trim().slice(0, 120) || 'Projeto Remoto',
      materialName: input.materialName.trim().slice(0, 80) || 'MDF 3mm',
      machineName: input.machineName.trim().slice(0, 100) || 'Laser GRBL',
      gcodeText,
      totalLines: executableCount,
      currentLine: 0,
      progressPct: 0,
      estimatedSeconds: Math.max(0, Math.min(864000, Math.round(input.estimatedSeconds || 0))),
      status: 'queued' as RemoteJobStatus,
      controlCommand: 'none' as RemoteControlCommand,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'remoteJobs', jobId), payload);
    const nowIso = new Date().toISOString();
    return {
      ...payload,
      id: jobId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRemoteJobExecution(
  jobId: string,
  patch: {
    status: RemoteJobStatus;
    currentLine: number;
    progressPct: number;
    controlCommand?: RemoteControlCommand;
    errorMessage?: string;
    markFinished?: boolean;
  }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(jobId);
  const path = `remoteJobs/${safeId}`;
  try {
    const updateData: Record<string, unknown> = {
      status: patch.status,
      currentLine: Math.max(0, Math.min(200000, Math.round(patch.currentLine))),
      progressPct: Math.max(0, Math.min(100, Math.round(patch.progressPct))),
      updatedAt: serverTimestamp(),
    };
    if (patch.controlCommand !== undefined) {
      updateData.controlCommand = patch.controlCommand;
    }
    if (patch.errorMessage) {
      updateData.errorMessage = patch.errorMessage.trim().slice(0, 300);
    }
    if (patch.markFinished) {
      updateData.finishedAt = serverTimestamp();
    }
    await updateDoc(doc(db, 'remoteJobs', safeId), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendRemoteJobControlCommand(
  jobId: string,
  command: RemoteControlCommand
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(jobId);
  const path = `remoteJobs/${safeId}`;
  try {
    await updateDoc(doc(db, 'remoteJobs', safeId), {
      controlCommand: command,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRemoteCutJob(jobId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(jobId);
  const path = `remoteJobs/${safeId}`;
  try {
    await deleteDoc(doc(db, 'remoteJobs', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Reliably cancels a remote job AND removes it from the active queue so stuck or cancelled
 * jobs never linger or block the station.
 */
export async function cancelAndRemoveRemoteCutJob(
  jobId: string,
  notifyRunningHostFirst = true
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(jobId);
  if (notifyRunningHostFirst) {
    try {
      await updateDoc(doc(db, 'remoteJobs', safeId), {
        controlCommand: 'cancel',
        status: 'cancelled',
        finishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Job may already be terminal or offline — proceed directly to delete
    }
    // Brief window so an online Host PC listener picks up the cancel signal before deletion
    await new Promise((r) => window.setTimeout(r, 450));
  }
  try {
    await deleteDoc(doc(db, 'remoteJobs', safeId));
  } catch {
    // Host may have already deleted it upon receiving cancel
  }
}

export async function deleteRemoteCutStation(stationId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(stationId);
  const path = `remoteStations/${safeId}`;
  try {
    await deleteDoc(doc(db, 'remoteStations', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  // Best-effort cleanup of auxiliary live-feed & synced workspace documents for this station
  try {
    await deleteDoc(doc(db, 'remoteLiveFeeds', safeId));
  } catch {
    // ignore if absent
  }
  try {
    await deleteDoc(doc(db, 'remoteWorkspaces', safeId));
  } catch {
    // ignore if absent
  }
}

export async function listAllRemoteStationsForAdmin(): Promise<RemoteCutStation[]> {
  const path = 'remoteStations';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapRemoteStationDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllRemoteJobsForAdmin(maxRows = 60): Promise<RemoteCutJob[]> {
  const path = 'remoteJobs';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(Math.max(10, Math.min(120, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapRemoteJobDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function cancelRemoteJobByAdmin(jobId: string): Promise<void> {
  const safeId = sanitizeId(jobId);
  const path = `remoteJobs/${safeId}`;
  try {
    await updateDoc(doc(db, 'remoteJobs', safeId), {
      status: 'cancelled',
      controlCommand: 'cancel',
      finishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Global App Access Gate Configuration (Admin-controlled mandatory login)
// ============================================================================

export const DEFAULT_APP_ACCESS_CONFIG: AppAccessConfig = {
  requireLoginToOpen: false,
  allowNewSignups: true,
  gateHeadline: 'Acesso Restrito · Cut And Grave',
  gateMessage:
    'Faça login com sua conta para abrir o estúdio CAD/CAM e operar suas máquinas laser.',
};

function mapAppAccessConfig(data: Record<string, unknown>): AppAccessConfig {
  return {
    requireLoginToOpen: Boolean(data.requireLoginToOpen),
    allowNewSignups: data.allowNewSignups === undefined ? true : Boolean(data.allowNewSignups),
    gateHeadline:
      typeof data.gateHeadline === 'string' && data.gateHeadline.trim()
        ? data.gateHeadline.trim().slice(0, 100)
        : DEFAULT_APP_ACCESS_CONFIG.gateHeadline,
    gateMessage:
      typeof data.gateMessage === 'string' && data.gateMessage.trim()
        ? data.gateMessage.trim().slice(0, 300)
        : DEFAULT_APP_ACCESS_CONFIG.gateMessage,
    updatedAt: data.updatedAt ? toIsoDate(data.updatedAt) : undefined,
  };
}

export function subscribeAppAccessConfig(
  cb: (config: AppAccessConfig) => void,
  onReady?: () => void
): Unsubscribe {
  const ref = doc(db, 'appConfig', 'access');
  let settled = false;
  const markReady = () => {
    if (!settled) {
      settled = true;
      onReady?.();
    }
  };

  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        cb(mapAppAccessConfig(snap.data() as Record<string, unknown>));
      } else {
        cb(DEFAULT_APP_ACCESS_CONFIG);
      }
      markReady();
    },
    () => {
      // Fall back safely if offline or rules not yet deployed
      cb(DEFAULT_APP_ACCESS_CONFIG);
      markReady();
    }
  );
}

export async function saveAppAccessConfig(
  config: Omit<AppAccessConfig, 'updatedAt'>
): Promise<void> {
  const path = 'appConfig/access';
  try {
    const headline =
      config.gateHeadline.trim().slice(0, 100) || DEFAULT_APP_ACCESS_CONFIG.gateHeadline;
    const message =
      config.gateMessage.trim().slice(0, 300) || DEFAULT_APP_ACCESS_CONFIG.gateMessage;
    await setDoc(doc(db, 'appConfig', 'access'), {
      requireLoginToOpen: Boolean(config.requireLoginToOpen),
      allowNewSignups: Boolean(config.allowNewSignups),
      gateHeadline: headline,
      gateMessage: message,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const MAX_REMOTE_WORKSPACE_JSON_CHARS = 630000;

/**
 * Serializes full workspace snapshot safely under Firestore's 650KB blueprint cap.
 * If oversized (e.g. huge embedded raster previews), strips heavy base64 preview blobs first
 * while keeping vector paths, dimensions, positions, and all machine/material/layer settings intact.
 */
export function serializeWorkspacePayloadSafely(data: RemoteWorkspaceSnapshotData): string {
  const round2 = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
  let json = JSON.stringify(data);
  if (json.length <= MAX_REMOTE_WORKSPACE_JSON_CHARS) return json;

  // Compact step 1: drop oversized inline raster previews (>30KB) while keeping vector geometry
  const compactData: RemoteWorkspaceSnapshotData = {
    ...data,
    artworkElements: data.artworkElements.map((a) => ({
      ...a,
      materialPreviewDataUrl:
        a.materialPreviewDataUrl && a.materialPreviewDataUrl.length > 30000
          ? undefined
          : a.materialPreviewDataUrl,
      previewDataUrl:
        a.previewDataUrl && a.previewDataUrl.length > 30000 ? undefined : a.previewDataUrl,
      sourceDataUrl:
        a.sourceDataUrl && a.sourceDataUrl.length > 30000 ? undefined : a.sourceDataUrl,
    })),
    panels: data.panels.map((p) => ({
      ...p,
      nestedX: round2(p.nestedX),
      nestedY: round2(p.nestedY),
      widthMm: round2(p.widthMm),
      heightMm: round2(p.heightMm),
      paths: p.paths.map((pt) => ({
        ...pt,
        points: pt.points.map((v) => ({ x: round2(v.x), y: round2(v.y) })),
      })),
    })),
  };
  json = JSON.stringify(compactData);
  if (json.length <= MAX_REMOTE_WORKSPACE_JSON_CHARS) return json;

  // Compact step 2: decimate ultra-dense polylines while preserving full silhouette & config
  const decimated: RemoteWorkspaceSnapshotData = {
    ...compactData,
    artworkElements: compactData.artworkElements.map((a) => ({
      ...a,
      materialPreviewDataUrl: undefined,
      previewDataUrl: undefined,
      sourceDataUrl: undefined,
    })),
    panels: compactData.panels.map((p) => ({
      ...p,
      paths: p.paths.map((pt) => {
        if (pt.points.length <= 40) return pt;
        const step = Math.max(2, Math.ceil(pt.points.length / 80));
        const sampled = pt.points.filter((_, idx) => idx % step === 0 || idx === pt.points.length - 1);
        return { ...pt, points: sampled };
      }),
    })),
  };
  json = JSON.stringify(decimated);
  return json.length <= MAX_REMOTE_WORKSPACE_JSON_CHARS
    ? json
    : JSON.stringify({
        ...decimated,
        panels: decimated.panels.slice(0, 20),
      });
}

function mapRemoteStationWorkspaceDoc(
  stationId: string,
  data: Record<string, unknown>
): RemoteStationWorkspaceDoc {
  return {
    stationId,
    ownerId: String(data.ownerId ?? ''),
    updatedByInstanceId: String(data.updatedByInstanceId ?? ''),
    updatedByLabel: String(data.updatedByLabel ?? 'Estação'),
    revision: Number(data.revision ?? 1),
    projectName: String(data.projectName ?? 'Projeto'),
    workspaceJson: String(data.workspaceJson ?? '{}'),
    pendingActionJson:
      typeof data.pendingActionJson === 'string' ? data.pendingActionJson : undefined,
    lastHandledActionId:
      typeof data.lastHandledActionId === 'string' ? data.lastHandledActionId : undefined,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

export async function getRemoteStationWorkspace(
  stationId: string
): Promise<RemoteStationWorkspaceDoc | null> {
  if (!auth.currentUser?.uid) return null;
  const safeId = sanitizeId(stationId);
  const path = `remoteWorkspaces/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'remoteWorkspaces', safeId));
    if (!snap.exists()) return null;
    return mapRemoteStationWorkspaceDoc(safeId, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function upsertRemoteStationWorkspace(input: {
  stationId: string;
  updatedByInstanceId: string;
  updatedByLabel: string;
  revision: number;
  data: RemoteWorkspaceSnapshotData;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(input.stationId);
  const path = `remoteWorkspaces/${safeId}`;
  const workspaceJson = serializeWorkspacePayloadSafely(input.data);
  const safeRev = Math.max(1, Math.min(100000000, Math.round(input.revision) || 1));
  const safeProjectName = input.data.projectName.trim().slice(0, 120) || 'Projeto Laser';
  const safeUpdaterId = input.updatedByInstanceId.trim().slice(0, 80) || 'inst_default';
  const safeUpdaterLabel = input.updatedByLabel.trim().slice(0, 80) || 'Estação Laser';

  try {
    const ref = doc(db, 'remoteWorkspaces', safeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        updatedByInstanceId: safeUpdaterId,
        updatedByLabel: safeUpdaterLabel,
        revision: safeRev,
        projectName: safeProjectName,
        workspaceJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        stationId: safeId,
        updatedByInstanceId: safeUpdaterId,
        updatedByLabel: safeUpdaterLabel,
        revision: safeRev,
        projectName: safeProjectName,
        workspaceJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sendRemoteWorkspaceAction(
  stationId: string,
  action: RemoteLiveAction
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(stationId);
  const path = `remoteWorkspaces/${safeId}`;
  const pendingActionJson = JSON.stringify(action).slice(0, 1950);
  try {
    const ref = doc(db, 'remoteWorkspaces', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      pendingActionJson,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acknowledgeRemoteWorkspaceAction(
  stationId: string,
  actionId: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(stationId);
  const path = `remoteWorkspaces/${safeId}`;
  try {
    const ref = doc(db, 'remoteWorkspaces', safeId);
    await updateDoc(ref, {
      lastHandledActionId: actionId.slice(0, 80),
      pendingActionJson: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeRemoteStationWorkspace(
  stationId: string,
  cb: (docState: RemoteStationWorkspaceDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeId = sanitizeId(stationId);
  const path = `remoteWorkspaces/${safeId}`;
  return onSnapshot(
    doc(db, 'remoteWorkspaces', safeId),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      cb(mapRemoteStationWorkspaceDoc(safeId, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // already logged
      }
    }
  );
}

// ============================================================================
// Cloud-Relayed Live Remote Webcam & Real-Time Cutting Simulation Feed
// ============================================================================

const MAX_LIVE_FEED_FRAME_CHARS = 140000;
const MAX_LIVE_FEED_GCODE_CHARS = 152000;

export function parseLiveCutMetaFromGcode(gcodeText?: string | null): LiveCutMeta | null {
  if (!gcodeText) return null;
  const firstNewline = gcodeText.indexOf('\n');
  const firstLine = (firstNewline >= 0 ? gcodeText.slice(0, firstNewline) : gcodeText).trim();
  if (!firstLine.startsWith('; @META:')) return null;
  try {
    const parsed = JSON.parse(firstLine.slice('; @META:'.length)) as LiveCutMeta;
    if (parsed && typeof parsed === 'object' && typeof parsed.sheetIndex === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function compactGcodeForLiveFeed(
  lines: string[],
  meta?: LiveCutMeta,
  maxChars: number = MAX_LIVE_FEED_GCODE_CHARS
): string {
  const metaHeader = meta ? `; @META:${JSON.stringify(meta)}` : '';
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('; @PART:')) {
      kept.push(trimmed.slice(0, 120));
      continue;
    }
    const clean = trimmed.split(';')[0].trim();
    if (clean.length > 0) kept.push(clean);
  }

  if (kept.length === 0) {
    return metaHeader.slice(0, maxChars);
  }

  const budget = maxChars - (metaHeader ? metaHeader.length + 1 : 0);
  const joined = kept.join('\n');
  if (joined.length <= budget) {
    return metaHeader ? `${metaHeader}\n${joined}` : joined;
  }

  // Decimate evenly while preserving header/footer, modal commands & @PART tags
  const approxRatio = Math.max(0.05, budget / joined.length);
  const stride = Math.max(2, Math.ceil(1 / approxRatio));
  const out: string[] = [];
  let charCount = 0;
  for (let i = 0; i < kept.length; i++) {
    const line = kept[i];
    const isModal = line.startsWith('; @PART:') || /^(G90|G91|G21|M3|M4|M5|G0\b)/i.test(line);
    if (i < 12 || i >= kept.length - 8 || isModal || i % stride === 0) {
      if (charCount + line.length + 1 > budget) break;
      out.push(line);
      charCount += line.length + 1;
    }
  }
  return metaHeader ? `${metaHeader}\n${out.join('\n')}` : out.join('\n');
}

function mapRemoteLiveFeedDoc(
  stationId: string,
  data: Record<string, unknown>
): RemoteLiveFeedDoc {
  const rawCmd = data.cameraCommand;
  const cameraCommand: RemoteCameraCommand =
    rawCmd === 'start' || rawCmd === 'stop' || rawCmd === 'snapshot' ? rawCmd : 'none';
  return {
    stationId,
    ownerId: String(data.ownerId ?? ''),
    stationName: String(data.stationName ?? 'Estação Laser'),
    cameraActive: Boolean(data.cameraActive),
    frameDataUrl: typeof data.frameDataUrl === 'string' ? data.frameDataUrl : undefined,
    cameraCommand,
    machineConnected: Boolean(data.machineConnected),
    machineStatus: (data.machineStatus as GrblMachineState['status']) ?? 'Offline',
    laserPowerWatts: Number(data.laserPowerWatts ?? 20),
    wposX: Number(data.wposX ?? 0),
    wposY: Number(data.wposY ?? 0),
    wposZ: Number(data.wposZ ?? 0),
    liveSpindleS: Number(data.liveSpindleS ?? 0),
    jobRunning: Boolean(data.jobRunning),
    jobPaused: Boolean(data.jobPaused),
    jobLineCurrent: Number(data.jobLineCurrent ?? 0),
    jobLineTotal: Number(data.jobLineTotal ?? 0),
    progressPct: Number(data.progressPct ?? 0),
    projectName: String(data.projectName ?? 'Projeto Laser'),
    materialName: String(data.materialName ?? 'MDF 3mm'),
    machineName: String(data.machineName ?? 'Laser GRBL'),
    sheetWidthMm: Number(data.sheetWidthMm ?? 400),
    sheetHeightMm: Number(data.sheetHeightMm ?? 400),
    simGcodeCompact:
      typeof data.simGcodeCompact === 'string' ? data.simGcodeCompact : undefined,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

// Cache known existing live feed docs to eliminate redundant Firestore getDoc() reads
const knownLiveFeedDocIds = new Set<string>();

export async function upsertRemoteLiveFeed(input: {
  stationId: string;
  stationName: string;
  cameraActive: boolean;
  frameDataUrl?: string | null;
  clearCameraCommand?: boolean;
  machineConnected: boolean;
  machineStatus: GrblMachineState['status'];
  laserPowerWatts: number;
  wposX: number;
  wposY: number;
  wposZ: number;
  liveSpindleS: number;
  jobRunning: boolean;
  jobPaused: boolean;
  jobLineCurrent: number;
  jobLineTotal: number;
  progressPct: number;
  projectName: string;
  materialName: string;
  machineName: string;
  sheetWidthMm: number;
  sheetHeightMm: number;
  simGcodeCompact?: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(input.stationId);
  const path = `remoteLiveFeeds/${safeId}`;
  const clampNum = (v: number, min: number, max: number, decimals = 2) => {
    const n = Number.isFinite(v) ? v : 0;
    const clamped = Math.max(min, Math.min(max, n));
    const f = Math.pow(10, decimals);
    return Math.round(clamped * f) / f;
  };

  const baseFields: Record<string, unknown> = {
    stationName: input.stationName.trim().slice(0, 80) || 'Estação Laser',
    cameraActive: Boolean(input.cameraActive),
    machineConnected: Boolean(input.machineConnected),
    machineStatus: input.machineStatus,
    laserPowerWatts: clampNum(input.laserPowerWatts, 0, 1000, 1),
    wposX: clampNum(input.wposX, -10000, 10000, 2),
    wposY: clampNum(input.wposY, -10000, 10000, 2),
    wposZ: clampNum(input.wposZ, -1000, 1000, 2),
    liveSpindleS: clampNum(input.liveSpindleS, 0, 100000, 0),
    jobRunning: Boolean(input.jobRunning),
    jobPaused: Boolean(input.jobPaused),
    jobLineCurrent: clampNum(input.jobLineCurrent, 0, 500000, 0),
    jobLineTotal: clampNum(input.jobLineTotal, 0, 500000, 0),
    progressPct: clampNum(input.progressPct, 0, 100, 1),
    projectName: input.projectName.trim().slice(0, 120) || 'Projeto Laser',
    materialName: input.materialName.trim().slice(0, 80) || 'MDF 3mm',
    machineName: input.machineName.trim().slice(0, 100) || 'Laser GRBL',
    sheetWidthMm: clampNum(input.sheetWidthMm, 10, 5000, 1),
    sheetHeightMm: clampNum(input.sheetHeightMm, 10, 5000, 1),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.frameDataUrl === 'string' && input.frameDataUrl.length <= MAX_LIVE_FEED_FRAME_CHARS) {
    baseFields.frameDataUrl = input.frameDataUrl;
  } else if (input.frameDataUrl === null) {
    baseFields.frameDataUrl = deleteField();
  }

  if (
    typeof input.simGcodeCompact === 'string' &&
    input.simGcodeCompact.length <= MAX_LIVE_FEED_GCODE_CHARS
  ) {
    baseFields.simGcodeCompact = input.simGcodeCompact;
  }

  try {
    const ref = doc(db, 'remoteLiveFeeds', safeId);
    if (knownLiveFeedDocIds.has(safeId)) {
      if (input.clearCameraCommand) {
        baseFields.cameraCommand = 'none';
      }
      try {
        await updateDoc(ref, baseFields);
        return;
      } catch {
        knownLiveFeedDocIds.delete(safeId);
      }
    }

    const snap = await getDoc(ref);
    if (snap.exists()) {
      knownLiveFeedDocIds.add(safeId);
      if (input.clearCameraCommand) {
        baseFields.cameraCommand = 'none';
      }
      await updateDoc(ref, baseFields);
    } else {
      const createPayload: Record<string, unknown> = {
        ...baseFields,
        ownerId: uid,
        stationId: safeId,
        cameraCommand: 'none',
        createdAt: serverTimestamp(),
      };
      if (input.frameDataUrl === null) {
        delete createPayload.frameDataUrl;
      }
      await setDoc(ref, createPayload);
      knownLiveFeedDocIds.add(safeId);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sendRemoteCameraCommand(
  stationId: string,
  command: RemoteCameraCommand,
  fallbackMeta?: {
    stationName?: string;
    machineName?: string;
    projectName?: string;
    materialName?: string;
  }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(stationId);
  const path = `remoteLiveFeeds/${safeId}`;
  try {
    const ref = doc(db, 'remoteLiveFeeds', safeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        cameraCommand: command,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        stationId: safeId,
        stationName: (fallbackMeta?.stationName || 'Estação Laser').slice(0, 80),
        cameraActive: false,
        cameraCommand: command,
        machineConnected: false,
        machineStatus: 'Offline',
        laserPowerWatts: 20,
        wposX: 0,
        wposY: 0,
        wposZ: 0,
        liveSpindleS: 0,
        jobRunning: false,
        jobPaused: false,
        jobLineCurrent: 0,
        jobLineTotal: 0,
        progressPct: 0,
        projectName: (fallbackMeta?.projectName || 'Projeto Laser').slice(0, 120),
        materialName: (fallbackMeta?.materialName || 'MDF 3mm').slice(0, 80),
        machineName: (fallbackMeta?.machineName || 'Laser GRBL').slice(0, 100),
        sheetWidthMm: 400,
        sheetHeightMm: 400,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeRemoteLiveFeed(
  stationId: string,
  cb: (feed: RemoteLiveFeedDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safeId = sanitizeId(stationId);
  const path = `remoteLiveFeeds/${safeId}`;
  return onSnapshot(
    doc(db, 'remoteLiveFeeds', safeId),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      cb(mapRemoteLiveFeedDoc(safeId, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // already logged
      }
    }
  );
}

export function subscribeMyRemoteLiveFeeds(
  uid: string,
  cb: (feeds: RemoteLiveFeedDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'remoteLiveFeeds';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    limit(15)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapRemoteLiveFeedDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      cb(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // already logged
      }
    }
  );
}




