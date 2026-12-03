"use client";
// Horn Hop: a one-tap game for killing time. Tap to flap the unicorn through gaps between cloud stacks.
// Nothing here touches the database; the best score lives on this phone only.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { makeSound } from "./sound";

const W = 360, H = 560, GRAV = 1500, FLAP = -440, SPEED = 150, GAP = 170, EVERY = 215, R = 17, COL = 64;
type Col = { x: number; gapY: number; gap: number; scored: boolean };
// Gets harder with every point up to 30, then stays there: faster, slightly tighter gaps, closer stacks, bigger height jumps.
const ramp = (pts: number) => Math.min(pts, 30) / 30;
const speedAt = (t: number) => SPEED + 70 * t, gapAt = (t: number) => GAP - 40 * t, everyAt = (t: number) => EVERY - 35 * t;
type Spark = { x: number; y: number; vx: number; vy: number; life: number; c: string; r: number };
const HEAD_PATH = ("M130 450 C128 350 160 270 226 216 L300 216 C334 226 384 268 426 302 C448 322 446 350 424 360 C398 368 362 352 338 346 C326 384 306 416 296 450 Z");
const bestKey = "hornhop:best";
const muteKey = "hornhop:mute";
const loadMute = () => { try { return localStorage.getItem(muteKey) === "1"; } catch { return false; } };
const loadBest = () => { try { return Number(localStorage.getItem(bestKey)) || 0; } catch { return 0; } };

