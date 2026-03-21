import { useRef, useEffect, useMemo, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Round point sprite. When `size` is large, a soft wide falloff reads as mushy blur —
 * keep a tight bright core and drop alpha quickly so stars stay crisp at 2× scale.
 */
function createGalaxyPointSpriteTexture(resolution = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }
  const cx = resolution / 2;
  const r = resolution / 2 - 0.5;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, r);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.12, "rgba(255,255,255,0.98)");
  grad.addColorStop(0.28, "rgba(255,255,255,0.72)");
  grad.addColorStop(0.48, "rgba(255,255,255,0.22)");
  grad.addColorStop(0.68, "rgba(255,255,255,0.04)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, resolution, resolution);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic [0,1) — stable galaxy layout across remounts */
function hash01(i: number, salt = 0): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Design-time radii at a reference visible edge (roughly desktop). Real values are scaled by
 * `viewEdgeR` so spawn/annulus stay on-screen on narrow / portrait viewports (fixed world units
 * put r≈6 off-screen when the frustum only shows r≈3.5 — respawns were invisible on phones).
 */
const REF_VIEW_EDGE_R = 6.85;

export type AccretionRadii = {
  inner: number;
  outer: number;
  horizon: number;
  spawnMin: number;
  spawnMax: number;
  repelRadius: number;
};

function accretionRadiiForViewEdge(viewEdgeR: number): AccretionRadii {
  const s = Math.max(viewEdgeR, 0.35) / REF_VIEW_EDGE_R;
  return {
    inner: 1.15 * s,
    outer: 6.85 * s,
    horizon: 0.42 * s,
    spawnMin: 6.15 * s,
    spawnMax: 7.05 * s,
    repelRadius: 0.88 * s,
  };
}

/**
 * Furthest distance from origin on z=0 still inside the perspective frustum (world units).
 * Uses the same aspect as Three’s projection (`camera.aspect`), not raw CSS pixels — R3F’s
 * `size` can disagree with `camera.aspect` briefly after DPR/layout, which shrank the sim and
 * left a tight “blob” in the center.
 */
function getViewEdgeRadiusCam(cam: THREE.PerspectiveCamera): number {
  const aspect = cam.aspect > 0 && Number.isFinite(cam.aspect) ? cam.aspect : 1;
  const vFov = (cam.fov * Math.PI) / 180;
  const dist = Math.abs(cam.position.z);
  const halfH = Math.tan(vFov / 2) * dist;
  const halfW = halfH * aspect;
  return Math.hypot(halfW, halfH);
}

/**
 * Initial positions: thick annulus (accretion disc), avoiding the central void.
 */
function buildAccretionRingInitial(count: number, R: AccretionRadii): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = hash01(i, 1);
    const v = hash01(i, 2);
    const w = hash01(i, 3);
    /* Bias slightly toward outer radii so the disc reads edge-to-edge, not a tight inner donut */
    const t = 1 - Math.pow(1 - u, 1.35);
    const r = R.inner + t * (R.outer - R.inner);
    const theta = v * Math.PI * 2 + (w - 0.5) * 0.35;
    out[i * 3] = r * Math.cos(theta);
    out[i * 3 + 1] = r * Math.sin(theta);
    out[i * 3 + 2] = 0;
  }
  return out;
}

/** Respawn at outer rim (new angle + radius jitter so the stream stays organic) */
function respawnAtEdge(
  i: number,
  t: number,
  pos: Float32Array,
  vel: Float32Array,
  reduceMotion: boolean,
  R: AccretionRadii
) {
  const ix = i * 3;
  const theta = hash01(i, 7) * Math.PI * 2 + t * 0.31 + hash01(i, 8) * 2.7;
  const band = R.spawnMin + hash01(i, 9) * (R.spawnMax - R.spawnMin);
  pos[ix] = band * Math.cos(theta);
  pos[ix + 1] = band * Math.sin(theta);
  pos[ix + 2] = 0;
  const spin = reduceMotion ? 0.04 : 0.12 + hash01(i, 10) * 0.2;
  vel[ix] = -spin * band * Math.sin(theta);
  vel[ix + 1] = spin * band * Math.cos(theta);
  vel[ix + 2] = 0;
}

export type MousePlaneRef = {
  clientX: number;
  clientY: number;
  active: boolean;
  width: number;
  height: number;
};

const _raycaster = new THREE.Raycaster();
const _plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _mouseWorld = new THREE.Vector3();
const _ndc = new THREE.Vector2();

