import { useRef, useEffect, useMemo, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/* ─── Point-sprite texture ─── */

function createGalaxyPointSpriteTexture(resolution = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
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

function hash01(i: number, salt = 0): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/* ─── Layout ─── */

const BH_OFFSET_FRAC_X = 0.68;

/* ─── Physics ─── */

const KILL_RADIUS_FRAC = 0.12;
const GRAVITY = 3.0;
const SWIRL = 0.12;
const DAMPING = 0.993;
const TANGENTIAL_DAMP = 0.955;
const MAX_SPEED = 2.8;
const BOUNCE_SPEED = 3.5;
const REPEL_STRENGTH = 30;
const REPEL_RADIUS_FRAC = 0.14;

/* ─── Camera helpers ─── */

function getFrustumHalfExtents(cam: THREE.PerspectiveCamera): { halfW: number; halfH: number } {
  const aspect = cam.aspect > 0 && Number.isFinite(cam.aspect) ? cam.aspect : 1;
  const vFov = (cam.fov * Math.PI) / 180;
  const dist = Math.abs(cam.position.z);
  const halfH = Math.tan(vFov / 2) * dist;
  const halfW = halfH * aspect;
  return { halfW, halfH };
}

function maxViewRadiusFromBh(cam: THREE.PerspectiveCamera, bhX: number, bhY: number): number {
  const { halfW, halfH } = getFrustumHalfExtents(cam);
  let mx = 0.5;
  for (const [cx, cy] of [
    [halfW, halfH],
    [-halfW, halfH],
    [halfW, -halfH],
    [-halfW, -halfH],
  ] as [number, number][]) {
    mx = Math.max(mx, Math.hypot(cx - bhX, cy - bhY));
  }
  return mx;
}

/* ─── Initial star positions: scattered across viewport ─── */

function buildInitialPositions(
  count: number,
  halfW: number,
  halfH: number,
  bhX: number,
  bhY: number,
  killR: number
): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let x = (hash01(i, 1) * 2 - 1) * halfW;
    let y = (hash01(i, 2) * 2 - 1) * halfH;
    const dx = x - bhX;
    const dy = y - bhY;
    const r = Math.hypot(dx, dy);
    if (r < killR * 3) {
      const rr = Math.max(r, 0.01);
      const pushR = killR * 3 + hash01(i, 5) * 2;
      x = bhX + (dx / rr) * pushR;
      y = bhY + (dy / rr) * pushR;
    }
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = 0;
  }
  return out;
}

function buildInitialVelocities(
  count: number,
  pos: Float32Array,
  bhX: number,
  bhY: number,
  maxR: number
): Float32Array {
  const vel = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const ix = i * 3;
    const dx = bhX - pos[ix];
    const dy = bhY - pos[ix + 1];
    const d = Math.hypot(dx, dy) + 1e-5;
    const distFrac = 1 - Math.min(d / maxR, 1);
    const speed = 0.08 + distFrac * 0.6;
    vel[ix] = (dx / d) * speed;
    vel[ix + 1] = (dy / d) * speed;
  }
  return vel;
}

/* ─── Respawn at a random viewport edge ─── */

function respawnAtEdge(
  i: number,
  pos: Float32Array,
  vel: Float32Array,
  halfW: number,
  halfH: number,
  bhX: number,
  bhY: number,
  reduceMotion: boolean
) {
  const ix = i * 3;
  const margin = 0.02 + Math.random() * 0.06;
  const mw = halfW * (1 + margin);
  const mh = halfH * (1 + margin);
  const edge = Math.floor(Math.random() * 4);
  const u = Math.random();
  let x: number, y: number;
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

  const dx = bhX - x;
  const dy = bhY - y;
  const d = Math.hypot(dx, dy) + 1e-5;
  const speed = reduceMotion ? 0.15 : 0.15 + Math.random() * 0.35;
  const spread = (Math.random() - 0.5) * 0.2;
  const ux = dx / d;
  const uy = dy / d;
  vel[ix] = (ux - uy * spread) * speed;
  vel[ix + 1] = (uy + ux * spread) * speed;
  vel[ix + 2] = 0;
}

/* ─── Raycast helpers ─── */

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
  return _raycaster.ray.intersectPlane(_plane, target) !== null;
}

/* ─── Inner star field component ─── */

type RepulsiveStarFieldProps = {
  darkMode: boolean;
  mouseRef: React.MutableRefObject<MousePlaneRef>;
  reduceMotion: boolean;
  pointCount: number;
};

