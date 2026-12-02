import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Eye, EyeOff, Layers, Play, RotateCcw, Shield } from 'lucide-react';
import type { BrowserProfile, ProxyConfig } from '../types/polycore.ts';

type CameraPreset = 'overview' | 'core' | 'orbital' | 'top';
type FinishTheme = 'obsidian' | 'titanium' | 'sapphire';

interface PolyCore3DViewportProps {
  profiles: BrowserProfile[];
  proxies: ProxyConfig[];
  selectedProfileId: string | null;
  onSelectProfile: (id: string) => void;
  onLaunchProfile: (id: string) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.12)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function PolyCore3DViewport({
  profiles,
  proxies,
  selectedProfileId,
  onSelectProfile,
  onLaunchProfile,
}: PolyCore3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0.22);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [finishTheme, setFinishTheme] = useState<FinishTheme>('obsidian');
  const [dockVisible, setDockVisible] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoveredName, setHoveredName] = useState<string | null>(null);

  const explodeRef = useRef(explodeFactor);
  const finishRef = useRef(finishTheme);
  const selectedIdRef = useRef(selectedProfileId);
  const profilesRef = useRef(profiles);
  const proxiesRef = useRef(proxies);
  const onSelectRef = useRef(onSelectProfile);
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: new THREE.Vector3(7.4, 5.2, 8.6),
    target: new THREE.Vector3(0, 1.4, 0),
    active: false,
  });

  useEffect(() => {
    explodeRef.current = explodeFactor;
  }, [explodeFactor]);

  useEffect(() => {
    finishRef.current = finishTheme;
  }, [finishTheme]);

  useEffect(() => {
    selectedIdRef.current = selectedProfileId;
  }, [selectedProfileId]);

  useEffect(() => {
    profilesRef.current = profiles;
    proxiesRef.current = proxies;
  }, [profiles, proxies]);

  useEffect(() => {
    onSelectRef.current = onSelectProfile;
  }, [onSelectProfile]);

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    if (preset === 'overview') {
      cameraGoalRef.current.pos.set(7.4, 5.2, 8.6);
      cameraGoalRef.current.target.set(0, 1.4, 0);
    } else if (preset === 'core') {
      cameraGoalRef.current.pos.set(3.6, 2.7, 4.1);
      cameraGoalRef.current.target.set(0, 1.75, 0);
    } else if (preset === 'orbital') {
      cameraGoalRef.current.pos.set(0.2, 7.6, 9.2);
      cameraGoalRef.current.target.set(0, 1.2, 0);
    } else {
      cameraGoalRef.current.pos.set(0.01, 11.4, 0.01);
      cameraGoalRef.current.target.set(0, 1.0, 0);
    }
    cameraGoalRef.current.active = true;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL hardware context is unavailable in this browser.');
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D rendering context paused.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const bgHex = 0x090d14;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.032);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    camera.position.set(7.4, 5.2, 8.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.4, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 3.2;
    controls.maxDistance = 18;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });

    // 3-Point Studio Lighting + Cool Hemisphere Fill
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1db, 2.3);
    keyLight.position.set(6, 10, 5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    // Architectural Studio Floor & Contact Shadow
    const floorTex = createFloorGridTexture();
    floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.88,
      metalness: 0.15,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(56, 56), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadowTex = createRadialShadowTexture();
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 4.8),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.65,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.015;
    scene.add(contactShadow);

    // Central Composite PolyCore Hypervisor Assembly (8+ parts, 3 silhouette scales)
    const hubGroup = new THREE.Group();
    scene.add(hubGroup);

    const chassisMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      metalness: 0.88,
      roughness: 0.24,
      anisotropy: 0.65,
      clearcoat: 0.3,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.92,
      roughness: 0.18,
    });
    const accentCoreMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.85,
      metalness: 0.35,
      roughness: 0.25,
    });
    const glassShellMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.02,
      roughness: 0.06,
      transmission: isSoftwareGl ? 0 : 0.9,
      transparent: true,
      opacity: isSoftwareGl ? 0.26 : 1,
      ior: 1.52,
      thickness: 0.8,
      clearcoat: 1.0,
      depthWrite: false,
    });

    // Layer 0: Grounded Storage Isolation Plinth (bottom-center pivot at y=0)
    const storageGroup = new THREE.Group();
    const plinthBase = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 0.26, 48), chassisMat);
    plinthBase.position.y = 0.13;
    plinthBase.castShadow = true;
    plinthBase.receiveShadow = true;
    storageGroup.add(plinthBase);

    const plinthCollar = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.56, 0.18, 48), trimMat);
    plinthCollar.position.y = 0.34;
    plinthCollar.castShadow = true;
    storageGroup.add(plinthCollar);

    // Radial cooling fins around plinth (InstancedMesh)
    const finGeo = new THREE.BoxGeometry(0.08, 0.24, 0.34);
    const finInstanced = new THREE.InstancedMesh(finGeo, trimMat, 24);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 1.62, 0.25, Math.sin(a) * 1.62);
      dummy.rotation.set(0, -a + Math.PI / 2, 0);
      dummy.updateMatrix();
      finInstanced.setMatrixAt(i, dummy.matrix);
    }
    finInstanced.computeBoundingSphere();
    storageGroup.add(finInstanced);
    hubGroup.add(storageGroup);

    // Layer 1: Deterministic Fingerprint Core + Gimbal Containment Rings
    const fingerprintGroup = new THREE.Group();
    fingerprintGroup.position.y = 1.65;

    const innerPoly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 0), accentCoreMat);
    innerPoly.castShadow = true;
    fingerprintGroup.add(innerPoly);

    const wireCage = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.84, 1),
      new THREE.MeshStandardMaterial({
        color: 0x60a5fa,
        wireframe: true,
        metalness: 0.5,
        roughness: 0.3,
      })
    );
    fingerprintGroup.add(wireCage);

    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.045, 20, 72), chassisMat);
    ringA.castShadow = true;
    fingerprintGroup.add(ringA);

    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.035, 18, 72), trimMat);
    ringB.rotation.x = Math.PI / 3;
    fingerprintGroup.add(ringB);
    hubGroup.add(fingerprintGroup);

    // Layer 2: Optical Network & WebRTC Isolation Dome
    const networkGroup = new THREE.Group();
    networkGroup.position.y = 1.65;

    const glassDome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.56, 2), glassShellMat);
    glassDome.renderOrder = 5;
    networkGroup.add(glassDome);

    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.032, 16, 80), trimMat);
    crownRing.rotation.x = Math.PI / 2;
    networkGroup.add(crownRing);
    hubGroup.add(networkGroup);

    // Orbital Profile Nodes Group (synced dynamically with props)
    const nodesGroup = new THREE.Group();
    scene.add(nodesGroup);
    const clickableMeshes: THREE.Object3D[] = [];
    let lastSignature = '';

    const rebuildProfileNodes = () => {
      const list = profilesRef.current;
      const proxyList = proxiesRef.current;
      const sig = list
        .map((p) => `${p.id}:${p.accentColor}:${p.sessionStatus}:${p.proxyId}:${p.name}`)
        .join('|');
      if (sig === lastSignature) return;
      lastSignature = sig;

      while (nodesGroup.children.length > 0) {
        const child = nodesGroup.children[0];
        nodesGroup.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
      }
      clickableMeshes.length = 0;

      const count = Math.max(list.length, 1);
      const radius = 4.25;

      list.forEach((profile, index) => {
        const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
        const px = Math.cos(angle) * radius;
        const pz = Math.sin(angle) * radius;
        const isRunning = profile.sessionStatus === 'running';
        const nodeColor = new THREE.Color(profile.accentColor || '#3b82f6');
        const proxy = proxyList.find((pxItem) => pxItem.id === profile.proxyId);
        const isProxied = proxy && proxy.protocol !== 'direct';

        const pod = new THREE.Group();
        pod.position.set(px, 0, pz);
        pod.userData = { profileId: profile.id, profileName: profile.name, baseAngle: angle };

        // Grounded pad (part 1)
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.56, 0.64, 0.14, 32),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.28 })
        );
        pad.position.y = 0.07;
        pad.castShadow = true;
        pad.receiveShadow = true;
        pod.add(pad);

        // Beacon ring (part 2)
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.032, 14, 42),
          new THREE.MeshStandardMaterial({
            color: nodeColor,
            emissive: nodeColor,
            emissiveIntensity: isRunning ? 1.1 : 0.35,
            metalness: 0.6,
            roughness: 0.25,
          })
        );
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.18;
        pod.add(collar);

        // Floating isolated browser prism (part 3)
        const prism = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.36, 0),
          new THREE.MeshPhysicalMaterial({
            color: nodeColor,
            emissive: nodeColor,
            emissiveIntensity: isRunning ? 0.9 : 0.22,
            metalness: 0.25,
            roughness: 0.18,
            clearcoat: 1.0,
          })
        );
        prism.position.y = 1.08;
        prism.castShadow = true;
        prism.layers.enable(1);
        prism.userData = { profileId: profile.id, profileName: profile.name };
        clickableMeshes.push(prism);
        pod.add(prism);

        // Invisible click proxy cylinder for generous hover/click target
        const hitBox = new THREE.Mesh(
          new THREE.CylinderGeometry(0.7, 0.7, 1.8, 12),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitBox.position.y = 0.9;
        hitBox.layers.set(1);
        hitBox.userData = { profileId: profile.id, profileName: profile.name };
        clickableMeshes.push(hitBox);
        pod.add(hitBox);

        // Proxy tunnel arc connecting pod to central PolyCore hub
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(px * 0.84, 0.45, pz * 0.84),
          new THREE.Vector3(px * 0.45, 2.35, pz * 0.45),
          new THREE.Vector3(px * 0.24, 1.55, pz * 0.24)
        );
        const tubeGeo = new THREE.TubeGeometry(curve, 24, isProxied ? 0.024 : 0.014, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: isProxied ? nodeColor : 0x475569,
          emissive: isProxied ? nodeColor : 0x000000,
          emissiveIntensity: isRunning ? 0.75 : 0.25,
          transparent: true,
          opacity: isProxied ? 0.85 : 0.45,
          roughness: 0.3,
        });
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        nodesGroup.add(tube);

        nodesGroup.add(pod);
      });
    };

    rebuildProfileNodes();

    // Raycasting for selecting 3D profile pods
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let lastHoverCheck = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const name = hits[0].object.userData.profileName as string | undefined;
        setHoveredName(name || null);
        renderer.domElement.style.cursor = 'pointer';
      } else {
        setHoveredName(null);
        renderer.domElement.style.cursor = 'grab';
      }
    };

    let downPos = { x: 0, y: 0 };
    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return; // Was dragging orbit controls
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const pid = hits[0].object.userData.profileId as string | undefined;
        if (pid) {
          onSelectRef.current(pid);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      rebuildProfileNodes();

      // Update finish theme smoothly
      const theme = finishRef.current;
      if (theme === 'obsidian') {
        chassisMat.color.setHex(0x1e293b);
        accentCoreMat.color.setHex(0x2563eb);
        accentCoreMat.emissive.setHex(0x1d4ed8);
      } else if (theme === 'titanium') {
        chassisMat.color.setHex(0x475569);
        accentCoreMat.color.setHex(0x10b981);
        accentCoreMat.emissive.setHex(0x059669);
      } else {
        chassisMat.color.setHex(0x0f172a);
        accentCoreMat.color.setHex(0x0284c7);
        accentCoreMat.emissive.setHex(0x0369a1);
      }

      // Smoothly damp exploded isolation layers
      const ex = explodeRef.current;
      storageGroup.position.y = THREE.MathUtils.damp(storageGroup.position.y, -0.05 * ex, 6, dt);
      fingerprintGroup.position.y = THREE.MathUtils.damp(fingerprintGroup.position.y, 1.65 + ex * 0.95, 6, dt);
      networkGroup.position.y = THREE.MathUtils.damp(networkGroup.position.y, 1.65 + ex * 1.9, 6, dt);

      // Gentle core kinematics
      innerPoly.rotation.y += dt * 0.55;
      innerPoly.rotation.x = Math.sin(elapsed * 0.5) * 0.22;
      wireCage.rotation.y -= dt * 0.35;
      ringA.rotation.z += dt * 0.42;
      ringA.rotation.x = Math.sin(elapsed * 0.4) * 0.35;
      ringB.rotation.y += dt * 0.52;

      // Animate orbital profile pods & highlight selected
      const activeId = selectedIdRef.current;
      nodesGroup.children.forEach((child) => {
        if (child instanceof THREE.Group && child.userData.profileId) {
          const isSel = child.userData.profileId === activeId;
          const prism = child.children[2];
          if (prism) {
            prism.rotation.y += dt * (isSel ? 1.8 : 0.7);
            const targetScale = isSel ? 1.28 : 1.0;
            const s = THREE.MathUtils.damp(prism.scale.x, targetScale, 7, dt);
            prism.scale.set(s, s, s);
            prism.position.y = 1.08 + Math.sin(elapsed * 2 + (child.userData.baseAngle || 0)) * 0.08;
          }
        }
      });

      // Smooth camera preset transitions
      if (cameraGoalRef.current.active) {
        _vec3A.copy(camera.position);
        _vec3B.copy(controls.target);
        camera.position.lerp(cameraGoalRef.current.pos, 1 - Math.exp(-5 * dt));
        controls.target.lerp(cameraGoalRef.current.target, 1 - Math.exp(-5 * dt));
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.04
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      envTex.dispose();
      floorTex.dispose();
      shadowTex.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  const selectedProfile = profiles.find((p) => p.id === selectedProfileId) || profiles[0] || null;
  const selectedProxy = selectedProfile ? proxies.find((px) => px.id === selectedProfile.proxyId) : null;

  return (
    <div className="relative w-full h-[calc(100vh-128px)] min-h-[560px] rounded-xl border border-slate-800 bg-[#090d14] overflow-hidden">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/95 p-8 text-center">
          <div className="max-w-md space-y-3">
            <Shield className="w-10 h-10 text-blue-400 mx-auto" />
            <h3 className="text-lg font-semibold text-slate-100">3D Isolation Topology Fallback</h3>
            <p className="text-sm text-slate-400">{webglError}</p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Specification Overlay (no backdrop-blur over WebGL) */}
      <div className="absolute top-4 left-4 z-10 pointer-events-auto max-w-md bg-[#0d131f]/95 border border-slate-800 rounded-lg px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100 tracking-tight">
              PolyCore 3D Isolation Topology
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {profiles.length} isolated containers · Click any orbital node to inspect or launch
            </p>
          </div>
        </div>

        {selectedProfile && (
          <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-100 truncate">{selectedProfile.name}</div>
              <div className="text-xs text-slate-400 font-mono truncate">
                {selectedProfile.fingerprint.os} · {selectedProfile.fingerprint.engine} {selectedProfile.fingerprint.engineVersion.split('.')[0]} ·{' '}
                {selectedProxy?.detectedIp || selectedProxy?.host || 'Direct'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onLaunchProfile(selectedProfile.id)}
              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              Launch Session
            </button>
          </div>
        )}

        {hoveredName && (
          <div className="mt-2 text-xs text-blue-400 font-medium">
            Node target: {hoveredName}
          </div>
        )}
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(900px,94%)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockVisible((v) => !v)}
          className="pointer-events-auto mb-1.5 px-3 py-1 rounded-t-md bg-[#0d131f]/95 border border-b-0 border-slate-800 text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          {dockVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {dockVisible ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockVisible && (
          <div className="pointer-events-auto w-full rounded-xl bg-[#0d131f]/95 border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
            {/* Layer Explode Slider */}
            <div className="flex items-center gap-3 min-w-[210px]">
              <Layers className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="flex flex-col flex-1">
                <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                  <span>Isolation Layers</span>
                  <span className="font-mono text-slate-400 tabular-nums">{Math.round(explodeFactor * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explodeFactor}
                  onChange={(e) => setExplodeFactor(parseFloat(e.target.value))}
                  aria-label="Isolation layer separation"
                  className="w-full accent-blue-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Camera Presets */}
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
              {(['overview', 'core', 'orbital', 'top'] as CameraPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyCameraPreset(preset)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    cameraPreset === preset
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            {/* Core Alloy Finishes */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Chassis</span>
              <div className="flex items-center gap-1.5">
                {(['obsidian', 'titanium', 'sapphire'] as FinishTheme[]).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => setFinishTheme(theme)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize border transition-colors whitespace-nowrap shrink-0 ${
                      finishTheme === theme
                        ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {theme}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setExplodeFactor(0.22);
                  applyCameraPreset('overview');
                }}
                title="Reset camera and layers"
                className="p-1.5 rounded-md border border-slate-800 bg-slate-900 text-slate-400 hover:text-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