/** NDC from canvas bounds so raycast matches the WebGL viewport (not window.innerWidth). */
function screenToPlaneCanvas(
  clientX: number,
  clientY: number,
  domElement: HTMLElement,
  camera: THREE.Camera,
  target: THREE.Vector3
): boolean {
  const rect = domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  _raycaster.setFromCamera(_ndc, camera);
  const hit = _raycaster.ray.intersectPlane(_plane, target);
  return hit !== null;
}

type RepulsiveStarFieldProps = {
  darkMode: boolean;
  mouseRef: React.MutableRefObject<MousePlaneRef>;
  reduceMotion: boolean;
  pointCount: number;
};

function RepulsiveStarField({ darkMode, mouseRef, reduceMotion, pointCount }: RepulsiveStarFieldProps) {
  const { camera, gl } = useThree();
  const camAspect = (camera as THREE.PerspectiveCamera).aspect;
  const pointsRef = useRef<THREE.Points>(null);
  const geomRef = useRef<THREE.BufferGeometry>(null);
  const radiiRef = useRef<AccretionRadii>(accretionRadiiForViewEdge(REF_VIEW_EDGE_R));

  const spriteMap = useMemo(() => createGalaxyPointSpriteTexture(256), []);
  useEffect(() => {
    return () => {
      spriteMap.dispose();
    };
  }, [spriteMap]);

  const layoutRadii = useMemo(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam?.isPerspectiveCamera) {
      return accretionRadiiForViewEdge(REF_VIEW_EDGE_R);
    }
    return accretionRadiiForViewEdge(getViewEdgeRadiusCam(cam));
  }, [camera, camAspect]);

  const { pos, vel, count } = useMemo(() => {
    const posArr = buildAccretionRingInitial(pointCount, layoutRadii);
    const velArr = new Float32Array(pointCount * 3);
    for (let i = 0; i < pointCount; i++) {
      const ix = i * 3;
      const px = posArr[ix];
      const py = posArr[ix + 1];
      const spin = 0.15 + hash01(i, 11) * 0.2;
      velArr[ix] = -spin * py;
      velArr[ix + 1] = spin * px;
      velArr[ix + 2] = 0;
    }
    return { pos: posArr, vel: velArr, count: pointCount };
  }, [pointCount, layoutRadii]);

  /** Accretion-disc warm glow (dark) / deep teal (light) */
  const pointColor = darkMode ? "#ffbd7a" : "#0d3d4a";

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    const cam = camera as THREE.PerspectiveCamera;
    if (cam?.isPerspectiveCamera) {
      radiiRef.current = accretionRadiiForViewEdge(getViewEdgeRadiusCam(cam));
    }
    const R = radiiRef.current;

    const m = mouseRef.current;
    let mx = 0;
    let my = 0;
    let mouseActive = false;
    if (m.active && !reduceMotion) {
      mouseActive = screenToPlaneCanvas(
        m.clientX,
        m.clientY,
        gl.domElement,
        camera,
        _mouseWorld
      );
      if (mouseActive) {
        mx = _mouseWorld.x;
        my = _mouseWorld.y;
      }
    }

    /**
     * Swirl + damping can balance into a stable orbit above the horizon → no rim respawn.
     * Keep a strong radial sink so particles reliably cross R.horizon.
     */
    const inwardBase = reduceMotion ? 1.35 : 2.35;
    const swirlBase = reduceMotion ? 0.09 : 0.2;
    const radialSink = reduceMotion ? 0.42 : 0.75;
    const damping = reduceMotion ? 0.984 : 0.989;
    const repelRadius = reduceMotion ? 0 : R.repelRadius;
    const repelStrength = reduceMotion ? 0 : 32;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      let px = pos[ix];
      let py = pos[ix + 1];
      const r = Math.hypot(px, py);

      if (r < R.horizon) {
        respawnAtEdge(i, t, pos, vel, reduceMotion, R);
        continue;
      }

      const invR = 1 / (r + 1e-5);
      const ux = -px * invR;
      const uy = -py * invR;
      /** Stronger inward pull when farther out (viscous disc-ish) */
      const inward = inwardBase * (0.55 + 0.45 * Math.min(r / R.outer, 1));
      let ax = ux * inward;
      let ay = uy * inward;
      /** Kepler-ish swirl: tangential boost falls off slowly with r */
      const tx = -py * invR;
      const ty = px * invR;
      const swirl = swirlBase * (0.85 + 0.15 * (1 - r / R.outer));
      ax += tx * swirl;
      ay += ty * swirl;
      /* Extra inward pull independent of swirl — breaks Kepler-ish closed orbits */
      ax -= ux * radialSink;
      ay -= uy * radialSink;

      if (mouseActive) {
        const dx = px - mx;
        const dy = py - my;
        const distSq = dx * dx + dy * dy + 1e-8;
        const dist = Math.sqrt(distSq);
        if (dist < repelRadius) {
          const fall = 1 - dist / repelRadius;
          const f = (repelStrength * fall * fall) / dist;
          ax += dx * f;
          ay += dy * f;
        }
      }

      vel[ix] = (vel[ix] + ax * dt) * damping;
      vel[ix + 1] = (vel[ix + 1] + ay * dt) * damping;
      vel[ix + 2] *= damping;

      pos[ix] += vel[ix] * dt;
      pos[ix + 1] += vel[ix + 1] * dt;
      pos[ix + 2] += vel[ix + 2] * dt;
    }

    const geom = geomRef.current;
    if (geom) {
      const attr = geom.getAttribute("position") as THREE.BufferAttribute;
      attr.array = pos;
      attr.needsUpdate = true;
    }
  });

  return (
    <>
      {/* Central void + thin hot ring (dark mode only reads like BH silhouette) */}
      {darkMode ? (
        <>
          <mesh position={[0, 0, -0.05]} renderOrder={-2}>
            <circleGeometry args={[layoutRadii.horizon * 0.92, 64]} />
            <meshBasicMaterial color="#020202" transparent opacity={0.99} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0, -0.04]} renderOrder={-1}>
            <ringGeometry args={[layoutRadii.horizon * 1.05, layoutRadii.horizon * 1.35, 48]} />
            <meshBasicMaterial
              color="#ff9a4d"
              transparent
              opacity={0.22}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </>
      ) : (
        <mesh position={[0, 0, -0.05]} renderOrder={-2}>
          <circleGeometry args={[layoutRadii.horizon * 0.85, 64]} />
          <meshBasicMaterial color="#e8e8e8" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      )}
    <points ref={pointsRef}>
      <bufferGeometry ref={geomRef}>
        <bufferAttribute attach="attributes-position" count={count} array={pos} itemSize={3} args={[pos, 3]} />
      </bufferGeometry>
      <pointsMaterial
        map={spriteMap}
        /* 75% of doubled size — crisp sprite + alphaTest unchanged */
        size={darkMode ? 0.0825 : 0.0975}
        color={pointColor}
        sizeAttenuation
        transparent
        opacity={darkMode ? 0.82 : 0.88}
        /* Trim the faintest fringe so enlarged points don’t look like big soft blobs */
        alphaTest={0.035}
        /* Additive on white background washes out; normal blend reads on light mode */
        blending={darkMode ? THREE.AdditiveBlending : THREE.NormalBlending}
        depthWrite={false}
        depthTest
        alphaToCoverage={false}
      />
    </points>
    </>
  );
}