function RepulsiveStarField({
  darkMode,
  mouseRef,
  reduceMotion,
  pointCount,
}: RepulsiveStarFieldProps) {
  const { camera, gl } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const camAspect = cam.aspect;
  const pointsRef = useRef<THREE.Points>(null);
  const geomRef = useRef<THREE.BufferGeometry>(null);

  const starTexture = useMemo(() => createGalaxyPointSpriteTexture(256), []);
  useEffect(() => () => { starTexture.dispose(); }, [starTexture]);

  const layout = useMemo(() => {
    const { halfW, halfH } = cam?.isPerspectiveCamera
      ? getFrustumHalfExtents(cam)
      : { halfW: 5.88, halfH: 3.31 };
    const bhX = halfW * BH_OFFSET_FRAC_X;
    const bhY = 0;
    const maxR = cam?.isPerspectiveCamera
      ? maxViewRadiusFromBh(cam, bhX, bhY)
      : 10;
    const killR = maxR * KILL_RADIUS_FRAC;
    const repelR = maxR * REPEL_RADIUS_FRAC;
    return { halfW, halfH, bhX, bhY, maxR, killR, repelR };
  }, [cam, camAspect]);

  const { pos, vel, bounced, count } = useMemo(() => {
    const { halfW, halfH, bhX, bhY, killR, maxR } = layout;
    const posArr = buildInitialPositions(pointCount, halfW, halfH, bhX, bhY, killR);
    const velArr = buildInitialVelocities(pointCount, posArr, bhX, bhY, maxR);
    const bouncedArr = new Uint8Array(pointCount);
    return { pos: posArr, vel: velArr, bounced: bouncedArr, count: pointCount };
  }, [pointCount, layout]);

  const pointColor = darkMode ? "#ffbd7a" : "#166534";

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const { halfW, halfH } = cam?.isPerspectiveCamera
      ? getFrustumHalfExtents(cam)
      : { halfW: 5.88, halfH: 3.31 };
    const bhX = halfW * BH_OFFSET_FRAC_X;
    const bhY = 0;
    const maxR = cam?.isPerspectiveCamera
      ? maxViewRadiusFromBh(cam, bhX, bhY)
      : 10;
    const killR = maxR * KILL_RADIUS_FRAC;
    const repelR = maxR * REPEL_RADIUS_FRAC;

    let mx = 0, my = 0, mouseActive = false;
    const m = mouseRef.current;
    if (m.active && !reduceMotion) {
      mouseActive = screenToPlaneCanvas(m.clientX, m.clientY, gl.domElement, camera, _mouseWorld);
      if (mouseActive) { mx = _mouseWorld.x; my = _mouseWorld.y; }
    }

    const grav = reduceMotion ? GRAVITY * 0.4 : GRAVITY;
    const swirlAmt = reduceMotion ? SWIRL * 0.3 : SWIRL;
    const damp = reduceMotion ? 0.986 : DAMPING;
    const tDamp = reduceMotion ? 0.94 : TANGENTIAL_DAMP;
    const offscreenW = halfW * 1.4;
    const offscreenH = halfH * 1.4;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const px = pos[ix];
      const py = pos[ix + 1];
      const dx = px - bhX;
      const dy = py - bhY;
      const r = Math.hypot(dx, dy);

      const u = hash01(i, 77);
      const pKillR = killR * (0.08 + u * u * 1.1);

      if (!Number.isFinite(r)) {
        bounced[i] = 0;
        respawnAtEdge(i, pos, vel, halfW, halfH, bhX, bhY, reduceMotion);
        continue;
      }

      if (r < pKillR) {
        if (bounced[i] >= 1) {
          bounced[i] = 0;
          respawnAtEdge(i, pos, vel, halfW, halfH, bhX, bhY, reduceMotion);
          continue;
        }
        bounced[i] = 1;
        const invR2 = 1 / (r + 1e-5);
        const outX = dx * invR2;
        const outY = dy * invR2;
        const bSpeed = BOUNCE_SPEED;
        const bSpread = (Math.random() - 0.5) * 0.8;
        vel[ix] = (outX + (-outY) * bSpread) * bSpeed;
        vel[ix + 1] = (outY + outX * bSpread) * bSpeed;
        pos[ix] = bhX + outX * (pKillR * 1.05);
        pos[ix + 1] = bhY + outY * (pKillR * 1.05);
        continue;
      }

      if (Math.abs(px) > offscreenW || Math.abs(py) > offscreenH) {
        bounced[i] = 0;
        respawnAtEdge(i, pos, vel, halfW, halfH, bhX, bhY, reduceMotion);
        continue;
      }

      const invR = 1 / r;
      const toX = -dx * invR;
      const toY = -dy * invR;
      const perpX = -dy * invR;
      const perpY = dx * invR;

      const gravAccel = grav / Math.max(r, pKillR);
      let ax = toX * gravAccel;
      let ay = toY * gravAccel;

      ax += perpX * swirlAmt;
      ay += perpY * swirlAmt;

      if (mouseActive) {
        const mdx = px - mx;
        const mdy = py - my;
        const mDist = Math.hypot(mdx, mdy);
        if (mDist < repelR && mDist > 0.01) {
          const fall = 1 - mDist / repelR;
          const f = (REPEL_STRENGTH * fall * fall) / mDist;
          ax += mdx * f;
          ay += mdy * f;
        }
      }

      let vx = (vel[ix] + ax * dt) * damp;
      let vy = (vel[ix + 1] + ay * dt) * damp;

      const vRad = vx * toX + vy * toY;
      const vRadX = toX * vRad;
      const vRadY = toY * vRad;
      vx = vRadX + (vx - vRadX) * tDamp;
      vy = vRadY + (vy - vRadY) * tDamp;

      const speed = Math.hypot(vx, vy);
      if (speed > MAX_SPEED) {
        const s = MAX_SPEED / speed;
        vx *= s;
        vy *= s;
      }

      vel[ix] = vx;
      vel[ix + 1] = vy;
      vel[ix + 2] = 0;

      pos[ix] += vx * dt;
      pos[ix + 1] += vy * dt;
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
      <points ref={pointsRef}>
        <bufferGeometry ref={geomRef}>
          <bufferAttribute
            attach="attributes-position"
            count={count}
            array={pos}
            itemSize={3}
            args={[pos, 3]}
          />
        </bufferGeometry>
        <pointsMaterial
          map={starTexture}
          size={darkMode ? 0.0825 : 0.094}
          color={pointColor}
          sizeAttenuation
          transparent
          opacity={darkMode ? 0.82 : 0.9}
          alphaTest={0.035}
          blending={darkMode ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={false}
          depthTest
          alphaToCoverage={false}
          toneMapped={false}
        />
      </points>
    </>
  );
}

/* ─── Hooks ─── */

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
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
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

/* ─── Public component ─── */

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