export default function Play() {
  const cv = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [phase, setPhase] = useState<"ready" | "play" | "over">("ready");
  const flap = useRef<() => void>(() => {});
  const muted = useRef(false);
  const [mute, setMute] = useState(false);

  useEffect(() => {
    const c = cv.current!, g = c.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches; // no twinkle, drift, trail or sparkles
    muted.current = loadMute(); setMute(muted.current);
    const snd = makeSound(() => muted.current);
    const HEAD = new Path2D(HEAD_PATH); // made here because the server has no Path2D
    let y = H / 2, vy = 0, cols: Col[] = [], dist = EVERY - 120, pts = 0, state: "ready" | "play" | "over" = "ready", last = 0, raf = 0, bestNow = loadBest();
    let trail: { x: number; y: number }[] = [], sparks: Spark[] = [], shake = 0;
    const stars = Array.from({ length: 36 }, (_, i) => ({ x: (i * 97) % W, y: (i * 53) % (H - 80), r: 1 + (i % 3) * 0.7, ph: i }));
    const drifters = Array.from({ length: 5 }, (_, i) => ({ x: (i * 83) % W, y: 70 + ((i * 131) % (H - 200)), s: 0.6 + (i % 3) * 0.35, v: 10 + (i % 3) * 7 }));
    setBest(bestNow);
    const reset = () => { y = H / 2; vy = 0; cols = []; trail = []; dist = EVERY - 120; pts = 0; setScore(0); setFresh(false); };
    const burst = (x: number, yy: number, n: number, colours: string[], speed: number) => {
      if (calm) return;
      for (let k = 0; k < n; k++) { const a = Math.random() * 7, v = speed * (0.4 + Math.random()); sparks.push({ x, y: yy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: 1, c: colours[k % colours.length], r: 2 + Math.random() * 3 }); }
    };
    const lose = () => {
      state = "over"; setPhase("over"); haptic(3); snd.crash(); shake = calm ? 0 : 0.3;
      if (pts > bestNow) {
        if (bestNow > 0) { setFresh(true); setTimeout(snd.best, 450); burst(W / 2, H / 2, 60, ["#ffd166", "#ff7eb6", "#fff", "#8ef0d4"], 260); }
        bestNow = pts; setBest(pts); try { localStorage.setItem(bestKey, String(pts)); } catch { /* private mode: skip */ }
      }
    };
    flap.current = () => {
      snd.start(); snd.music(true); // the first tap is what lets iOS play sound
      if (state === "over") { reset(); state = "ready"; setPhase("ready"); return; }
      if (state === "ready") { state = "play"; setPhase("play"); }
      vy = FLAP; haptic(); snd.hop(); burst(52, y + 10, 5, ["#ffd166", "#fff", "#ff7eb6"], 70);
    };
    const sparkle = (x: number, yy: number, r: number) => { // a four-point star
      g.beginPath(); g.moveTo(x, yy - r); g.quadraticCurveTo(x, yy, x + r, yy); g.quadraticCurveTo(x, yy, x, yy + r); g.quadraticCurveTo(x, yy, x - r, yy); g.quadraticCurveTo(x, yy, x, yy - r); g.fill();
    };
    // a cloud stack: solid puffs right up to the gap edge (that edge is exactly where you collide), softer puffs behind
    const stack = (x: number, edge: number, up: boolean) => {
      const dir = up ? -1 : 1;
      for (let i = 0; i < 24; i++) {
        const r = COL / 2 + ((i * 7) % 5), yy = edge + dir * (r + i * 30), cx = x + COL / 2 + (i % 2 ? 4 : -4);
        if (yy < -60 || yy > H + 60) break;
        const gr = g.createRadialGradient(cx, yy, r * 0.55, cx, yy, r);
        gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0.35)");
        g.fillStyle = gr; g.beginPath(); g.arc(cx, yy, r, 0, 7); g.fill();
      }
    };
    const draw = (t: number) => {
      const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#7c4dff"); sky.addColorStop(0.7, "#4a6fd0"); sky.addColorStop(1, "#0b7a6f");
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * shake * 20, (Math.random() - 0.5) * shake * 20);
      g.fillStyle = sky; g.fillRect(-20, -20, W + 40, H + 40);
      g.fillStyle = "#fff";
      for (const s of stars) { g.globalAlpha = calm ? 0.7 : 0.45 + 0.45 * Math.sin(t / 420 + s.ph); sparkle(s.x, s.y, s.r * 2.4); }
      g.globalAlpha = 0.16;
      for (const d of drifters) { for (const [dx, dy, r] of [[0, 0, 16], [18, -7, 20], [38, 0, 15]]) { g.beginPath(); g.arc(d.x + dx * d.s, d.y + dy * d.s, r * d.s, 0, 7); g.fill(); } }
      g.globalAlpha = 1;
      for (const o of cols) { stack(o.x, o.gapY - o.gap / 2, true); stack(o.x, o.gapY + o.gap / 2, false); }
      // rainbow ribbon behind the unicorn
      if (!calm && trail.length > 1) {
        ["#ff5d73", "#ffb04a", "#ffe066", "#6be08f", "#5ab0ff", "#a67cff"].forEach((col, k) => {
          g.strokeStyle = col; g.lineWidth = 4; g.lineCap = "round"; g.beginPath();
          trail.forEach((p, i) => (i ? g.lineTo(p.x, p.y + (k - 2.5) * 4.2) : g.moveTo(p.x, p.y + (k - 2.5) * 4.2))); g.globalAlpha = 0.85; g.stroke();
        });
        g.globalAlpha = 1;
      }
      // unicorn: tilts with its speed
      g.save(); g.translate(70, y); g.rotate(Math.max(-0.5, Math.min(0.7, vy / 700)));
      g.scale(0.17, 0.17); g.translate(-290, -300);
      g.fillStyle = "#ffd166"; g.beginPath(); g.moveTo(214, 214); g.lineTo(322, 52); g.lineTo(308, 226); g.fill();
      g.fillStyle = "#ff7eb6"; g.beginPath(); g.moveTo(226, 218); g.bezierCurveTo(170, 250, 130, 320, 130, 450); g.lineTo(60, 450); g.bezierCurveTo(56, 330, 130, 250, 196, 206); g.fill();
      g.fillStyle = "#fff"; g.fill(HEAD);
      g.fillStyle = "#ffb0d0"; g.beginPath(); g.arc(372, 318, 22, 0, 7); g.fill(); // blush
      g.fillStyle = "#2b2140"; g.beginPath(); g.arc(340, 286, 14, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(345, 281, 5, 0, 7); g.fill();
      g.restore();
      for (const p of sparks) { g.globalAlpha = Math.max(0, p.life); g.fillStyle = p.c; sparkle(p.x, p.y, p.r * 1.6); }
      g.globalAlpha = 1; g.restore();
    };
    const tick = (t: number) => {
      const dt = Math.min((t - (last || t)) / 1000, 0.04); last = t;
      if (state === "ready") y = H / 2 + Math.sin(t / 250) * 8;
      if (!calm) {
        for (const d of drifters) { d.x -= d.v * dt * (state === "over" ? 0 : 1); if (d.x < -80) d.x = W + 40; }
        trail.forEach((p) => (p.x -= speedAt(ramp(pts)) * dt));
        trail = trail.filter((p) => p.x > 20);
        if (state !== "over") trail.push({ x: 52, y: y + 6 });
        if (trail.length > 28) trail.shift();
      }
      sparks = sparks.filter((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt * 1.1; return p.life > 0; });
      shake = Math.max(0, shake - dt);
      if (state === "play") {
        vy += GRAV * dt; y += vy * dt; dist += speedAt(ramp(pts)) * dt;
        const t = ramp(pts), gap = gapAt(t);
        if (dist >= everyAt(t)) {
          // the next gap can only sit so far from the last one, so every stack stays reachable
          const prev = cols.length ? cols[cols.length - 1].gapY : H / 2, reach = 110 + 120 * t;
          const lo = Math.max(100 + gap / 2, prev - reach), hi = Math.min(H - 100 - gap / 2, prev + reach);
          dist = 0; cols.push({ x: W + 10, gapY: lo + Math.random() * (hi - lo), gap, scored: false });
        }
        for (const o of cols) {
          o.x -= speedAt(t) * dt;
          if (!o.scored && o.x + COL < 70 - R) { o.scored = true; pts++; setScore(pts); snd.point(); burst(70, y, 8, ["#ffd166", "#fff"], 120); }
          const hitX = 70 + R > o.x + 6 && 70 - R < o.x + COL - 6;
          if (hitX && (y - R < o.gapY - o.gap / 2 || y + R > o.gapY + o.gap / 2)) lose();
        }
        cols = cols.filter((o) => o.x > -COL - 20);
        if (y + R > H || y - R < -60) lose();
      }
      draw(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => { if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); flap.current(); } };
    window.addEventListener("keydown", key);
    return () => { snd.close(); cancelAnimationFrame(raf); window.removeEventListener("keydown", key); };
  }, []);

  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-3 p-4">
      <div className="flex w-full items-center justify-between">
        <Link href="/" className="rounded-xl border px-3 py-2 text-sm">Back</Link>
        <h1 className="text-xl font-bold">Horn Hop</h1>
        <span className="flex min-w-[4.5rem] flex-col items-end text-sm text-subtle">
          Best {best}
          <button type="button" aria-pressed={mute} onClick={() => { const m = !mute; setMute(m); muted.current = m; try { localStorage.setItem(muteKey, m ? "1" : "0"); } catch { /* private mode: skip */ } }} className="underline">{mute ? "Sound off" : "Sound on"}</button>
        </span>
      </div>
      <div className="relative w-full select-none" style={{ aspectRatio: `${W} / ${H}`, touchAction: "manipulation" }}>
        <canvas ref={cv} role="img" aria-label="Horn Hop game" className="size-full rounded-2xl" onPointerDown={() => flap.current()} />
        <p className="pointer-events-none absolute left-0 right-0 top-4 text-center text-5xl font-bold text-white drop-shadow tabular-nums" aria-live="off">{score}</p>
        {phase !== "play" && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-white drop-shadow">
            <p className="text-2xl font-bold">{phase === "over" ? (fresh ? "New best!" : "Splat!") : "Tap to hop"}</p>
            <p className="text-sm">{phase === "over" ? `You scored ${score}. Tap to go again.` : "Fly through the gaps in the clouds."}</p>
          </div>
        )}
      </div>
      <p className="text-xs text-subtle">Tap the screen or press Space. Your best score stays on this phone. Sound won&apos;t play if your iPhone is on silent.</p>
    </main>
  );
}
