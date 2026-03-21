import { useRef, useEffect, useMemo, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Vogel / sunflower disk layout in XY, z = 0 */
function buildVogelDisk(count: number, maxRadius: number, aspect: number): Float32Array {
  const rest = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const r = maxRadius * Math.sqrt(t);
    const theta = i * GOLDEN_ANGLE;
    rest[i * 3] = r * Math.cos(theta) * aspect;
    rest[i * 3 + 1] = r * Math.sin(theta);
    rest[i * 3 + 2] = 0;
  }
  return rest;
}

/** Optional thin concentric rings for extra structure */
function appendRingPoints(
  rest: Float32Array,
  startIndex: number,
  rings: number[],
  pointsPerRing: number,
  aspect: number
): number {
  let idx = startIndex;
  for (const ringR of rings) {
    for (let j = 0; j < pointsPerRing; j++) {
      if (idx >= rest.length / 3) return idx;
      const theta = (j / pointsPerRing) * Math.PI * 2;
      rest[idx * 3] = ringR * Math.cos(theta) * aspect;
      rest[idx * 3 + 1] = ringR * Math.sin(theta);
      rest[idx * 3 + 2] = 0;
      idx++;
    }
  }
  return idx;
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

function screenToPlaneZ0(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  camera: THREE.Camera,
  target: THREE.Vector3
): boolean {
  if (width <= 0 || height <= 0) return false;
  _ndc.x = (clientX / width) * 2 - 1;
  _ndc.y = -(clientY / height) * 2 + 1;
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
  const { camera } = useThree();
  const pointsRef = useRef<THREE.Points>(null);
  const geomRef = useRef<THREE.BufferGeometry>(null);

  const { rest, pos, vel, count } = useMemo(() => {
    const aspect = typeof window !== "undefined" ? window.innerWidth / Math.max(window.innerHeight, 1) : 1.6;
    const maxRadius = 6.2;
    const ringSlots = 3 * 48;
    const vogelCount = Math.max(0, pointCount - ringSlots);
    const restArr = new Float32Array(pointCount * 3);
    const vogel = buildVogelDisk(vogelCount, maxRadius, aspect);
    restArr.set(vogel.subarray(0, vogelCount * 3));
    appendRingPoints(restArr, vogelCount, [1.2, 2.4, 3.6], 48, aspect);
    const posArr = new Float32Array(restArr);
    const velArr = new Float32Array(pointCount * 3);
    return { rest: restArr, pos: posArr, vel: velArr, count: pointCount };
  }, [pointCount]);

  const pointColor = darkMode ? "#7bf1a8" : "#13531C";

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = mouseRef.current;
    let mx = 0;
    let my = 0;
    let mouseActive = false;
    if (m.active && !reduceMotion) {
      mouseActive = screenToPlaneZ0(m.clientX, m.clientY, m.width, m.height, camera, _mouseWorld);
      if (mouseActive) {
        mx = _mouseWorld.x;
        my = _mouseWorld.y;
      }
    }

    const springK = reduceMotion ? 14 : 10;
    const damping = reduceMotion ? 0.92 : 0.88;
    const repelRadius = reduceMotion ? 0 : 1.35;
    const repelStrength = reduceMotion ? 0 : 28;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const rx = rest[ix];
      const ry = rest[ix + 1];
      const rz = rest[ix + 2];
      let ax = springK * (rx - pos[ix]);
      let ay = springK * (ry - pos[ix + 1]);
      let az = springK * (rz - pos[ix + 2]);

      if (mouseActive) {
        const dx = pos[ix] - mx;
        const dy = pos[ix + 1] - my;
        const distSq = dx * dx + dy * dy + 1e-8;
        const dist = Math.sqrt(distSq);
        if (dist < repelRadius) {
          const t = 1 - dist / repelRadius;
          const falloff = t * t;
          const f = (repelStrength * falloff) / dist;
          ax += dx * f;
          ay += dy * f;
        }
      }

      vel[ix] = vel[ix] * damping + ax * dt;
      vel[ix + 1] = vel[ix + 1] * damping + ay * dt;
      vel[ix + 2] = vel[ix + 2] * damping + az * dt;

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
    <points ref={pointsRef}>
      <bufferGeometry ref={geomRef}>
        <bufferAttribute attach="attributes-position" count={count} array={pos} itemSize={3} args={[pos, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={darkMode ? 0.045 : 0.038}
        color={pointColor}
        sizeAttenuation
        transparent
        opacity={darkMode ? 0.85 : 0.75}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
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

function useResponsivePointCount(): number {
  const [n, setN] = useState(3200);
  useEffect(() => {
    const update = () => {
      const mobile = window.matchMedia("(max-width: 640px)").matches;
      setN(mobile ? 1400 : 3200);
    };
    update();
    const mq = window.matchMedia("(max-width: 640px)");
    mq.addEventListener("change", update);
    window.addEventListener("resize", update, { passive: true });
    return () => {
      mq.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return n;
}

/**
 * Full-screen WebGL background for Prototypes routes: interactive star field
 * (Vogel disk + rings, mouse repulsion, spring return). Replaces the old globe.
 */
export default function SpinningGlobe({ darkMode }: { darkMode: boolean }) {
  const mouseRef = usePointerPlaneRef();
  const reduceMotion = useReducedMotionFlag();
  const pointCount = useResponsivePointCount();

  const bgColor = darkMode ? "#000000" : "#ffffff";
  const fogColor = darkMode ? "#000000" : "#ffffff";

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
          dpr={[1, 2]}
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
