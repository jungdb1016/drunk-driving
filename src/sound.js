// ─────────────────────────────────────────────
// 효과음 (필요한 순간에만 짧게 — 계속 깔리는 소리 없음)
// 브레이크 끼익 · 앞유리 깨짐 · 위험 경고음 · 연석 덜컥
// 파일 없이 브라우저에서 직접 만들어 재생하고 바로 끝남
// ─────────────────────────────────────────────
export class Sfx {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.6;
    this.out.connect(this.ctx.destination);
    this.muted = false;
    this.lastBrake = -10;
  }
  resume() { if (this.ctx.state === 'suspended') this.ctx.resume(); }
  setMuted(m) { this.muted = m; this.out.gain.value = m ? 0 : 0.6; }
  get now() { return this.ctx.currentTime + 0.05; } // 살짝 앞날로 예약해야 소리가 씹히지 않음

  env(node, t0, a, peak, d) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    node.connect(g); g.connect(this.out);
    return g;
  }
  noise(len) {
    const ctx = this.ctx, buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = buf;
    return s;
  }

  // 브레이크 "끼익": 빠를수록 길게 (0.35~0.9초)
  brake(speed) {
    if (this.muted || this.now - this.lastBrake < 0.5) return;
    this.lastBrake = this.now;
    const ctx = this.ctx, t = this.now, len = Math.min(1.1, 0.5 + speed * 0.06);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(2900, t); o.frequency.linearRampToValueAtTime(2450, t + len);
    const vib = ctx.createOscillator(); vib.frequency.value = 28;
    const va = ctx.createGain(); va.gain.value = 70; vib.connect(va); va.connect(o.frequency);
    const g = this.env(o, t, 0.015, 0.34, len);
    const n = this.noise(len + 0.05);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 10;
    n.connect(bp); this.env(bp, t, 0.015, 0.16, len);
    // 타이어 마찰 저음 층(묵직하게)
    const n2 = this.noise(len + 0.05);
    const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 900; bp2.Q.value = 2;
    n2.connect(bp2); this.env(bp2, t, 0.01, 0.12, len * 0.8); n2.start(t); n2.stop(t + len + 0.1);
    o.start(t); vib.start(t); n.start(t);
    o.stop(t + len + 0.1); vib.stop(t + len + 0.1); n.stop(t + len + 0.1);
  }

  // 충돌: 쿵 + 앞유리 깨지는 소리(짧고 높은 파편음 여러 개)
  crash() {
    if (this.muted) return;
    const ctx = this.ctx, t = this.now;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    this.env(o, t, 0.005, 0.7, 0.35); o.start(t); o.stop(t + 0.4);
    const n = this.noise(0.25);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
    n.connect(lp); this.env(lp, t, 0.003, 0.35, 0.2); n.start(t);
    // 유리: 금 가는 "쩍" + 잘게 부서지는 파편
    const c = this.noise(0.08);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    c.connect(hp); this.env(hp, t + 0.02, 0.002, 0.45, 0.07); c.start(t + 0.02);
    for (let i = 0; i < 9; i++) {
      const ti = t + 0.06 + Math.random() * 0.45;
      const s = ctx.createOscillator(); s.type = 'sine';
      s.frequency.value = 3000 + Math.random() * 4500;
      this.env(s, ti, 0.001, 0.05 + Math.random() * 0.05, 0.05 + Math.random() * 0.12);
      s.start(ti); s.stop(ti + 0.25);
    }
  }

  // 위험 경고음: 삐삐 (가까우면 세 번)
  warn(urgent) {
    if (this.muted) return;
    const ctx = this.ctx, t = this.now, n = urgent ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 1150;
      const ti = t + i * 0.16;
      this.env(o, ti, 0.008, 0.18, 0.09); o.start(ti); o.stop(ti + 0.13);
    }
  }
  // 안내음: 띵 (곧 신호등 등)
  chime() {
    if (this.muted) return;
    const ctx = this.ctx, t = this.now;
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      this.env(o, t + i * 0.12, 0.01, 0.1, 0.35); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.5);
    });
  }
  // 연석 덜컥
  bump() {
    if (this.muted) return;
    const ctx = this.ctx, t = this.now;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    this.env(o, t, 0.005, 0.4, 0.18); o.start(t); o.stop(t + 0.25);
  }
}
