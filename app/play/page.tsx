"use client";
// Horn Hop: a one-tap game for killing time. Tap to flap the unicorn through gaps between cloud stacks.
// Nothing here touches the database; the best score lives on this phone only.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";

const W = 360, H = 560, GRAV = 1500, FLAP = -440, SPEED = 150, GAP = 170, EVERY = 215, R = 17, COL = 64;
type Col = { x: number; gapY: number; scored: boolean };
const HEAD_PATH = ("M130 450 C128 350 160 270 226 216 L300 216 C334 226 384 268 426 302 C448 322 446 350 424 360 C398 368 362 352 338 346 C326 384 306 416 296 450 Z");
const bestKey = "hornhop:best";
const loadBest = () => { try { return Number(localStorage.getItem(bestKey)) || 0; } catch { return 0; } };

export default function Play() {
  const cv = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [phase, setPhase] = useState<"ready" | "play" | "over">("ready");
  const flap = useRef<() => void>(() => {});

  useEffect(() => {
    const c = cv.current!, g = c.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const HEAD = new Path2D(HEAD_PATH); // made here because the server has no Path2D
    let y = H / 2, vy = 0, cols: Col[] = [], dist = 0, pts = 0, state: "ready" | "play" | "over" = "ready", last = 0, raf = 0, bestNow = loadBest();
    setBest(bestNow); // eslint-disable-line react-hooks/set-state-in-effect -- the saved score only exists in the browser
    const reset = () => { y = H / 2; vy = 0; cols = []; dist = EVERY - 120; pts = 0; setScore(0); };
    reset();
    const lose = () => {
      state = "over"; setPhase("over"); haptic(3);
      if (pts > bestNow) { bestNow = pts; setBest(pts); try { localStorage.setItem(bestKey, String(pts)); } catch { /* private mode: skip */ } }
    };
    flap.current = () => {
      if (state === "over") { reset(); state = "ready"; setPhase("ready"); return; }
      if (state === "ready") { state = "play"; setPhase("play"); }
      vy = FLAP; haptic();
    };
    const cloud = (cx: number, cy: number, r: number) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); };
    const draw = () => {
      const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#7c4dff"); sky.addColorStop(1, "#0b7a6f");
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      for (const o of cols) {
        for (let cy = o.gapY - GAP / 2 + 20; cy > -40; cy -= 34) { cloud(o.x + COL / 2, cy, COL / 2 + (cy % 3)); }
        for (let cy = o.gapY + GAP / 2 - 20; cy < H + 40; cy += 34) { cloud(o.x + COL / 2, cy, COL / 2 + (cy % 3)); }
      }
      // unicorn: tilts with its speed
      g.save(); g.translate(70, y); g.rotate(Math.max(-0.5, Math.min(0.7, vy / 700)));
      g.scale(0.17, 0.17); g.translate(-290, -300);
      g.fillStyle = "#ffd166"; g.beginPath(); g.moveTo(214, 214); g.lineTo(322, 52); g.lineTo(308, 226); g.fill();
      g.fillStyle = "#ff7eb6"; g.beginPath(); g.moveTo(226, 218); g.bezierCurveTo(170, 250, 130, 320, 130, 450); g.lineTo(60, 450); g.bezierCurveTo(56, 330, 130, 250, 196, 206); g.fill();
      g.fillStyle = "#fff"; g.fill(HEAD);
      g.fillStyle = "#2b2140"; g.beginPath(); g.arc(340, 286, 14, 0, 7); g.fill();
      g.restore();
    };
    const tick = (t: number) => {
      const dt = Math.min((t - (last || t)) / 1000, 0.04); last = t;
      if (state === "ready") y = H / 2 + Math.sin(t / 250) * 8;
      if (state === "play") {
        vy += GRAV * dt; y += vy * dt; dist += SPEED * dt;
        if (dist >= EVERY) { dist = 0; cols.push({ x: W + 10, gapY: 150 + Math.random() * (H - 300), scored: false }); }
        for (const o of cols) {
          o.x -= SPEED * dt;
          if (!o.scored && o.x + COL < 70 - R) { o.scored = true; pts++; setScore(pts); }
          const hitX = 70 + R > o.x + 6 && 70 - R < o.x + COL - 6;
          if (hitX && (y - R < o.gapY - GAP / 2 || y + R > o.gapY + GAP / 2)) lose();
        }
        cols = cols.filter((o) => o.x > -COL - 20);
        if (y + R > H || y - R < -60) lose();
      }
      draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => { if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); flap.current(); } };
    window.addEventListener("keydown", key);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", key); };
  }, []);

  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-3 p-4">
      <div className="flex w-full items-center justify-between">
        <Link href="/" className="rounded-xl border px-3 py-2 text-sm">Back</Link>
        <h1 className="text-xl font-bold">Horn Hop</h1>
        <span className="min-w-[4.5rem] text-right text-sm text-subtle">Best {best}</span>
      </div>
      <div className="relative w-full select-none" style={{ aspectRatio: `${W} / ${H}`, touchAction: "manipulation" }}>
        <canvas ref={cv} role="img" aria-label="Horn Hop game" className="size-full rounded-2xl" onPointerDown={() => flap.current()} />
        <p className="pointer-events-none absolute left-0 right-0 top-4 text-center text-5xl font-bold text-white drop-shadow tabular-nums" aria-live="off">{score}</p>
        {phase !== "play" && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-white drop-shadow">
            <p className="text-2xl font-bold">{phase === "over" ? "Splat!" : "Tap to hop"}</p>
            <p className="text-sm">{phase === "over" ? `You scored ${score}. Tap to go again.` : "Fly through the gaps in the clouds."}</p>
          </div>
        )}
      </div>
      <p className="text-xs text-subtle">Tap the screen or press Space. Your best score stays on this phone.</p>
    </main>
  );
}