function usePointerPlaneRef(): React.MutableRefObject<MousePlaneRef> {
  const ref = useRef<MousePlaneRef>({
    clientX: 0,
    clientY: 0,
    active: false,
    width: typeof window !== "undefined" ? window.innerWidth : 1,
    height: typeof window !== "undefined" ? window.innerHeight : 1,
  });

  useEffect(() => {
    const updateSize = () => {
      ref.current.width = window.innerWidth;
      ref.current.height = window.innerHeight;
    };
    const onMove = (e: PointerEvent) => {
      ref.current.clientX = e.clientX;
      ref.current.clientY = e.clientY;
      ref.current.active = true;
      updateSize();
    };
    const onLeave = () => {
      ref.current.active = false;
    };
    updateSize();
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    window.addEventListener("blur", onLeave);
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("resize", updateSize, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("blur", onLeave);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("resize", updateSize);
    };
  }, []);

  return ref;
}

function useReducedMotionFlag(): boolean {
  const [reduce, setReduce] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = () => setReduce(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return reduce;
}

type NetworkConnectionHint = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: "change", fn: () => void) => void;
  removeEventListener?: (type: "change", fn: () => void) => void;
};

/** Fewer particles + lower DPR on Save-Data / slow networks (Network Information API). */
function getNetworkParticleScale(): number {
  if (typeof navigator === "undefined") return 1;
  const c = (navigator as Navigator & { connection?: NetworkConnectionHint }).connection;
  if (!c) return 1;
  if (c.saveData) return 0.38;
  switch (c.effectiveType) {
    case "slow-2g":
    case "2g":
      return 0.42;
    case "3g":
      return 0.62;
    default:
      return 1;
  }
}

