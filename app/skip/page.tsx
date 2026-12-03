"use client";
// Sky Skip: hop the unicorn up the night sky, one lane at a time. Tap to go forward, swipe to go sideways.
// Dodge comets, ride the rainbow ribbons over the gaps, and don't get left behind. Nothing here touches the database.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { loadMute, makeSound, muteKey } from "../play/sound";

const W = 360, H = 560, TILE = 40, SAFE_ROWS = 3, HEAD_PATH = "M130 450 C128 350 160 270 226 216 L300 216 C334 226 384 268 426 302 C448 322 446 350 424 360 C398 368 362 352 338 346 C326 384 306 416 296 450 Z";
type Item = { x0: number; w: number };
type Lane = { kind: "safe" | "comet" | "river"; dir: 1 | -1; speed: number; loop: number; items: Item[]; tufts: number[]; blocks: number[] };
const COLS = W / TILE;
const cellOf = (x: number) => Math.max(0, Math.min(COLS - 1, Math.floor(x / TILE)));
type Spark = { x: number; y: number; vx: number; vy: number; life: number; c: string; r: number };
const bestKey = "skyskip:best";
const loadBest = () => { try { return Number(localStorage.getItem(bestKey)) || 0; } catch { return 0; } };
// Gets harder (gently) up to row 80, then holds: faster comets, closer comets, narrower ribbons, more rivers, a quicker chaser.
const ramp = (row: number) => Math.min(row, 80) / 80;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function makeLane(i: number, prev: Lane[]): Lane {
  const r = ramp(i), dir = (Math.random() < 0.5 ? 1 : -1) as 1 | -1;
  const recent = prev.slice(-3);
  const rivers = recent.filter((l) => l.kind === "river").length;
  let kind: Lane["kind"] = "safe";
  if (i >= SAFE_ROWS && !(recent.length === 3 && recent.every((l) => l.kind !== "safe"))) {
    const x = Math.random(), pRiver = rivers >= 2 ? 0 : 0.12 + 0.1 * r;
    kind = x < pRiver ? "river" : x < pRiver + 0.45 ? "comet" : "safe";
  }
  const lane: Lane = { kind, dir, speed: 0, loop: 0, items: [], tufts: Array.from({ length: 3 }, () => Math.random() * W), blocks: [] };
  if (kind === "safe") {
    // crystals that block the way ahead. Never two blocked lanes in a row and never more than 5 of 9 cells, so there's always a way through.
    if (i >= SAFE_ROWS && prev[prev.length - 1]?.blocks.length === 0 && Math.random() < 0.55 + 0.2 * r) {
      const n = 3 + Math.floor(Math.random() * 3), cells = new Set<number>();
      while (cells.size < n) cells.add(Math.floor(Math.random() * COLS));
      lane.blocks = [...cells];
    }
    return lane;
  }
  const w = kind === "comet" ? 52 : 135 - 35 * r; // ribbons never get narrower than 100
  lane.speed = kind === "comet" ? (45 + 45 * r) * rnd(0.8, 1.2) : (30 + 25 * r) * rnd(0.8, 1.2);
  let x = 0;
  while (x < W + 140) { lane.items.push({ x0: x, w }); x += w + (kind === "comet" ? rnd(140 - 20 * r, 220 - 30 * r) : rnd(80, 115)); } // comets always leave a 120px+ hole
  lane.loop = x;
  return lane;
}
// where a comet's glowing head is: the front end of its box. Only the head can hurt you, never the tail.
const headX = (l: Lane, it: Item, x: number) => (l.dir > 0 ? x + it.w - 12 : x + 12);
const itemX = (l: Lane, it: Item, clock: number) => ((((it.x0 + l.dir * l.speed * clock) % l.loop) + l.loop) % l.loop) - 70;

