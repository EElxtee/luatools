import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Hypercore boot: ignition, particle convergence, glass materialisation, then
    the plate flies into the titlebar slot and the shell takes over.
    Everything runs on one canvas + CSS transforms, and every loop, listener
    and timer is torn down the moment the sequence ends. */

const IGNITE = 150;
const ASSEMBLE = 1050;
const EXIT = 620;
const MAX_HOLD = 9000;
const CANVAS_END = 1180;

type Phase = "boot" | "hold" | "out" | "done";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function accentRgb() {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--primary")
    .trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(raw);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  return { r: 139, g: 124, b: 255 };
}

/** Soft dot sprite: one gradient per boot instead of one per particle. */
function makeSprite(r: number, g: number, b: number) {
  const side = 64;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const half = side / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.16, `rgba(${r},${g},${b},0.95)`);
  grad.addColorStop(0.5, `rgba(${r},${g},${b},0.22)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, side, side);
  return canvas;
}

type Particle = {
  a0: number;
  a1: number;
  r0: number;
  r1: number;
  spin: number;
  size: number;
  depth: number;
  wob: number;
  x: number;
  y: number;
  px: number;
  py: number;
};

export function Splash({ ready }: { ready: boolean }) {
  const [phase, setPhase] = useState<Phase>("boot");
  const [motion] = useState(
    () =>
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      document.documentElement.dataset.motion !== "off",
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const plateRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const started = useRef(performance.now());

  // One exit path for every case: choreography done and data landed, or the
  // shell is taking too long and the interface behind already renders.
  useEffect(() => {
    if (phase === "out" || phase === "done") return;
    const timers: number[] = [];
    const elapsed = performance.now() - started.current;

    if (!motion) {
      timers.push(
        window.setTimeout(() => setPhase("out"), Math.max(0, 380 - elapsed)),
      );
    } else if (ready) {
      timers.push(
        window.setTimeout(
          () => setPhase("out"),
          Math.max(0, ASSEMBLE - elapsed),
        ),
      );
    } else {
      // Past the choreography with nothing to hand over to: park the core,
      // no spinning, and release the shell the moment the snapshot lands.
      timers.push(
        window.setTimeout(
          () => setPhase((p) => (p === "boot" ? "hold" : p)),
          Math.max(0, ASSEMBLE + 50 - elapsed),
        ),
      );
      timers.push(
        window.setTimeout(() => setPhase("out"), Math.max(0, MAX_HOLD - elapsed)),
      );
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [phase, ready, motion]);

  // Flight path + shell reveal. Layout effect so the plate gets its target
  // before the first frame of the exit animation.
  useLayoutEffect(() => {
    if (phase !== "out") return;
    const root = rootRef.current;
    const plate = plateRef.current;
    const target = document.querySelector<HTMLElement>("[data-boot-logo]");

    if (root && plate) {
      const from = plate.getBoundingClientRect();
      const to = target?.getBoundingClientRect();
      const scale = to && from.width ? to.width / from.width : 0.22;
      const dx = to ? to.left + to.width / 2 - (from.left + from.width / 2) : 0;
      const dy = to ? to.top + to.height / 2 - (from.top + from.height / 2) : 0;
      root.style.setProperty("--hc-dx", `${dx.toFixed(1)}px`);
      root.style.setProperty("--hc-dy", `${dy.toFixed(1)}px`);
      root.style.setProperty("--hc-scale", `${scale.toFixed(3)}`);
    }

    document.documentElement.dataset.boot = "reveal";
    const done = window.setTimeout(() => setPhase("done"), EXIT + 60);
    return () => {
      window.clearTimeout(done);
      delete document.documentElement.dataset.boot;
    };
  }, [phase]);

  // Canvas is alive for the choreography only.
  useEffect(() => {
    if (!motion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const accent = accentRgb();
    const spark = makeSprite(accent.r, accent.g, accent.b);
    const accentCss = `rgb(${accent.r},${accent.g},${accent.b})`;
    const plate = plateRef.current;

    let width = 0;
    let height = 0;
    let scale = 1;
    let cx = 0;
    let cy = 0;
    let radius = 0;
    let frame = 0;
    let alive = true;

    const measure = () => {
      scale = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      radius = Math.min(width, height);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const box = plate?.getBoundingClientRect();
      cx = box && box.width ? box.left + box.width / 2 : width / 2;
      cy = box && box.height ? box.top + box.height / 2 : height / 2;
    };
    measure();

    // Enough particles to read as a field, few enough to stay cheap at 120 Hz.
    const count = Math.round(Math.min(150, Math.max(80, (width * height) / 12000)));
    const particles: Particle[] = Array.from({ length: count }, (_, i) => {
      const a0 = (i / count) * Math.PI * 2 + Math.random() * 0.22;
      const r0 = 0.42 + Math.random() * 0.5;
      const a1 = a0 + (Math.random() - 0.5) * 0.9;
      const r1 = 0.16 + Math.random() * 0.12;
      return {
        a0,
        a1,
        r0,
        r1,
        spin: (Math.random() - 0.5) * 0.5,
        size: 1.1 + Math.random() * 2.1,
        depth: 0.35 + Math.random() * 0.65,
        wob: Math.random() * Math.PI * 2,
        x: 0,
        y: 0,
        px: 0,
        py: 0,
      };
    });

    const draw = (t: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = "lighter";

      // Dark ignition: a point of light, then its shockwave.
      if (t < 520) {
        const e = easeOut(clamp01(t / IGNITE));
        const halo = 26 + radius * 0.34 * e;
        const alpha = (1 - clamp01((t - 80) / 400)) * 0.95;
        if (alpha > 0.01) {
          ctx.globalAlpha = alpha;
          ctx.drawImage(spark, cx - halo, cy - halo, halo * 2, halo * 2);
        }
        const wave = easeOut(clamp01((t - 40) / 470));
        ctx.globalAlpha = (1 - wave) * 0.5;
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 18 + radius * 0.62 * wave, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Energy formation: dust pulls in from the edge onto the core lattice.
      const form = easeOut(clamp01((t - 105) / 300));
      const burst = clamp01((t - 700) / 430);
      const appear = clamp01((t - 70) / 220);
      const xs = new Float32Array(count);
      const ys = new Float32Array(count);

      for (let i = 0; i < count; i += 1) {
        const p = particles[i];
        const angle = p.a0 + (p.a1 - p.a0) * form + p.spin * t * 0.00012;
        const swirl = radius * 0.52;
        const r = (p.r0 + (p.r1 - p.r0) * form) * swirl;
        const push = burst * burst * p.depth * radius * 0.5;
        const wobble = 1 + 0.05 * Math.sin(t * 0.0022 + p.wob);
        const x = cx + Math.cos(angle) * (r + push) * wobble;
        const y = cy + Math.sin(angle) * (r + push) * wobble * 0.88;
        xs[i] = x;
        ys[i] = y;

        if (form < 1 && t < 700 && p.px !== 0) {
          ctx.globalAlpha = appear * (1 - form) * 0.28 * p.depth;
          ctx.strokeStyle = accentCss;
          ctx.lineWidth = Math.max(0.4, p.size * 0.4);
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        p.px = x;
        p.py = y;

        const alpha = appear * (1 - burst) * (0.22 + p.depth * 0.75);
        if (alpha <= 0.01) continue;
        const side = p.size * (1.6 + p.depth * 2.6);
        ctx.globalAlpha = alpha;
        ctx.drawImage(spark, x - side / 2, y - side / 2, side, side);
      }

      // Geometric composition: neighbouring sparks join into a constellation.
      if (t > 340 && t < 780) {
        const alpha =
          clamp01((t - 340) / 180) * (1 - clamp01((t - 690) / 120)) * 0.22;
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 0.55;
        const limit = radius * 0.13;
        const limit2 = limit * limit;
        for (let i = 0; i < count; i += 1) {
          for (let j = i + 1; j < Math.min(i + 6, count); j += 1) {
            const dx = xs[i] - xs[j];
            const dy = ys[i] - ys[j];
            const d2 = dx * dx + dy * dy;
            if (d2 > limit2) continue;
            ctx.globalAlpha = alpha * (1 - Math.sqrt(d2) / limit);
            ctx.beginPath();
            ctx.moveTo(xs[i], ys[i]);
            ctx.lineTo(xs[j], ys[j]);
            ctx.stroke();
          }
        }
      }

      // Machined ring around the plate: draws itself, holds, dissolves.
      if (t > 360 && t < 980) {
        const alpha =
          clamp01((t - 360) / 220) * (1 - clamp01((t - 860) / 140)) * 0.18;
        const rot = (t - 360) * 0.00019;
        const ring = radius * 0.24 * (0.9 + 0.1 * form);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        for (let i = 0; i <= 6; i += 1) {
          const a = rot + (i * Math.PI) / 3;
          const x = cx + Math.cos(a) * ring;
          const y = cy + Math.sin(a) * ring * 0.94;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        for (let i = 0; i < 6; i += 1) {
          const a = rot + (i * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * ring, cy + Math.sin(a) * ring * 0.94);
          ctx.lineTo(cx + Math.cos(a) * ring * 1.22, cy + Math.sin(a) * ring * 1.15);
          ctx.stroke();
        }
      }

      // Light pass across the glass while the mark materialises.
      if (t > 560 && t < 830) {
        const k = clamp01((t - 560) / 270);
        const alpha = Math.sin(Math.PI * k) * 0.3;
        const half = radius * 0.3;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - half, cy);
        ctx.lineTo(cx + half, cy);
        ctx.stroke();
        ctx.lineWidth = 5;
        ctx.globalAlpha = alpha * 0.35;
        ctx.stroke();
      }

      // Release: one clean ring leaves the core as the field disperses.
      if (t > 660) {
        const k = clamp01((t - 660) / 420);
        ctx.globalAlpha = (1 - k) * 0.45;
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 1.6 - k;
        ctx.beginPath();
        ctx.arc(cx, cy, 120 + radius * 0.75 * easeOut(k), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const onResize = () => measure();
    window.addEventListener("resize", onResize, { passive: true });

    const t0 = performance.now();
    const tick = (now: number) => {
      if (!alive) return;
      const t = now - t0;
      draw(t);
      if (t < CANVAS_END) frame = window.requestAnimationFrame(tick);
      else canvas.classList.add("hc-canvas--idle");
    };
    frame = window.requestAnimationFrame(tick);

    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [motion]);

  if (phase === "done") return null;

  return (
    <div
      ref={rootRef}
      data-phase={phase}
      aria-hidden="true"
      className="hc-root"
    >
      <div className="hc-backdrop">
        <div className="hc-grid" />
        <canvas ref={canvasRef} className="hc-canvas" />
        <div className="hc-glow" />
        <div className="hc-vignette" />
      </div>

      <div className="hc-stage">
        <div className="hc-core">
          <div className="hc-frame" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>

          <div ref={plateRef} className="hc-plate" data-hc-plate>
            <span className="hc-halo" />
            <img src="/logo.png" alt="" draggable={false} className="hc-logo" />
            <span className="hc-scan" />
            <span className="hc-sheen" />
            <span className="hc-edge" />
          </div>
        </div>

        <div className="hc-copy">
          <div className="hc-word">LuaTools</div>
          <div className="hc-tag">steam toolkit</div>
          <div className="hc-progress">
            <span />
          </div>
        </div>

        <div className="hc-status">
          <span className="hc-status-dot" /> sincronizzazione interfaccia
        </div>
      </div>
    </div>
  );
}