function getNetworkMaxDpr(): number {
  if (typeof navigator === "undefined") return 2;
  const c = (navigator as Navigator & { connection?: NetworkConnectionHint }).connection;
  if (!c) return 2;
  if (c.saveData) return 1;
  if (c.effectiveType === "slow-2g" || c.effectiveType === "2g" || c.effectiveType === "3g") return 1;
  return 2;
}

function useResponsivePointCount(): number {
  const [n, setN] = useState(8_000);
  useEffect(() => {
    const update = () => {
      const w = typeof window !== "undefined" ? window.innerWidth : 1200;
      const net = getNetworkParticleScale();
      let base: number;
      if (w <= 640) base = 6_000;
      else if (w <= 960) base = 12_000;
      else base = 22_000;
      setN(Math.max(2_400, Math.round(base * net)));
    };
    update();
    const mqNarrow = window.matchMedia("(max-width: 640px)");
    const mqMid = window.matchMedia("(max-width: 960px)");
    const onMq = () => update();
    mqNarrow.addEventListener("change", onMq);
    mqMid.addEventListener("change", onMq);
    window.addEventListener("resize", update, { passive: true });
    const conn = (navigator as Navigator & { connection?: NetworkConnectionHint }).connection;
    const onConn = () => update();
    conn?.addEventListener?.("change", onConn);
    return () => {
      mqNarrow.removeEventListener("change", onMq);
      mqMid.removeEventListener("change", onMq);
      window.removeEventListener("resize", update);
      conn?.removeEventListener?.("change", onConn);
    };
  }, []);
  return n;
}

/** Wait for idle (or timeout) before mounting WebGL so text/layout paint first on slow devices. */
function useDeferWebGLMount(timeoutMs = 2800) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const done = () => {
      if (!cancelled) setReady(true);
    };
    if (typeof requestIdleCallback !== "undefined") {
      const id = requestIdleCallback(done, { timeout: timeoutMs });
      return () => {
        cancelled = true;
        cancelIdleCallback(id);
      };
    }
    const tid = window.setTimeout(done, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(tid);
    };
  }, [timeoutMs]);
  return ready;
}

/**
 * Full-screen WebGL background for Prototypes routes: accretion-disc flow around a central void
 * (inward spiral, particles respawn at the outer rim). Silhouette nods to black-hole illustrations
 * e.g. https://cdn.mos.cms.futurecdn.net/s7ciDuGDKyYCHhMgG3guXY-1920-80.jpg
 *
 * **Why CPU?** Each frame, a JavaScript loop updates every particle (inward flow, swirl, mouse repel,
 * respawn). WebGL only *draws* points from those positions. True GPU sim would use a vertex shader
 * with time uniforms or a compute buffer — doable later if we need more particles.
 */
export default function ResponsiveStarField({ darkMode }: { darkMode: boolean }) {
  const mouseRef = usePointerPlaneRef();
  const reduceMotion = useReducedMotionFlag();
  const pointCount = useResponsivePointCount();
  const webglReady = useDeferWebGLMount();
  const maxDpr = useMemo(() => getNetworkMaxDpr(), []);

  const bgColor = darkMode ? "#000000" : "#ffffff";
  const fogColor = darkMode ? "#000000" : "#ffffff";

  if (!webglReady) {
    return (
      <div className="fixed inset-0 overflow-hidden z-0 pointer-events-none" style={{ background: bgColor }}>
        {darkMode ? (
          <>
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-black to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-black to-transparent pointer-events-none" />
          </>
        ) : (
          <>
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-white to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-white to-transparent pointer-events-none" />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden z-0 pointer-events-none">
      <div className="absolute inset-0 w-full h-full" style={{ pointerEvents: "none" }}>
        <Canvas
          camera={{
            position: [0, 0, 8],
            fov: 45,
            near: 0.1,
            far: 50,
          }}
          dpr={[1, maxDpr] as [number, number]}
          gl={{ antialias: true, alpha: false }}
          style={{ pointerEvents: "none" }}
        >
          <color attach="background" args={[bgColor]} />
          <fog attach="fog" args={[fogColor, 12, 24]} />

          <RepulsiveStarField
            key={pointCount}
            darkMode={darkMode}
            mouseRef={mouseRef}
            reduceMotion={reduceMotion}
            pointCount={pointCount}
          />
        </Canvas>

        {darkMode ? (
          <>
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-black to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-black to-transparent pointer-events-none" />
          </>
        ) : (
          <>
            <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-white to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-white to-transparent pointer-events-none" />
          </>
        )}
      </div>
    </div>
  );
}