export default function Skip() {
  const cv = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [phase, setPhase] = useState<"ready" | "play" | "over">("ready");
  const [why, setWhy] = useState("");
  const muted = useRef(false);
  const [mute, setMute] = useState(false);
  const act = useRef<(dx: number, dy: number) => void>(() => {});

  useEffect(() => {
    const c = cv.current!, g = c.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    muted.current = loadMute(); setMute(muted.current);
    const snd = makeSound(() => muted.current);
    const HEAD = new Path2D(HEAD_PATH);
    const stars = Array.from({ length: 30 }, (_, i) => ({ x: (i * 97) % W, y: (i * 53) % H, r: 1 + (i % 3) * 0.7, ph: i }));
    let lanes: Lane[] = [], row = 0, px = W / 2, hop = 1, cam = -SAFE_ROWS, maxRow = 0, clock = 0, started = false, state: "ready" | "play" | "over" = "ready";
    let sparks: Spark[] = [], shake = 0, last = 0, raf = 0, bestNow = loadBest(), facing = 1;
    setBest(bestNow);
    const laneAt = (i: number) => { while (lanes.length <= i) lanes.push(makeLane(lanes.length, lanes)); return lanes[i]; };
    const reset = () => { lanes = []; row = 0; px = W / 2; hop = 1; cam = -SAFE_ROWS; maxRow = 0; clock = 0; started = false; sparks = []; setScore(0); setFresh(false); setWhy(""); };
    const burst = (x: number, y: number, n: number, colours: string[], speed: number) => {
      if (calm) return;
      for (let k = 0; k < n; k++) { const a = Math.random() * 7, v = speed * (0.4 + Math.random()); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: 1, c: colours[k % colours.length], r: 2 + Math.random() * 3 }); }
    };
    const sy = (r: number) => H - (r - cam + 1) * TILE; // top edge of a row on screen
    const lose = (reason: string) => {
      if (state !== "play") return;
      state = "over"; setPhase("over"); setWhy(reason); haptic(3); snd.crash(); shake = calm ? 0 : 0.3;
      burst(px, sy(row) + TILE / 2, 14, ["#fff", "#ffd166", "#ff7eb6"], 160);
      if (maxRow > bestNow) {
        if (bestNow > 0) { setFresh(true); setTimeout(snd.best, 450); burst(W / 2, H / 2, 60, ["#ffd166", "#ff7eb6", "#fff", "#8ef0d4"], 260); }
        bestNow = maxRow; setBest(maxRow); try { localStorage.setItem(bestKey, String(maxRow)); } catch { /* private mode: skip */ }
      }
    };
    act.current = (dx, dy) => {
      snd.start(); snd.music(true, "dreamy"); // the first tap is what lets iOS play sound
      if (state === "over") { reset(); state = "ready"; setPhase("ready"); return; }
      if (state === "ready") { state = "play"; setPhase("play"); }
      if (hop < 1) return; // still mid-hop
      if (dy < 0 && row <= Math.floor(cam) + 1) return; // can't hop back off the bottom
      if (dx === 0 && dy === 0) return;
      const nx = Math.max(TILE / 2, Math.min(W - TILE / 2, px + dx * TILE)), nl = row + dy >= 0 ? laneAt(row + dy) : null;
      if (nl && nl.kind === "safe") { // safe lanes are a grid: snap to the tile, and crystals block it
        const cell = cellOf(nx);
        if (nl.blocks.includes(cell)) { burst(px + dx * TILE * 0.5, sy(row + dy) + TILE / 2, 4, ["#e7c6ff", "#fff"], 50); return; }
        px = cell * TILE + TILE / 2;
      } else px = nx;
      row += dy; hop = 0; started = true; if (dx) facing = dx; haptic(); snd.hop();
      if (row > maxRow) { maxRow = row; setScore(row); if (row % 10 === 0) snd.point(); burst(px, sy(row) + TILE, 3, ["#ffd166", "#fff"], 60); }
    };
    const sparkle = (x: number, y: number, r: number) => {
      g.beginPath(); g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r); g.fill();
    };
    const draw = (t: number) => {
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * shake * 20, (Math.random() - 0.5) * shake * 20);
      const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#efdde6"); sky.addColorStop(1, "#d9d3ea");
      g.fillStyle = sky; g.fillRect(-20, -20, W + 40, H + 40);
      for (let r = Math.floor(cam) - 1; r < cam + H / TILE + 2; r++) {
        if (r < 0) { g.fillStyle = "#cfc5e6"; g.fillRect(0, sy(r), W, TILE); continue; }
        const l = laneAt(r), y = sy(r);
        if (l.kind === "safe") {
          g.fillStyle = r % 2 ? "#d3e6dc" : "#d0e1e8"; g.fillRect(0, y, W, TILE);
          g.fillStyle = "rgba(255,255,255,.8)"; for (const tx of l.tufts) { g.beginPath(); g.arc(tx, y + TILE - 8, 7, 0, 7); g.arc(tx + 9, y + TILE - 6, 5, 0, 7); g.fill(); }
          l.blocks.forEach((cell, k) => { // a crystal sitting on the lane
            const cx = cell * TILE + TILE / 2, cy = y + TILE / 2, pal = [["#f3c6dc", "#e3a8c8"], ["#cfc3f3", "#b6a6e6"], ["#bfe3ee", "#9fd0e2"]][k % 3];
            g.fillStyle = "rgba(90,70,140,.18)"; g.beginPath(); g.ellipse(cx, cy + 15, 14, 4, 0, 0, 7); g.fill();
            g.fillStyle = pal[1]; g.beginPath(); g.moveTo(cx, cy - 17); g.lineTo(cx + 14, cy - 4); g.lineTo(cx + 8, cy + 14); g.lineTo(cx - 8, cy + 14); g.lineTo(cx - 14, cy - 4); g.closePath(); g.fill();
            g.fillStyle = pal[0]; g.beginPath(); g.moveTo(cx, cy - 17); g.lineTo(cx - 14, cy - 4); g.lineTo(cx - 8, cy + 14); g.lineTo(cx, cy + 4); g.closePath(); g.fill();
            g.fillStyle = "rgba(255,255,255,.8)"; g.beginPath(); g.moveTo(cx - 5, cy - 6); g.lineTo(cx - 1, cy - 11); g.lineTo(cx - 2, cy - 2); g.fill();
          });
        } else if (l.kind === "comet") {
          g.fillStyle = "#d4d2ec"; g.fillRect(0, y, W, TILE);
          g.fillStyle = "rgba(255,255,255,.75)"; for (let k = 0; k < W; k += 28) g.fillRect(k, y + TILE / 2 - 1, 14, 2);
          for (const it of l.items) {
            const x = itemX(l, it, clock); if (x < -100 || x > W + 50) continue;
            const hc = headX(l, it, x), tl = l.dir > 0 ? -100 : 100; // the tail trails behind the head and is only for show
            const tail = g.createLinearGradient(hc, 0, hc + tl, 0); tail.addColorStop(0, "rgba(226,140,170,.75)"); tail.addColorStop(1, "rgba(226,140,170,0)");
            g.fillStyle = tail; g.beginPath(); g.moveTo(hc, y + 9); g.lineTo(hc + tl, y + TILE / 2); g.lineTo(hc, y + TILE - 9); g.fill();
            g.fillStyle = "#e486a8"; g.beginPath(); g.arc(hc, y + TILE / 2, 12, 0, 7); g.fill();
            g.fillStyle = "#fff"; g.beginPath(); g.arc(hc, y + TILE / 2, 8, 0, 7); g.fill();
            g.fillStyle = "#ffd166"; sparkle(hc, y + TILE / 2, 7);
          }
        } else {
          const rg = g.createLinearGradient(0, y, 0, y + TILE); rg.addColorStop(0, "#8ccde0"); rg.addColorStop(1, "#74b8d4");
          g.fillStyle = rg; g.fillRect(0, y, W, TILE);
          g.fillStyle = "rgba(255,255,255,.8)"; g.fillRect(0, y, W, 3); g.fillRect(0, y + TILE - 3, W, 3); // foam along both banks
          const wv = (clock * 14 * l.dir) % 40;
          g.strokeStyle = "rgba(255,255,255,.65)"; g.lineWidth = 2.5;
          for (let k = -40; k < W + 40; k += 40) { g.beginPath(); g.moveTo(k + wv, y + 14); g.quadraticCurveTo(k + 10 + wv, y + 7, k + 20 + wv, y + 14); g.quadraticCurveTo(k + 30 + wv, y + 21, k + 40 + wv, y + 14); g.stroke(); }
          for (const it of l.items) {
            const x = itemX(l, it, clock); if (x < -150 || x > W + 20) continue;
            g.fillStyle = "rgba(10,60,120,.25)"; g.beginPath(); g.roundRect(x + 2, y + 9, it.w, TILE - 12, 8); g.fill();
            ["#f0aec3", "#f2c9a8", "#f1e0a6", "#b4dcbd", "#acd1ea", "#c9bcea"].forEach((col, k) => { g.fillStyle = col; g.beginPath(); g.roundRect(x, y + 5 + k * 5, it.w, 6, 3); g.fill(); });
            g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.beginPath(); g.roundRect(x, y + 5, it.w, 30, 8); g.stroke();
          }
        }
      }
      for (const s of stars) { g.fillStyle = ["#e8bfd0", "#efdfa8", "#cbbfe8", "#b3dccd"][s.ph % 4]; g.globalAlpha = calm ? 0.6 : 0.35 + 0.3 * Math.sin(t / 420 + s.ph); sparkle(s.x, s.y, s.r * 2.2); }
      g.globalAlpha = 1;
      // the unicorn hops: a little lift in the middle of each hop
      const lift = Math.sin(Math.min(hop, 1) * Math.PI) * 10;
      g.save(); g.translate(px, sy(row) + TILE / 2 - lift); g.scale(facing, 1);
      g.fillStyle = "rgba(60,40,120,.25)"; g.beginPath(); g.ellipse(0, lift + 12, 11, 4, 0, 0, 7); g.fill();
      g.scale(0.095, 0.095); g.translate(-290, -330);
      g.fillStyle = "#ffd166"; g.beginPath(); g.moveTo(214, 214); g.lineTo(322, 52); g.lineTo(308, 226); g.fill();
      g.fillStyle = "#ff7eb6"; g.beginPath(); g.moveTo(226, 218); g.bezierCurveTo(170, 250, 130, 320, 130, 450); g.lineTo(60, 450); g.bezierCurveTo(56, 330, 130, 250, 196, 206); g.fill();
      g.fillStyle = "#fff"; g.fill(HEAD); g.strokeStyle = "#8f78c4"; g.lineWidth = 16; g.lineJoin = "round"; g.stroke(HEAD); // outline so it stands out on pale lanes
      g.fillStyle = "#2b2140"; g.beginPath(); g.arc(340, 286, 16, 0, 7); g.fill();
      g.restore();
      for (const p of sparks) { g.globalAlpha = Math.max(0, p.life); g.fillStyle = p.c; sparkle(p.x, p.y, p.r * 1.6); }
      g.globalAlpha = 1; g.restore();
    };
    const tick = (t: number) => {
      const dt = Math.min((t - (last || t)) / 1000, 0.04); last = t;
      sparks = sparks.filter((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt * 1.1; return p.life > 0; });
      shake = Math.max(0, shake - dt);
      if (state === "play") {
        clock += dt; if (hop < 1) hop = Math.min(1, hop + dt / 0.12);
        const target = row - 4; if (cam < target) cam += (target - cam) * Math.min(1, dt * 5);
        if (started) cam += (0.22 + 0.12 * ramp(maxRow)) * dt; // the sky slowly scrolls, so you can't stand still
        const l = row >= 0 ? laneAt(row) : null;
        if (l && hop >= 1) {
          const cy = px;
          if (l.kind === "comet" && l.items.some((it) => Math.abs(cy - headX(l, it, itemX(l, it, clock))) < 17)) lose("Zap!");
          else if (l.kind === "river") {
            const on = l.items.find((it) => { const x = itemX(l, it, clock); return cy > x - 4 && cy < x + it.w + 4; });
            if (!on) lose("Splash!"); else { px += l.dir * l.speed * dt; if (px < 6 || px > W - 6) lose("Carried away!"); }
          }
        }
        if (row < cam - 0.2) lose("Left behind!");
      }
      draw(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => {
      const m: Record<string, [number, number]> = { ArrowUp: [0, 1], KeyW: [0, 1], Space: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
      const v = m[e.code]; if (v) { e.preventDefault(); act.current(v[0], v[1]); }
    };
    window.addEventListener("keydown", key);
    return () => { snd.close(); cancelAnimationFrame(raf); window.removeEventListener("keydown", key); };
  }, []);

  const down = useRef<{ x: number; y: number } | null>(null);
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-3 p-4">
      <div className="flex w-full items-center justify-between">
        <Link href="/" className="rounded-xl border px-3 py-2 text-sm">Back</Link>
        <h1 className="text-xl font-bold">Sky Skip</h1>
        <span className="flex min-w-[4.5rem] flex-col items-end text-sm text-subtle">
          Best {best}
          <button type="button" aria-pressed={mute} onClick={() => { const m = !mute; setMute(m); muted.current = m; try { localStorage.setItem(muteKey, m ? "1" : "0"); } catch { /* private mode: skip */ } }} className="underline">{mute ? "Sound off" : "Sound on"}</button>
        </span>
      </div>
      <div className="relative w-full select-none" style={{ aspectRatio: `${W} / ${H}`, touchAction: "none" }}>
        <canvas ref={cv} role="img" aria-label="Sky Skip game" className="size-full rounded-2xl"
          onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const d = down.current; down.current = null; if (!d) return;
            const dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) act.current(0, 1); // a tap goes forward
            else if (Math.abs(dx) > Math.abs(dy)) act.current(dx > 0 ? 1 : -1, 0);
            else act.current(0, dy < 0 ? 1 : -1);
          }} />
        <p className="pointer-events-none absolute left-0 right-0 top-4 text-center text-5xl font-bold text-[#3b2a7a] tabular-nums" aria-live="off">{score}</p>
        {phase !== "play" && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center text-[#3b2a7a]">
            <p className="text-2xl font-bold">{phase === "over" ? (fresh ? "New best!" : why) : "Tap to hop"}</p>
            <p className="text-sm">{phase === "over" ? `You reached ${score}. Tap to go again.` : "Tap to go forward, swipe to go sideways. Dodge comets and ride the rainbows."}</p>
          </div>
        )}
      </div>
      <p className="text-xs text-subtle">Arrow keys work too. Your best score stays on this phone. Sound won&apos;t play if your iPhone is on silent.</p>
    </main>
  );
}
