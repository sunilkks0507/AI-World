/** Quiet street sounds made in code: birds and soft chords when hope is high, a low hum and sirens when it isn't. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private hum!: GainNode;
  private next = 0;
  on = false;

  toggle(): boolean {
    this.on = !this.on;
    if (this.on && !this.ctx) this.start();
    if (this.ctx) {
      void this.ctx.resume();
      this.master.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx.currentTime, 0.2);
    }
    return this.on;
  }

  private start() {
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.master);
    for (const f of [55, 55.7, 82]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(this.hum);
      o.start();
    }
  }

  private note(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + length * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + length + 0.05);
  }

  update(hope: number, safety: number) {
    if (!this.on || !this.ctx || document.hidden) return;
    const now = this.ctx.currentTime;
    this.hum.gain.setTargetAtTime(0.02 + (1 - hope) * 0.1, now, 0.8);
    if (now < this.next) return;
    this.next = now + 1.2 + Math.random() * 3;
    if (Math.random() < hope) {
      const f = 2200 + Math.random() * 1400;
      for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) this.note('sine', f, f * (1.1 + Math.random() * 0.3), 0.09, 0.05, k * 0.14);
      if (hope > 0.6 && Math.random() < 0.4) for (const n of [262, 330, 392]) this.note('triangle', n, n, 2.4, 0.035);
    } else if (safety < 38 && Math.random() < 0.5) {
      for (let k = 0; k < 4; k++) this.note('sine', k % 2 ? 640 : 480, k % 2 ? 480 : 640, 0.7, 0.03, k * 0.7);
    }
  }
}
