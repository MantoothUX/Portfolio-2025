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
  repelRadius: number;
};

/** Black hole sits this fraction along +X from screen center → right gutter, clear of centered card */
const BH_OFFSET_FRAC_X = 0.68;

/**
 * Inside this multiple of the horizon radius, stars accrue “linger” time; after LINGER_MAX_SEC they
 * respawn (eaten) so they don’t stack into a permanent ring just outside the void.
 */
const MOUTH_RADIUS_MULT = 4.75;
const LINGER_MIN_SEC = 0.9;
const LINGER_MAX_SEC = 2.0;

function getFrustumHalfExtents(cam: THREE.PerspectiveCamera): { halfW: number; halfH: number } {
  const aspect = cam.aspect > 0 && Number.isFinite(cam.aspect) ? cam.aspect : 1;
  const vFov = (cam.fov * Math.PI) / 180;
  const dist = Math.abs(cam.position.z);
  const halfH = Math.tan(vFov / 2) * dist;
  const halfW = halfH * aspect;
  return { halfW, halfH };
}

/** Max distance from (bx,by) to any corner of the z=0 view rect — scales the accretion disc from BH */
function maxViewportRadiusFromPoint(cam: THREE.PerspectiveCamera, bx: number, by: number): number {
  const { halfW, halfH } = getFrustumHalfExtents(cam);
  const corners: [number, number][] = [
    [halfW, halfH],
    [-halfW, halfH],
    [halfW, -halfH],
    [-halfW, -halfH],
  ];
  let m = 0.35;
  for (const [cx, cy] of corners) {
    m = Math.max(m, Math.hypot(cx - bx, cy - by));
  }
  return m;
}

function accretionRadiiForBlackHole(cam: THREE.PerspectiveCamera, bhX: number, bhY: number): AccretionRadii {
  const viewMaxR = maxViewportRadiusFromPoint(cam, bhX, bhY);
  const s = Math.max(viewMaxR, 0.35) / REF_VIEW_EDGE_R;
  return {
    inner: 1.15 * s,
    outer: 6.85 * s,
    /* Swallow radius (half of prior 0.48*s for a smaller “hole” vs background) */
    horizon: 0.24 * s,
    repelRadius: 0.88 * s,
  };
}

/**
 * Initial positions: annulus around the black hole center (not screen center).
 */
function buildAccretionRingInitial(
  count: number,
  R: AccretionRadii,
  bhX: number,
  bhY: number
): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = hash01(i, 1);
    const v = hash01(i, 2);
    const w = hash01(i, 3);
    const t = 1 - Math.pow(1 - u, 1.35);
    const rad = R.inner + t * (R.outer - R.inner);
    const theta = v * Math.PI * 2 + (w - 0.5) * 0.35;
    out[i * 3] = bhX + rad * Math.cos(theta);
    out[i * 3 + 1] = bhY + rad * Math.sin(theta);
    out[i * 3 + 2] = 0;
  }
  return out;
}

/**
 * After crossing the horizon, respawn on the **viewport rectangle** (page edges), then rush + swirl
 * toward the black hole so streams stay visible across the full canvas.
 */
