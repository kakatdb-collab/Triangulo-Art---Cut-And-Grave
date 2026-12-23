import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  Eye,
  Layers,
  LayoutGrid,
  Move3d,
  RotateCcw,
  RotateCw,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CadPanel,
  FitMode,
  MaterialPreset,
  PanelLidAnimation3D,
  PanelTransform3D,
  Point2D,
  ThemeId,
} from '../types/cad';
import { getPanelSheetTransform, toCanonicalPoint } from '../engine/cadToolsEngine';
import {
  applyPanel3DNudge,
  applyPanel3DRotateStep,
  ensurePanelTransform3D,
  layPanelFlat3D,
  ReassemblyMode,
  snapPanelToFloor3D,
  standPanelUpright3D,
} from '../engine/projectReassembler';

export interface Viewport3DHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  toggleLidOpen: () => void;
  toggleExplode: () => void;
}

interface Viewport3DProps {
  panels: CadPanel[];
  material: MaterialPreset;
  fitMode: FitMode;
  kerfCompensation: boolean;
  theme: ThemeId;
  boxDims?: { widthMm: number; depthMm: number; heightMm: number };
  selectedPanelId?: string | null;
  onSelectPanel?: (panelId: string | null) => void;
  onUpdatePanel3D?: (panelId: string, transform3D: PanelTransform3D) => void;
  onAutoReassemble3D?: (mode: ReassemblyMode) => void;
  onAutoNest2D?: () => void;
  reassemblySummary?: string | null;
  onApplyPatternToFace?: (panelId: string) => void;
  onAddTextToFace?: (panelId: string) => void;
  onRotateFace2D?: (panelId: string) => void;
  onOpenSlotResizer?: () => void;
}

type CameraPreset = 'iso' | 'front' | 'top' | 'joint';

interface AssemblyItem {
  pivotGroup: THREE.Group;
  pivotBasePos: THREE.Vector3;
  explodeVec: THREE.Vector3;
  lidAnim?: {
    kind: PanelLidAnimation3D['kind'];
    openAngleRad: number;
    openSlideVec: THREE.Vector3;
  };
}

// Reusable scratch vector to keep the render loop 100% allocation-free
const _tmpSlide = new THREE.Vector3();

