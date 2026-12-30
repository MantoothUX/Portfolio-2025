import { useRef, useEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Pause, Play } from "lucide-react";
import * as THREE from "three";

/* ─── Tuning ─── */

/** Length of the star tunnel. A star that passes the camera re-enters at the far end. */
const DEPTH = 60;
/** World units per second. A star takes about 55s to cross the full depth. */
const SPEED = 1.1;
const STAR_SIZE = 0.058;
const FOV = 45;
const TAN_HALF_FOV = Math.tan((FOV * Math.PI) / 360);

const rawColor = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const DARK_COLORS = ["#ffffff", "#c4d6ff", "#ffbd7a", "#7bf1a8"].map(rawColor);
const LIGHT_COLORS = ["#13531c", "#3f7d58", "#8a6a2f", "#16a34a"].map(rawColor);

/* ─── Shaders: all star motion runs on the GPU ─── */

const vertexShader = /* glsl */ `
  attribute vec4 aSeed; // size, color pick, twinkle phase, brightness
  uniform float uTravel, uTime, uDepth, uPx, uSize;
  uniform vec2 uHalf, uVanish, uSteer;
  varying float vAlpha;
  varying float vPick;
  void main() {
    float d = uDepth - mod(position.z * uDepth + uTravel, uDepth) + 0.4;
    vec3 p = vec3(position.xy * uHalf, -d);
    p.xy -= uSteer * (1.0 - d / uDepth) * 0.9;
    gl_Position = projectionMatrix * vec4(p, 1.0);
    gl_Position.xy += uVanish * gl_Position.w;
    float px = uSize * aSeed.x * uPx / d;
    // Near one pixel, dim instead of shrinking, so distant stars don't shimmer.
    float dim = min(px / 1.4, 1.0);
    gl_PointSize = clamp(px, 1.4, 16.0 * uPx / 400.0) * 2.0;
    float farFade = 1.0 - smoothstep(0.7, 1.0, d / uDepth);
    float nearFade = smoothstep(0.6, 4.0, d);
    float twinkle = 0.88 + 0.12 * sin(uTime * (0.4 + aSeed.z) + aSeed.z * 40.0);
    vAlpha = dim * farFade * nearFade * twinkle * aSeed.w;
    vPick = aSeed.y;
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColors[4];
  varying float vAlpha;
  varying float vPick;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-r * r * 7.0) + exp(-r * r * 40.0) * 0.6;
    a *= 1.0 - smoothstep(0.8, 1.0, r);
    vec3 color = vPick < 0.62 ? uColors[0] : vPick < 0.82 ? uColors[1] : vPick < 0.95 ? uColors[2] : uColors[3];
    gl_FragColor = vec4(color, min(a, 1.0) * vAlpha);
  }`;

function createStarGeometry(count: number): THREE.BufferGeometry {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = Math.random() * 2 - 1;
    pos[i * 3 + 1] = Math.random() * 2 - 1;
    pos[i * 3 + 2] = Math.random();
    seed[i * 4] = 0.45 + Math.pow(Math.random(), 6) * 1.9; // many small, few bright
    seed[i * 4 + 1] = Math.random();
    seed[i * 4 + 2] = Math.random();
    seed[i * 4 + 3] = 0.45 + Math.random() * 0.55;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  return geometry;
}

/* ─── Star stream ─── */

function StarStream({ darkMode, paused }: { darkMode: boolean; paused: boolean }) {
  const { size, gl } = useThree();
  const pointer = usePointerRef();
  // `flow` eases between 0 and 1 so pausing coasts to a stop.
  const motion = useRef({ flow: paused ? 0 : 1, time: 0, steerX: 0, steerY: 0 });
  const count = getStarCount(size.width);

  const geometry = useMemo(() => createStarGeometry(count), [count]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: darkMode ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTravel: { value: 0 },
          uTime: { value: 0 },
          uDepth: { value: DEPTH },
          uPx: { value: 1 },
          uSize: { value: STAR_SIZE },
          uHalf: { value: new THREE.Vector2() },
          uVanish: { value: new THREE.Vector2() },
          uSteer: { value: new THREE.Vector2() },
          uColors: { value: darkMode ? DARK_COLORS : LIGHT_COLORS },
        },
      }),
    [darkMode]
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = motion.current;
    m.flow += ((paused ? 0 : 1) - m.flow) * (1 - Math.exp(-dt * 4));
    if (paused && m.flow < 0.002) m.flow = 0;
    m.time += dt * m.flow;
    const follow = (1 - Math.exp(-dt * 1.2)) * m.flow;
    m.steerX += (pointer.current.x - m.steerX) * follow;
    m.steerY += (pointer.current.y - m.steerY) * follow;

    // Stars stream from the open space: right of the panel, or below it on small screens.
    const vx = size.width > 900 ? 0.44 : 0;
    const vy = size.width > 900 ? 0.06 : -0.38;
    const halfH = TAN_HALF_FOV * DEPTH;
    const u = material.uniforms;
    u.uHalf.value.set(
      halfH * (size.width / size.height) * (1 + Math.abs(vx)) * 1.05,
      halfH * (1 + Math.abs(vy)) * 1.05
    );
    u.uVanish.value.set(vx, vy);
    u.uTravel.value = (m.time * SPEED) % DEPTH;
    u.uTime.value = m.time;
    u.uSteer.value.set(m.steerX, m.steerY);
    u.uPx.value = (size.height * gl.getPixelRatio()) / (2 * TAN_HALF_FOV);
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

/* ─── Hooks ─── */

/** Mouse position in -1..1, used to steer gently. Touch is ignored. */
function usePointerRef(): RefObject<{ x: number; y: number }> {
  const ref = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      ref.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      ref.current.y = 1 - (e.clientY / window.innerHeight) * 2;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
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

function getStarCount(width: number): number {
  const base = width <= 640 ? 13_000 : width <= 960 ? 18_000 : 26_000;
  return Math.round(base * getNetworkParticleScale());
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
  const reduceMotion = useReducedMotionFlag();
  const webglReady = useDeferWebGLMount();
  const maxDpr = useMemo(() => getNetworkMaxDpr(), []);
  // The visitor's own choice wins; otherwise follow the system motion setting.
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const paused = userPaused ?? reduceMotion;

  return (
    <>
      <div
        className="fixed inset-0 overflow-hidden z-0 pointer-events-none"
        style={{ background: "var(--grain) var(--paper)" }}
        aria-hidden
      >
        {webglReady && (
          <Canvas
            camera={{ position: [0, 0, 0], fov: FOV, near: 0.1, far: DEPTH * 2 }}
            dpr={[1, maxDpr] as [number, number]}
            gl={{ antialias: false, alpha: true }}
            style={{ pointerEvents: "none" }}
          >
            <StarStream darkMode={darkMode} paused={paused} />
          </Canvas>
        )}
      </div>
      {/* Portaled so page content can't cover it. WCAG 2.2.2 requires a pause control. */}
      {webglReady &&
        createPortal(
          <button
            type="button"
            onClick={() => setUserPaused(!paused)}
            aria-label={paused ? "Play background animation" : "Pause background animation"}
            className="fixed left-4 bottom-24 sm:left-6 sm:bottom-6 z-40 grid h-11 w-11 cursor-pointer place-items-center rounded-full border border-(--edge) bg-white/70 text-[#13531C] backdrop-blur-md transition-transform duration-150 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current dark:bg-zinc-900/60 dark:text-[#7bf1a8]"
          >
            {paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
          </button>,
          document.body
        )}
    </>
  );
}