function respawnAtViewportEdge(
  i: number,
  pos: Float32Array,
  vel: Float32Array,
  reduceMotion: boolean,
  halfW: number,
  halfH: number,
  bhX: number,
  bhY: number
) {
  const ix = i * 3;
  const margin = 0.035 + hash01(i, 21) * 0.085;
  const mw = halfW * (1 + margin);
  const mh = halfH * (1 + margin);
  const edge = Math.floor(hash01(i, 22) * 4);
  const u = hash01(i, 23);
  let x: number;
  let y: number;
  if (edge === 0) {
    x = (u * 2 - 1) * mw;
    y = mh;
  } else if (edge === 1) {
    x = mw;
    y = (u * 2 - 1) * mh;
  } else if (edge === 2) {
    x = (u * 2 - 1) * mw;
    y = -mh;
  } else {
    x = -mw;
    y = (u * 2 - 1) * mh;
  }
  pos[ix] = x;
  pos[ix + 1] = y;
  pos[ix + 2] = 0;

  const rdx = bhX - x;
  const rdy = bhY - y;
  const rd = Math.hypot(rdx, rdy) + 1e-5;
  /* Edge respawn in-rush (was ~0.65 / 1.35–1.8); lowered for slower drift toward BH */
  const spin = reduceMotion ? 0.045 : 0.12 + hash01(i, 10) * 0.22;
  const rush = reduceMotion ? 0.36 : 0.72 + hash01(i, 24) * 0.25;
  const tx = -rdy / rd;
  const ty = rdx / rd;
  vel[ix] = (rdx / rd) * rush + tx * spin;
  vel[ix + 1] = (rdy / rd) * rush + ty * spin;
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
  /** Must match `<color attach="background" />` so the void is invisible */
  bgColor: string;
  mouseRef: React.MutableRefObject<MousePlaneRef>;
  reduceMotion: boolean;
  pointCount: number;
};

