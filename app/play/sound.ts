// The games' sounds, all made on the spot with the Web Audio API (no audio files).
// iOS only allows sound after a tap, so nothing is created until start() is called from one.
// The iPhone silent switch also mutes web audio; that can't be changed from a web page.
export const muteKey = "hornhop:mute"; // one setting for every game
export const loadMute = () => { try { return localStorage.getItem(muteKey) === "1"; } catch { return false; } };

// Equal temperament: MIDI note 69 is A440, and every semitone is the twelfth root of two higher.
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// Sky Skip's tune: F - Dm - Bb - C, one bar (four seconds) each. Every pad, bass, arpeggio and melody note is a note of its chord.
export const PROGRESSION = [
  { name: "F", bass: 41, pad: [53, 57, 60], arp: [77, 81, 84, 89] },
  { name: "Dm", bass: 38, pad: [50, 53, 57], arp: [74, 77, 81, 86] },
  { name: "Bb", bass: 34, pad: [46, 50, 53], arp: [70, 74, 77, 82] },
  { name: "C", bass: 36, pad: [48, 52, 55], arp: [72, 76, 79, 84] },
];
export const MELODY = [[84, 81], [81, 77], [82, 77], [79, 76], [84, 89], [81, 86], [82, 86], [79, 84]]; // two notes a bar, eight bars
const ARP = [0, 1, 2, 3, 2, 1, 2, 1];
const SPARKLE = [84, 86, 88, 91, 93]; // C major pentatonic: any order sounds fine
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 783.99, 659.25, 587.33]; // Horn Hop's lively tune

export function makeSound(isMuted: () => boolean) {
  let ctx: AudioContext | null = null, out: GainNode | null = null, timer = 0, step = 0, next = 0, pings = 0;
  // everything goes through a gentle low-pass (rounds off harshness), a little reverb and a compressor (no clipping)
  const build = (c: AudioContext) => {
    const comp = c.createDynamicsCompressor(), master = c.createGain(), lp = c.createBiquadFilter(), verb = c.createConvolver(), wet = c.createGain();
    master.gain.value = 0.6; lp.type = "lowpass"; lp.frequency.value = 5200; wet.gain.value = 0.4;
    const len = Math.floor(c.sampleRate * 2.4), ir = c.createBuffer(2, len, c.sampleRate); // reverb = noise that fades out
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    verb.buffer = ir;
    out = c.createGain(); out.connect(lp); lp.connect(master); lp.connect(verb); verb.connect(wet); wet.connect(master); master.connect(comp); comp.connect(c.destination);
  };
  const tone = (f: number, at: number, len: number, type: OscillatorType, vol: number, slideTo?: number, attack = 0.01) => {
    if (!ctx || !out) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g); g.connect(out); o.start(at); o.stop(at + len + 0.05);
  };
  const now = () => ctx!.currentTime;
  // a music-box / celesta note: a sine plus soft whole-number harmonics that die away faster than the fundamental
  const bell = (midi: number, at: number, len: number, vol: number) => {
    const f = hz(midi);
    tone(f, at, len, "sine", vol, undefined, 0.004); tone(f * 2, at, len * 0.5, "sine", vol * 0.3, undefined, 0.004); tone(f * 4, at, len * 0.18, "sine", vol * 0.1, undefined, 0.004);
  };
  const dreamy = (n: number, at: number) => {
    const bar = Math.floor(n / 8), k = n % 8, c = PROGRESSION[bar % 4];
    if (k === 0) {
      c.pad.forEach((m) => tone(hz(m), at, 4.6, "sine", 0.02, undefined, 1.3)); // soft pad: the chord's own notes, slow fade in and out
      tone(hz(c.bass), at, 4.2, "sine", 0.04, undefined, 0.6);
    }
    bell(c.arp[ARP[k]], at, 1.8, 0.028); // music-box arpeggio
    if (k === 0 || k === 4) bell(MELODY[bar % 8][k / 4], at, 2.4, 0.05); // the tune on top
    if (k % 2 && Math.random() < 0.2) bell(c.arp[Math.floor(Math.random() * 3)] + 12, at + 0.1, 1.4, 0.012); // a little twinkle
  };
  const play = (fn: () => void) => { if (ctx && !isMuted()) fn(); };
  return {
    // call from a tap: creates the audio context the first time, wakes it up after that
    start() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          ctx = new AC(); build(ctx);
        }
        if (ctx.state === "suspended") void ctx.resume();
      } catch { ctx = null; /* no Web Audio here: stay silent */ }
    },
    hop: () => play(() => tone(520, now(), 0.12, "sine", 0.14, 880)),
    // a soft airy sparkle that climbs a pentatonic scale as you keep scoring
    point: () => play(() => { const t = now(), m = SPARKLE[pings++ % SPARKLE.length]; bell(m, t, 1.1, 0.05); bell(m + 12, t + 0.1, 0.8, 0.022); }),
    crash: () => play(() => { const t = now(); tone(200, t, 0.4, "sine", 0.2, 60); tone(100, t, 0.4, "triangle", 0.1, 45); }),
    best: () => play(() => { const t = now(); [72, 76, 79, 84].forEach((m, i) => bell(m, t + i * 0.12, 1.6, 0.06)); }),
    // looping music, scheduled a little ahead so it never stutters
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
    close() { clearInterval(timer); void ctx?.close(); ctx = null; out = null; },
  };
}
