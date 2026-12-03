// Horn Hop's sounds, all made on the spot with the Web Audio API (no audio files).
// iOS only allows sound after a tap, so nothing is created until start() is called from one.
// The iPhone silent switch also mutes web audio; that can't be changed from a web page.
export const muteKey = "hornhop:mute"; // one setting for every game
export const loadMute = () => { try { return localStorage.getItem(muteKey) === "1"; } catch { return false; } };
type Ctx = AudioContext;
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 783.99, 659.25, 587.33]; // C pentatonic, rises and falls

export function makeSound(isMuted: () => boolean) {
  let ctx: Ctx | null = null, master: GainNode | null = null, timer = 0, step = 0, next = 0;
  const tone = (f: number, at: number, len: number, type: OscillatorType, vol: number, slideTo?: number, attack = 0.01) => {
    if (!ctx || !master) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g); g.connect(master); o.start(at); o.stop(at + len + 0.02);
  };
  const now = () => ctx!.currentTime;
  const bell = (f: number, at: number, len: number, vol: number) => { tone(f, at, len, "sine", vol); tone(f * 2.76, at, len * 0.35, "sine", vol * 0.22); }; // a music-box ping
  // slow, dreamy: F - Dm - Bb - C, four seconds each, with a soft pad, a music-box arpeggio and the odd high twinkle
  const CHORDS = [[174.6, 220, 261.6, 329.6], [146.8, 174.6, 220, 261.6], [116.5, 174.6, 220, 293.7], [130.8, 196, 293.7, 329.6]];
  const ARP = [0, 1, 2, 3, 2, 1, 2, 3];
  const dreamy = (n: number, at: number) => {
    const c = CHORDS[Math.floor(n / 8) % 4], k = n % 8;
    if (k === 0) c.slice(0, 3).forEach((f, i) => { tone(f, at, 4.4, "sine", 0.028, undefined, 1.2); tone(f * 1.004, at, 4.4, "triangle", 0.012, undefined, 1.2 + i * 0.1); });
    bell(c[ARP[k]] * 2, at, 1.4, 0.05);
    if (k === 0 || k === 5) bell(c[3] * 4, at + 0.25, 1.6, 0.025); // melody on top
    if (Math.random() < 0.22) bell(c[Math.floor(Math.random() * 4)] * 4, at + 0.12, 1.2, 0.015); // twinkle
  };
  const play = (fn: () => void) => { if (ctx && !isMuted()) fn(); };
  return {
    // call from a tap: creates the audio context the first time, wakes it up after that
    start() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
        }
        if (ctx.state === "suspended") void ctx.resume();
      } catch { ctx = null; /* no Web Audio here: stay silent */ }
    },
    hop: () => play(() => tone(520, now(), 0.12, "sine", 0.18, 900)),
    point: () => play(() => { const t = now(); tone(880, t, 0.1, "triangle", 0.2); tone(1318, t + 0.08, 0.16, "triangle", 0.2); }),
    crash: () => play(() => { const t = now(); tone(220, t, 0.35, "sawtooth", 0.2, 60); tone(110, t, 0.35, "square", 0.12, 40); }),
    best: () => play(() => { const t = now(); [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.1, 0.25, "triangle", 0.22)); }),
    // soft looping tune: schedules a little ahead so it never stutters
    music(on: boolean, mood: "bright" | "dreamy" = "bright") {
      clearInterval(timer); timer = 0;
      if (!on || !ctx) return;
      next = now() + 0.05; step = 0;
      timer = window.setInterval(() => {
        if (!ctx) return;
        while (next < now() + 0.4) {
          if (!isMuted()) {
            if (mood === "dreamy") dreamy(step, next);
            else { tone(NOTES[step % NOTES.length], next, 0.38, "sine", 0.05); if (step % 4 === 0) tone(NOTES[step % NOTES.length] / 4, next, 0.7, "triangle", 0.06); }
          }
          step++; next += mood === "dreamy" ? 0.5 : 0.32;
        }
      }, 120);
    },
    close() { clearInterval(timer); void ctx?.close(); ctx = null; },
  };
}