function RepulsiveStarField({
  darkMode,
  bgColor,
  mouseRef,
  reduceMotion,
  pointCount,
}: RepulsiveStarFieldProps) {
  const { camera, gl } = useThree();
  const camAspect = (camera as THREE.PerspectiveCamera).aspect;
  const pointsRef = useRef<THREE.Points>(null);
  const geomRef = useRef<THREE.BufferGeometry>(null);
  /** Seconds spent in the inner “mouth” band per particle (indexed by i) */
  const lingerInMouthRef = useRef<Float32Array>(new Float32Array(0));
  const radiiRef = useRef<AccretionRadii>({
    inner: 1.15,
    outer: 6.85,
    horizon: 0.24,
    repelRadius: 0.88,
  });

  const spriteMap = useMemo(() => createGalaxyPointSpriteTexture(256), []);
  useEffect(() => {
    return () => {
      spriteMap.dispose();
    };
  }, [spriteMap]);

  const layoutBhAndRadii = useMemo(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam?.isPerspectiveCamera) {
      const bhX = REF_VIEW_EDGE_R * BH_OFFSET_FRAC_X * 0.5;
      return {
        bh: { x: bhX, y: 0 },
        R: {
          inner: 1.15,
          outer: 6.85,
          horizon: 0.24,
          repelRadius: 0.88,
        } satisfies AccretionRadii,
      };
    }
    const { halfW } = getFrustumHalfExtents(cam);
    const bhX = halfW * BH_OFFSET_FRAC_X;
    const bhY = 0;
    return {
      bh: { x: bhX, y: bhY },
      R: accretionRadiiForBlackHole(cam, bhX, bhY),
    };
  }, [camera, camAspect]);

  const { pos, vel, count } = useMemo(() => {
    const { bh, R } = layoutBhAndRadii;
    const posArr = buildAccretionRingInitial(pointCount, R, bh.x, bh.y);
    const velArr = new Float32Array(pointCount * 3);
    for (let i = 0; i < pointCount; i++) {
      const ix = i * 3;
      const px = posArr[ix];
      const py = posArr[ix + 1];
      const rx = px - bh.x;
      const ry = py - bh.y;
      /* Initial tangential speed (was 0.15–0.35) */
      const spin = 0.085 + hash01(i, 11) * 0.11;
      velArr[ix] = -spin * ry;
      velArr[ix + 1] = spin * rx;
      velArr[ix + 2] = 0;
    }
    return { pos: posArr, vel: velArr, count: pointCount };
  }, [pointCount, layoutBhAndRadii]);

  /** Accretion-disc warm glow (dark) / deep teal (light) */
  const pointColor = darkMode ? "#ffbd7a" : "#0d3d4a";

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);

    const cam = camera as THREE.PerspectiveCamera;
    const { halfW, halfH } = cam?.isPerspectiveCamera
      ? getFrustumHalfExtents(cam)
      : { halfW: 3.31, halfH: 3.31 };
    const bhX = halfW * BH_OFFSET_FRAC_X;
    const bhY = 0;
    if (cam?.isPerspectiveCamera) {
      radiiRef.current = accretionRadiiForBlackHole(cam, bhX, bhY);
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
     * Accretion “speed” tunables (world units / sec²-ish; scaled by delta each frame).
     * Previous defaults before slow-down: inwardBase 1.35 / 2.35, swirlBase 0.09 / 0.2,
     * radialSink 0.42 / 0.75, damping 0.984 / 0.989. Respawn rush was ~0.65 / 1.35–1.8.
     */
    const inwardBase = reduceMotion ? 0.75 : 1.3;
    const swirlBase = reduceMotion ? 0.05 : 0.11;
    const radialSink = reduceMotion ? 0.24 : 0.42;
    const damping = reduceMotion ? 0.986 : 0.991;
    const repelRadius = reduceMotion ? 0 : R.repelRadius;
    const repelStrength = reduceMotion ? 0 : 32;

    let linger = lingerInMouthRef.current;
    if (linger.length !== count) {
      linger = new Float32Array(count);
      lingerInMouthRef.current = linger;
    }

    const mouthR = R.horizon * MOUTH_RADIUS_MULT;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      let px = pos[ix];
      let py = pos[ix + 1];
      const dx = px - bhX;
      const dy = py - bhY;
      const r = Math.hypot(dx, dy);

      if (r < R.horizon) {
        linger[i] = 0;
        respawnAtViewportEdge(i, pos, vel, reduceMotion, halfW, halfH, bhX, bhY);
        continue;
      }

      /* Eat stars that orbit too long in the inner band (avoids dense ring at r ≈ horizon) */
      if (r < mouthR) {
        linger[i] += dt;
        const lingerLimit = LINGER_MIN_SEC + hash01(i, 50) * (LINGER_MAX_SEC - LINGER_MIN_SEC);
        if (linger[i] >= lingerLimit) {
          linger[i] = 0;
          respawnAtViewportEdge(i, pos, vel, reduceMotion, halfW, halfH, bhX, bhY);
          continue;
        }
      } else {
        linger[i] = 0;
      }

      const invR = 1 / (r + 1e-5);
      const ux = -dx * invR;
      const uy = -dy * invR;
      /** Stronger inward pull when farther out (viscous disc-ish) */
      const inward = inwardBase * (0.55 + 0.45 * Math.min(r / R.outer, 1));
      let ax = ux * inward;
      let ay = uy * inward;
      /** Kepler-ish swirl around BH */
      const tx = -dy * invR;
      const ty = dx * invR;
      const swirl = swirlBase * (0.85 + 0.15 * (1 - r / R.outer));
      ax += tx * swirl;
      ay += ty * swirl;
      /* Extra inward pull; stronger in the mouth so orbits collapse instead of parking */
      const mouthBoost = r < mouthR ? (reduceMotion ? 0.55 : 1.05) : 0;
      ax -= ux * (radialSink + mouthBoost);
      ay -= uy * (radialSink + mouthBoost);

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
      {/*
        Match canvas exactly: tone mapping + scene fog otherwise turn #fff / #000 into muddy gray.
        Still behind points (transparent pass draws on top).
      */}
      <mesh position={[layoutBhAndRadii.bh.x, layoutBhAndRadii.bh.y, -0.06]} renderOrder={-2}>
        <circleGeometry args={[layoutBhAndRadii.R.horizon * 0.96, 64]} />
        <meshBasicMaterial
          color={bgColor}
          depthWrite={false}
          depthTest
          toneMapped={false}
          fog={false}
        />
      </mesh>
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
            bgColor={bgColor}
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