function smoothstep01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function createProceduralWoodTexture(baseHex: string, category: MaterialPreset['category']): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  if (category === 'mdf' || category === 'cardboard') {
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const alpha = Math.random() * 0.075;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(45,25,10,${alpha})`;
      ctx.fillRect(x, y, 2, 1);
    }
  } else if (category === 'plywood' || category === 'leather') {
    for (let y = 0; y < size; y += 3) {
      ctx.strokeStyle = y % 9 === 0 ? 'rgba(60, 32, 12, 0.14)' : 'rgba(255, 240, 220, 0.07)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.04 + y * 0.1) * 2.2);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.13)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDimensionBadgeSprite(label: string, isLightTheme: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 224;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;

  const r = 14;
  const padX = 12;
  const padY = 10;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;

  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isLightTheme ? 'rgba(148, 163, 184, 0.65)' : 'rgba(100, 116, 139, 0.55)';
  ctx.stroke();

  ctx.font = '600 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isLightTheme ? '#0f172a' : '#e2e8f0';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(28, 9, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function buildDimensionGuides(
  dims: { widthMm: number; depthMm: number; heightMm: number },
  isLightTheme: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'dimension-guides';

  const W = dims.widthMm;
  const D = dims.depthMm;
  const H = dims.heightMm;
  const offset = 15;
  const tick = 3.2;

  const lineMat = new THREE.LineBasicMaterial({
    color: isLightTheme ? 0x64748b : 0x94a3b8,
    transparent: true,
    opacity: 0.72,
  });

  const addSeg = (a: THREE.Vector3, b: THREE.Vector3) => {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    group.add(new THREE.Line(geo, lineMat));
  };

  // 1. Width (X) along front edge (+Z + offset)
  const wz = D / 2 + offset;
  addSeg(new THREE.Vector3(-W / 2, 0.4, wz), new THREE.Vector3(W / 2, 0.4, wz));
  addSeg(new THREE.Vector3(-W / 2, 0.4, D / 2 + 3), new THREE.Vector3(-W / 2, 0.4, wz + tick));
  addSeg(new THREE.Vector3(W / 2, 0.4, D / 2 + 3), new THREE.Vector3(W / 2, 0.4, wz + tick));
  const wSprite = createDimensionBadgeSprite(`${Math.round(W)} mm`, isLightTheme);
  wSprite.position.set(0, 0.6, wz);
  group.add(wSprite);

  // 2. Depth (Z) along left edge (-X - offset)
  const dx = -W / 2 - offset;
  addSeg(new THREE.Vector3(dx, 0.4, -D / 2), new THREE.Vector3(dx, 0.4, D / 2));
  addSeg(new THREE.Vector3(-W / 2 - 3, 0.4, -D / 2), new THREE.Vector3(dx - tick, 0.4, -D / 2));
  addSeg(new THREE.Vector3(-W / 2 - 3, 0.4, D / 2), new THREE.Vector3(dx - tick, 0.4, D / 2));
  const dSprite = createDimensionBadgeSprite(`${Math.round(D)} mm`, isLightTheme);
  dSprite.position.set(dx, 0.6, 0);
  group.add(dSprite);

  // 3. Height (Y) along right-front corner (+X + offset, +Z)
  const hx = W / 2 + offset;
  const hz = D / 2;
  addSeg(new THREE.Vector3(hx, 0, hz), new THREE.Vector3(hx, H, hz));
  addSeg(new THREE.Vector3(W / 2 + 3, 0, hz), new THREE.Vector3(hx + tick, 0, hz));
  addSeg(new THREE.Vector3(W / 2 + 3, H, hz), new THREE.Vector3(hx + tick, H, hz));
  const hSprite = createDimensionBadgeSprite(`${Math.round(H)} mm`, isLightTheme);
  hSprite.position.set(hx + 3, H / 2, hz);
  group.add(hSprite);

  return group;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (mat) {
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        const spriteMat = m as THREE.SpriteMaterial;
        if (spriteMat.map) {
          spriteMat.map.dispose();
        }
        m.dispose();
      }
    }
  });
}

function buildPanelMesh(
  panel: CadPanel,
  thicknessMm: number,
  faceMat: THREE.Material,
  edgeMat: THREE.Material,
  engraveMat: THREE.LineBasicMaterial,
  kerfOverlayColor: number | null,
  isSelected: boolean,
  clickableOut: THREE.Object3D[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = panel.id;

  const cutPaths = panel.paths.filter((p) => p.role === 'cut' && p.points.length >= 3);
  const outer = cutPaths.find((p) => !p.isHole) || cutPaths[0];

  const st = getPanelSheetTransform(panel);
  const toLocal3D = (pt: Point2D): { lx: number; ly: number } => {
    const c = toCanonicalPoint(pt, st);
    return { lx: c.x, ly: -c.y };
  };

  if (outer) {
    const shape = new THREE.Shape();
    outer.points.forEach((pt, idx) => {
      const { lx, ly } = toLocal3D(pt);
      if (idx === 0) shape.moveTo(lx, ly);
      else shape.lineTo(lx, ly);
    });
    shape.closePath();

    let holeCount = 0;
    for (const holePath of cutPaths) {
      if (holePath === outer) continue;
      if (holePath.points.length < 3) continue;
      if (holeCount >= 240) break;
      const hole = new THREE.Path();
      holePath.points.forEach((pt, idx) => {
        const { lx, ly } = toLocal3D(pt);
        if (idx === 0) hole.moveTo(lx, ly);
        else hole.lineTo(lx, ly);
      });
      hole.closePath();
      shape.holes.push(hole);
      holeCount++;
    }

    // Crisp zero-bevel laser-cut extrusion so interlocking joints close 100% flush with 0.00 mm gap
    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: thicknessMm,
      bevelEnabled: false,
    });
    extrudeGeo.translate(0, 0, -thicknessMm / 2);

    const mesh = new THREE.Mesh(extrudeGeo, [faceMat, edgeMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.panelId = panel.id;
    clickableOut.push(mesh);
    group.add(mesh);

    const edgesGeo = new THREE.EdgesGeometry(extrudeGeo, 28);
    const edgeColor = isSelected ? 0x38bdf8 : kerfOverlayColor ?? 0x26140a;
    const edgeLine = new THREE.LineSegments(
      edgesGeo,
      new THREE.LineBasicMaterial({
        color: edgeColor,
        transparent: true,
        opacity: isSelected ? 1.0 : kerfOverlayColor ? 0.92 : 0.42,
      })
    );
    group.add(edgeLine);
  }

  // Render engraved / score vector lines cleanly on outer face
  for (const p of panel.paths) {
    if (p.role === 'cut' || p.points.length < 2) continue;
    const pts3 = p.points.map((pt) => {
      const { lx, ly } = toLocal3D(pt);
      return new THREE.Vector3(lx, ly, thicknessMm / 2 + 0.1);
    });
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts3);
    const line = new THREE.Line(lineGeo, engraveMat);
    group.add(line);
  }

  return group;
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    panels,
    material,
    fitMode,
    kerfCompensation,
    theme,
    boxDims,
    selectedPanelId,
    onSelectPanel,
    onUpdatePanel3D,
    onAutoReassemble3D,
    onAutoNest2D,
    reassemblySummary,
    onApplyPatternToFace,
    onAddTextToFace,
    onRotateFace2D,
    onOpenSlotResizer,
  },
  ref
) {
  const mountRef = useRef<HTMLDivElement>(null);
  // Start 100% assembled (0% explode, closed lid) for exact zero-gap preview
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [lidOpen, setLidOpen] = useState(false);
  const [showKerfMap, setShowKerfMap] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [reassembleDrawerOpen, setReassembleDrawerOpen] = useState(false);
  const [nudgeStepMm, setNudgeStepMm] = useState<number>(5);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');

  const hasLidPanel = panels.some((p) => p.id === 'panel-lid' || Boolean(p.transform3D?.lidAnimation));
  const hasReassemblyTools = Boolean(onAutoReassemble3D || onUpdatePanel3D);
  const activePanel =
    panels.find((p) => p.id === selectedPanelId) ?? (panels.length > 0 ? panels[0] : null);
  const activeTransform = activePanel
    ? ensurePanelTransform3D(activePanel, material.thicknessMm)
    : null;

  const explodeTargetRef = useRef(explodeFactor);
  explodeTargetRef.current = explodeFactor;

  const lidOpenTargetRef = useRef(lidOpen ? 1 : 0);
  lidOpenTargetRef.current = lidOpen ? 1 : 0;

  const onSelectPanelRef = useRef(onSelectPanel);
  onSelectPanelRef.current = onSelectPanel;
  const clickableMeshesRef = useRef<THREE.Object3D[]>([]);

  const camTargetPosRef = useRef<THREE.Vector3 | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const assemblyItemsRef = useRef<AssemblyItem[]>([]);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const assemblyRootRef = useRef<THREE.Group | null>(null);
  const dimsRootRef = useRef<THREE.Group | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  // Initialize Three.js WebGLRenderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, container.clientWidth / Math.max(1, container.clientHeight), 1, 3000);
    camera.position.set(165, 138, 192);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.55);
    keyLight.position.set(160, 260, 140);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -220;
    keyLight.shadow.camera.right = 220;
    keyLight.shadow.camera.top = 220;
    keyLight.shadow.camera.bottom = -220;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-180, 120, -160);
    scene.add(rimLight);

    const gridHelper = new THREE.GridHelper(480, 24, 0x64748b, 0x334155);
    gridHelper.position.y = -0.25;
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.28;
    scene.add(gridHelper);

    const shadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.08;
    scene.add(shadowPlane);

    const assemblyRoot = new THREE.Group();
    scene.add(assemblyRoot);
    assemblyRootRef.current = assemblyRoot;

    const dimsRoot = new THREE.Group();
    scene.add(dimsRoot);
    dimsRootRef.current = dimsRoot;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 32, 0);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 45;
    controls.maxDistance = 900;
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      camTargetPosRef.current = null;
    });

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let currentExplode = explodeTargetRef.current;
    let currentLidOpen = lidOpenTargetRef.current;
    let lastTs = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.1, (now - lastTs) / 1000);
        lastTs = now;

        let needsMore = false;

        // Smooth exponential damping for exploded view ("Separar")
        const targetExp = explodeTargetRef.current;
        if (Math.abs(currentExplode - targetExp) > 0.0015) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExp, 9.5, dt);
          needsMore = true;
        } else {
          currentExplode = targetExp;
        }

        // Smooth exponential damping for lid opening ("Abrir Tampa")
        const targetLid = lidOpenTargetRef.current;
        if (Math.abs(currentLidOpen - targetLid) > 0.0015) {
          currentLidOpen = THREE.MathUtils.damp(currentLidOpen, targetLid, 8.5, dt);
          needsMore = true;
        } else {
          currentLidOpen = targetLid;
        }

        for (const item of assemblyItemsRef.current) {
          item.pivotGroup.position.copy(item.pivotBasePos).addScaledVector(item.explodeVec, currentExplode);

          if (item.lidAnim) {
            if (item.lidAnim.kind === 'hinged') {
              const eased = smoothstep01(currentLidOpen);
              item.pivotGroup.rotation.set(item.lidAnim.openAngleRad * eased, 0, 0);
            } else if (item.lidAnim.kind === 'sliding') {
              const eased = smoothstep01(currentLidOpen);
              _tmpSlide.copy(item.lidAnim.openSlideVec).multiplyScalar(eased);
              item.pivotGroup.position.add(_tmpSlide);
              item.pivotGroup.rotation.set(0, 0, 0);
            } else {
              // Lift-off finger-joint lid: rise cleanly out of notches BEFORE tilting
              const liftU = smoothstep01(currentLidOpen * 1.55);
              const tiltU = smoothstep01((currentLidOpen - 0.35) / 0.65);
              _tmpSlide.copy(item.lidAnim.openSlideVec).multiplyScalar(liftU);
              item.pivotGroup.position.add(_tmpSlide);
              item.pivotGroup.rotation.set(item.lidAnim.openAngleRad * tiltU, 0, 0);
            }
          }
        }

        // Show 3D dimension guides when assembled (hide cleanly while exploded, matching reference video)
        if (dimsRootRef.current) {
          dimsRootRef.current.visible = currentExplode < 0.08;
        }

        // Smooth camera preset transitions
        if (camTargetPosRef.current) {
          camera.position.lerp(camTargetPosRef.current, 1 - Math.exp(-8 * dt));
          if (camera.position.distanceTo(camTargetPosRef.current) < 0.8) {
            camera.position.copy(camTargetPosRef.current);
            camTargetPosRef.current = null;
          } else {
            needsMore = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMore) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Click-to-select piece raycaster (ignores orbit drag movements > 5px)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!onSelectPanelRef.current) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshesRef.current, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData?.panelId as string | undefined;
        if (hitId) onSelectPanelRef.current(hitId);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    requestRender();

    return () => {
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (assemblyRootRef.current) {
        while (assemblyRootRef.current.children.length > 0) {
          const ch = assemblyRootRef.current.children[0];
          disposeObject3D(ch);
          assemblyRootRef.current.remove(ch);
        }
      }
      if (dimsRootRef.current) {
        while (dimsRootRef.current.children.length > 0) {
          const ch = dimsRootRef.current.children[0];
          disposeObject3D(ch);
          dimsRootRef.current.remove(ch);
        }
      }
      controls.dispose();
      envTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update background & fog on theme switch
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const bgHex = theme === 'drafting-light' ? 0xf3f5f8 : theme === 'minimal-dark' ? 0x09090b : 0x0b1019;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.0012);
    requestRenderRef.current();
  }, [theme]);

  // Rebuild 3D dimension callouts when box dimensions or theme change
  useEffect(() => {
    const dimsRoot = dimsRootRef.current;
    if (!dimsRoot) return;

    while (dimsRoot.children.length > 0) {
      const child = dimsRoot.children[0];
      disposeObject3D(child);
      dimsRoot.remove(child);
    }

    if (boxDims) {
      const guides = buildDimensionGuides(boxDims, theme === 'drafting-light');
      dimsRoot.add(guides);
    }
    requestRenderRef.current();
  }, [boxDims, theme]);

  // Reset lidOpen automatically if the active model has no lid panel
  useEffect(() => {
    if (!hasLidPanel && lidOpen) {
      setLidOpen(false);
    }
  }, [hasLidPanel, lidOpen]);

  // Rebuild extruded 3D panels whenever geometry, material, or kerf overlay changes
  useEffect(() => {
    const root = assemblyRootRef.current;
    const renderer = rendererRef.current;
    if (!root || !renderer) return;

    while (root.children.length > 0) {
      const child = root.children[0];
      disposeObject3D(child);
      root.remove(child);
    }

    const woodTex = createProceduralWoodTexture(material.colorHex, material.category);
    woodTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const isAcrylic = material.category === 'acrylic';
    const faceMat = new THREE.MeshPhysicalMaterial({
      map: isAcrylic ? null : woodTex,
      color: new THREE.Color(material.colorHex),
      roughness: isAcrylic ? 0.16 : 0.72,
      metalness: isAcrylic ? 0.05 : 0.02,
      clearcoat: isAcrylic ? 0.9 : 0.04,
      transparent: (material.opacity ?? 1) < 0.99,
      opacity: material.opacity ?? 1,
    });

    const edgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(material.edgeBurnHex),
      roughness: isAcrylic ? 0.25 : 0.92,
      metalness: 0.0,
    });

    const engraveMat = new THREE.LineBasicMaterial({ color: 0x3b2210 });

    const kerfOverlayColor = !showKerfMap
      ? null
      : !kerfCompensation
      ? 0xf59e0b
      : fitMode === 'press'
      ? 0x16a34a
      : fitMode === 'slip'
      ? 0x3b82f6
      : 0x10b981;

    const items: AssemblyItem[] = [];
    const clickables: THREE.Object3D[] = [];

    panels.forEach((panel, idx) => {
      const isSelected = Boolean(selectedPanelId && panel.id === selectedPanelId);
      const meshGroup = buildPanelMesh(
        panel,
        material.thicknessMm,
        faceMat,
        edgeMat,
        engraveMat,
        kerfOverlayColor,
        isSelected,
        clickables
      );

      const t3 = panel.transform3D;
      const basePos = t3
        ? new THREE.Vector3(t3.position[0], t3.position[1], t3.position[2])
        : new THREE.Vector3((idx % 3) * 110 - 110, material.thicknessMm / 2, Math.floor(idx / 3) * 90);
      const explodeVec = t3
        ? new THREE.Vector3(t3.explodeVector[0], t3.explodeVector[1], t3.explodeVector[2])
        : new THREE.Vector3(0, idx * 14, 0);

      if (t3) {
        meshGroup.rotation.set(t3.rotation[0], t3.rotation[1], t3.rotation[2]);
      } else {
        meshGroup.rotation.set(-Math.PI / 2, 0, 0);
      }

      const pivotGroup = new THREE.Group();
      pivotGroup.name = `${panel.id}-pivot`;

      let pivotBasePos = basePos.clone();
      let lidAnim: AssemblyItem['lidAnim'];

      if (t3?.lidAnimation) {
        const anim = t3.lidAnimation;
        pivotBasePos = anim.pivotWorld
          ? new THREE.Vector3(anim.pivotWorld[0], anim.pivotWorld[1], anim.pivotWorld[2])
          : basePos.clone();
        meshGroup.position.copy(basePos).sub(pivotBasePos);
        lidAnim = {
          kind: anim.kind,
          openAngleRad: anim.openAngleRad ?? -1.6,
          openSlideVec: anim.openSlideVec
            ? new THREE.Vector3(anim.openSlideVec[0], anim.openSlideVec[1], anim.openSlideVec[2])
            : new THREE.Vector3(0, 32, 0),
        };
      } else if (panel.id === 'panel-lid') {
        // Fallback animation for imported/legacy lid panels without explicit lidAnimation metadata
        meshGroup.position.set(0, 0, 0);
        lidAnim = {
          kind: 'lift',
          openAngleRad: -0.45,
          openSlideVec: new THREE.Vector3(0, 34, 0),
        };
      } else {
        meshGroup.position.set(0, 0, 0);
      }

      pivotGroup.add(meshGroup);
      pivotGroup.position.copy(pivotBasePos).addScaledVector(explodeVec, explodeTargetRef.current);
      root.add(pivotGroup);

      items.push({
        pivotGroup,
        pivotBasePos,
        explodeVec,
        lidAnim,
      });
    });

    assemblyItemsRef.current = items;
    clickableMeshesRef.current = clickables;
    requestRenderRef.current();

    return () => {
      woodTex.dispose();
    };
  }, [panels, material, fitMode, kerfCompensation, showKerfMap, selectedPanelId]);

  useEffect(() => {
    requestRenderRef.current();
  }, [explodeFactor, lidOpen]);

  const handleToggleLidOpen = () => {
    if (!hasLidPanel) return;
    setLidOpen((prev) => {
      const next = !prev;
      if (next && explodeFactor > 0.02) {
        setExplodeFactor(0);
      }
      return next;
    });
  };

  const isPulledApart = explodeFactor > 0.05;

  const handleTogglePullApart = () => {
    if (isPulledApart) {
      setExplodeFactor(0);
    } else {
      if (lidOpen) setLidOpen(false);
      setExplodeFactor(1.0);
    }
  };

  const zoomCameraBy = (scaleFactor: number) => {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return;
    const offset = cam.position.clone().sub(controls.target);
    const nextLen = Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * scaleFactor));
    offset.setLength(nextLen);
    camTargetPosRef.current = controls.target.clone().add(offset);
    requestRenderRef.current();
  };

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const controls = controlsRef.current;
    if (!controls) return;
    const centerY = boxDims ? boxDims.heightMm * 0.5 : 30;
    controls.target.set(0, centerY, 0);
    if (preset === 'iso') camTargetPosRef.current = new THREE.Vector3(165, 138, 192);
    else if (preset === 'front') camTargetPosRef.current = new THREE.Vector3(0, centerY + 12, 220);
    else if (preset === 'top') camTargetPosRef.current = new THREE.Vector3(0, 255, 22);
    else if (preset === 'joint') camTargetPosRef.current = new THREE.Vector3(82, centerY + 30, 88);
    requestRenderRef.current();
  };

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomCameraBy(0.8),
    zoomOut: () => zoomCameraBy(1.25),
    resetView: () => {
      setLidOpen(false);
      setExplodeFactor(0);
      applyCameraPreset('iso');
    },
    toggleLidOpen: handleToggleLidOpen,
    toggleExplode: handleTogglePullApart,
  }));

  const fitSummary =
    fitMode === 'press'
      ? `Furos ${(material.thicknessMm + 0.05).toFixed(2)} mm · Encaixe Firme (+0,05 mm)`
      : fitMode === 'slip'
      ? `Furos ${(material.thicknessMm + 0.20).toFixed(2)} mm · Encaixe Folgado (+0,20 mm)`
      : `Furos ${(material.thicknessMm + 0.10).toFixed(2)} mm · Folga Leve (+0,10 mm)`;

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal top-left engineering readout (no backdrop-blur over WebGL) */}
      <div
        className="absolute top-3 left-3 px-3 py-1.5 rounded-lg border text-xs flex flex-wrap items-center gap-2"
        style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
      >
        <span className="font-medium">{material.name}</span>
        <span className="text-subtle">·</span>
        <span className="font-mono text-muted tabular-nums">{material.thicknessMm.toFixed(1)} mm</span>
        {boxDims && (
          <>
            <span className="text-subtle">·</span>
            <span className="font-mono text-muted tabular-nums">
              Externo {Math.round(boxDims.widthMm)}×{Math.round(boxDims.depthMm)}×{Math.round(boxDims.heightMm)} mm
            </span>
          </>
        )}
        <span className="text-subtle">·</span>
        <span className="text-muted">{fitSummary}</span>
      </div>

      {/* Direct 3D Face Action Bar (always visible when a face is selected in 3D) */}
      {selectedPanelId &&
        activePanel &&
        (onApplyPatternToFace || onAddTextToFace || onRotateFace2D || onOpenSlotResizer) && (
          <div
            className="absolute top-3 right-3 px-2.5 py-1.5 rounded-lg border shadow-lg text-xs flex flex-wrap items-center gap-1.5 z-10"
            style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
          >
            <span className="text-[11px] font-semibold text-cyan-300 max-w-[140px] truncate mr-0.5">
              {activePanel.label}
            </span>
            {onApplyPatternToFace && (
              <button
                type="button"
                onClick={() => onApplyPatternToFace(activePanel.id)}
                className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-[10.5px] font-medium"
                title="Aplicar pattern nesta face"
              >
                Pattern
              </button>
            )}
            {onAddTextToFace && (
              <button
                type="button"
                onClick={() => onAddTextToFace(activePanel.id)}
                className="px-2 py-0.5 rounded border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 text-[10.5px] font-medium"
                title="Adicionar texto centralizado nesta face"
              >
                + Texto
              </button>
            )}
            {onRotateFace2D && (
              <button
                type="button"
                onClick={() => onRotateFace2D(activePanel.id)}
                className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-[10.5px] font-medium"
                title="Girar peça +90° na chapa 2D"
              >
                Girar 2D +90°
              </button>
            )}
            {onOpenSlotResizer && (
              <button
                type="button"
                onClick={onOpenSlotResizer}
                className="px-2 py-0.5 rounded border border-purple-500/40 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 text-[10.5px] font-medium"
                title="Redimensionar furos, rasgos e abas"
              >
                Encaixes
              </button>
            )}
          </div>
        )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[96%] z-10">
        {dockOpen && reassembleDrawerOpen && hasReassemblyTools && (
          <div
            className="mb-1.5 w-full max-w-[860px] rounded-xl border shadow-xl px-3.5 py-2.5 text-xs space-y-2"
            style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
          >
            {/* Row 1: Auto-Reassembly Modes + 2D Nesting */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold flex items-center gap-1 text-[var(--accent)] mr-1">
                  <Wrench className="w-3.5 h-3.5" />
                  Remontar 3D:
                </span>
                {onAutoReassemble3D &&
                  (
                    [
                      ['auto', 'Auto'],
                      ['box', 'Caixa'],
                      ['slotted', 'Encaixe'],
                      ['stacked', 'Camadas'],
                      ['flat', 'Plano'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setExplodeFactor(0);
                        setLidOpen(false);
                        onAutoReassemble3D(mode);
                      }}
                      className="px-2 py-0.5 rounded border text-[11px] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {label}
                    </button>
                  ))}
                {onAutoNest2D && (
                  <button
                    type="button"
                    onClick={onAutoNest2D}
                    className="px-2 py-0.5 rounded border text-[11px] flex items-center gap-1 text-muted hover:text-[var(--text-primary)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                    title="Reorganizar peças na chapa 2D (Nesting)"
                  >
                    <LayoutGrid className="w-3 h-3" />
                    Nesting 2D
                  </button>
                )}
              </div>
              {reassemblySummary && (
                <span className="text-[10px] text-muted truncate max-w-[260px]" title={reassemblySummary}>
                  {reassemblySummary}
                </span>
              )}
            </div>

            {/* Row 2: Active Piece 3D Fine-Tuning */}
            {activePanel && activeTransform && onUpdatePanel3D && (
              <div
                className="pt-2 border-t flex flex-wrap items-center gap-2"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-center gap-1.5">
                  <Move3d className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <select
                    value={activePanel.id}
                    onChange={(e) => onSelectPanel?.(e.target.value)}
                    aria-label="Selecionar peça para remontar em 3D"
                    className="rounded-md border px-2 py-1 text-[11px] max-w-[175px]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {panels.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({Math.round(p.widthMm)}×{Math.round(p.heightMm)})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Orientation Quick Actions */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePanel3D(activePanel.id, standPanelUpright3D(activePanel, material.thicknessMm))
                    }
                    className="px-2 py-1 rounded border text-[11px] hover:border-[var(--accent)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                    title="Colocar peça em pé (vertical)"
                  >
                    Em Pé
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePanel3D(activePanel.id, layPanelFlat3D(activePanel, material.thicknessMm))
                    }
                    className="px-2 py-1 rounded border text-[11px] hover:border-[var(--accent)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                    title="Deitar peça na mesa (horizontal)"
                  >
                    Deitar
                  </button>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <button
                      key={axis}
                      type="button"
                      onClick={() =>
                        onUpdatePanel3D(
                          activePanel.id,
                          applyPanel3DRotateStep(activePanel, axis, 90, material.thicknessMm)
                        )
                      }
                      className="px-1.5 py-1 rounded border text-[11px] font-mono flex items-center gap-0.5 hover:border-[var(--accent)]"
                      style={{ borderColor: 'var(--border-hairline)' }}
                      title={`Girar 90° no eixo ${axis.toUpperCase()}`}
                    >
                      <RotateCw className="w-3 h-3" />
                      {axis.toUpperCase()}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePanel3D(activePanel.id, snapPanelToFloor3D(activePanel, material.thicknessMm))
                    }
                    className="px-2 py-1 rounded border text-[11px] flex items-center gap-1 hover:border-[var(--accent)]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                    title="Apoiar peça perfeitamente no chão (Y = 0)"
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    Chão
                  </button>
                  {(onApplyPatternToFace || onAddTextToFace || onRotateFace2D || onOpenSlotResizer) && (
                    <span className="h-4 w-px bg-white/10 mx-0.5" />
                  )}
                  {onApplyPatternToFace && (
                    <button
                      type="button"
                      onClick={() => onApplyPatternToFace(activePanel.id)}
                      className="px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-[11px] font-medium"
                      title="Abrir Estúdio de Padrões para aplicar textura nesta face"
                    >
                      Pattern
                    </button>
                  )}
                  {onAddTextToFace && (
                    <button
                      type="button"
                      onClick={() => onAddTextToFace(activePanel.id)}
                      className="px-2 py-1 rounded border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 text-[11px] font-medium"
                      title="Adicionar texto centralizado nesta face"
                    >
                      + Texto
                    </button>
                  )}
                  {onRotateFace2D && (
                    <button
                      type="button"
                      onClick={() => onRotateFace2D(activePanel.id)}
                      className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-[11px] font-medium"
                      title="Girar esta peça +90° na chapa 2D (preservando montagem 3D)"
                    >
                      Girar 2D +90°
                    </button>
                  )}
                  {onOpenSlotResizer && (
                    <button
                      type="button"
                      onClick={onOpenSlotResizer}
                      className="px-2 py-1 rounded border border-purple-500/40 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 text-[11px] font-medium"
                      title="Recalcular furos, rasgos e abas para outra espessura (mm)"
                    >
                      Encaixes
                    </button>
                  )}
                </div>

                {/* Position X / Y / Z (mm) Nudges */}
                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                  <select
                    value={nudgeStepMm}
                    onChange={(e) => setNudgeStepMm(Number(e.target.value))}
                    aria-label="Passo de movimento 3D"
                    className="rounded border px-1.5 py-0.5 text-[10px] font-mono"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value={1}>±1mm</option>
                    <option value={5}>±5mm</option>
                    <option value={10}>±10mm</option>
                  </select>

                  {(['X', 'Y', 'Z'] as const).map((axisLabel, axisIdx) => (
                    <div
                      key={axisLabel}
                      className="flex items-center rounded border overflow-hidden"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <span className="px-1.5 py-0.5 text-[10px] font-mono text-muted">
                        {axisLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePanel3D(
                            activePanel.id,
                            applyPanel3DNudge(
                              activePanel,
                              axisIdx === 0 ? -nudgeStepMm : 0,
                              axisIdx === 1 ? -nudgeStepMm : 0,
                              axisIdx === 2 ? -nudgeStepMm : 0,
                              material.thicknessMm
                            )
                          )
                        }
                        className="px-1.5 py-0.5 text-[11px] hover:bg-[var(--accent-soft)]"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        step={1}
                        value={Math.round(activeTransform.position[axisIdx])}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (!Number.isFinite(val)) return;
                          const nextPos: [number, number, number] = [...activeTransform.position];
                          nextPos[axisIdx] = val;
                          onUpdatePanel3D(activePanel.id, { ...activeTransform, position: nextPos });
                        }}
                        className="w-11 text-center font-mono text-[11px] bg-transparent py-0.5 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePanel3D(
                            activePanel.id,
                            applyPanel3DNudge(
                              activePanel,
                              axisIdx === 0 ? nudgeStepMm : 0,
                              axisIdx === 1 ? nudgeStepMm : 0,
                              axisIdx === 2 ? nudgeStepMm : 0,
                              material.thicknessMm
                            )
                          )
                        }
                        className="px-1.5 py-0.5 text-[11px] hover:bg-[var(--accent-soft)]"
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="px-3 py-1 rounded-t-lg border border-b-0 text-[11px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Ocultar Controles 3D' : 'Mostrar Controles 3D'}
        </button>

        {dockOpen && (
          <div
            className="flex flex-wrap items-center justify-center gap-3.5 px-4 py-2.5 rounded-xl border shadow-lg text-xs"
            style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
          >
            {/* Reference-video toggle switch: Open Lid ("Abrir Tampa") */}
            <button
              type="button"
              role="switch"
              aria-checked={lidOpen}
              disabled={!hasLidPanel}
              onClick={handleToggleLidOpen}
              title={hasLidPanel ? 'Abrir ou fechar tampa com animação' : 'Caixa aberta sem tampa'}
              className={`flex items-center gap-2 whitespace-nowrap select-none transition-opacity ${
                hasLidPanel ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'
              }`}
            >
              <span className="font-medium text-[var(--text-primary)]">Abrir Tampa</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  lidOpen ? 'bg-emerald-500' : 'bg-zinc-600/70'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    lidOpen ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </button>

            {/* Reference-video toggle switch: Pull Apart ("Separar") */}
            <button
              type="button"
              role="switch"
              aria-checked={isPulledApart}
              onClick={handleTogglePullApart}
              title="Separar todas as peças ou unir 100%"
              className="flex items-center gap-2 whitespace-nowrap select-none cursor-pointer"
            >
              <span className="font-medium text-[var(--text-primary)]">Separar</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  isPulledApart ? 'bg-emerald-500' : 'bg-zinc-600/70'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    isPulledApart ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </button>

            <span className="h-4 w-px bg-[var(--border-hairline)]" />

            {/* Fine Exploded View Slider */}
            <label className="flex items-center gap-2 whitespace-nowrap">
              <Layers className="w-3.5 h-3.5 text-muted" />
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.02}
                value={explodeFactor}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (val > 0.05 && lidOpen) setLidOpen(false);
                  setExplodeFactor(val);
                }}
                aria-label="Abertura da vista explodida"
                className="w-20 accent-[var(--accent)]"
              />
              <span className="font-mono tabular-nums w-9 text-right text-muted">
                {Math.round(explodeFactor * 100)}%
              </span>
            </label>

            <span className="h-4 w-px bg-[var(--border-hairline)]" />

            {/* Reassemble 3D Drawer Toggle */}
            {hasReassemblyTools && (
              <>
                <button
                  type="button"
                  onClick={() => setReassembleDrawerOpen((v) => !v)}
                  className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    reassembleDrawerOpen
                      ? 'btn-accent border-transparent'
                      : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                  title="Remontar peças importadas automaticamente ou ajustar posição/rotação 3D"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Remontar 3D
                </button>
                <span className="h-4 w-px bg-[var(--border-hairline)]" />
              </>
            )}

            {/* Kerf Visual Inspection Toggle */}
            <button
              type="button"
              onClick={() => setShowKerfMap((v) => !v)}
              className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                showKerfMap
                  ? 'btn-accent border-transparent'
                  : 'border-hairline text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Mapa Kerf
            </button>

            <span className="h-4 w-px bg-[var(--border-hairline)]" />

            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  ['iso', 'Isométrica'],
                  ['front', 'Frontal'],
                  ['top', 'Topo'],
                  ['joint', 'Junta'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyCameraPreset(id)}
                  className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                    cameraPreset === id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => zoomCameraBy(0.8)}
                className="p-1 rounded-md text-muted hover:text-[var(--text-primary)]"
                title="Aproximar câmera 3D (Ctrl +)"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => zoomCameraBy(1.25)}
                className="p-1 rounded-md text-muted hover:text-[var(--text-primary)]"
                title="Afastar câmera 3D (Ctrl -)"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLidOpen(false);
                  setExplodeFactor(0);
                  applyCameraPreset('iso');
                }}
                className="p-1 rounded-md text-muted hover:text-[var(--text-primary)]"
                title="Fechar tampa, unir 100% e resetar câmera (Ctrl 0)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
