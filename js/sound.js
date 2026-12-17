// ─────────────────────────────────────────────
// 소리 (파일 없이 브라우저에서 직접 합성)
// 브레이크 "끼익" · 충돌 (배경음·엔진음 없음)
// 취할수록 소리 전체가 먹먹해지고, 눈이 감기면 멀어짐
// ─────────────────────────────────────────────
export class Sound {
  constructor() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    // 마스터: 먹먹함(저역 통과) → 전체 볼륨 → 스피커
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 16000;
    this.muffle.connect(this.master); this.master.connect(ctx.destination);
    this.noise = makeNoise(ctx, 2);

    // 브레이크 끼익: 좁은 대역 잡음 + 떨리는 높은 음
    const bn = this.loopNoise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3100; bp.Q.value = 12;
    this.squealTone = ctx.createOscillator(); this.squealTone.type = 'triangle'; this.squealTone.frequency.value = 2650;
    const vib = ctx.createOscillator(); vib.frequency.value = 23;
    const vibAmt = ctx.createGain(); vibAmt.gain.value = 90;
    vib.connect(vibAmt); vibAmt.connect(this.squealTone.frequency);
    const toneGain = ctx.createGain(); toneGain.gain.value = 0.5;
    this.brakeGain = ctx.createGain(); this.brakeGain.gain.value = 0;
    const nGain = ctx.createGain(); nGain.gain.value = 0.25;
    bn.connect(bp); bp.connect(nGain); nGain.connect(this.brakeGain);
    this.squealTone.connect(toneGain); toneGain.connect(this.brakeGain);
    this.brakeGain.connect(this.muffle);
    this.squealTone.start(); vib.start();

    this.squealT = 0;
    this.prevBrake = 0;
  }

  loopNoise(offset = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true; s.start(this.ctx.currentTime, offset);
    return s;
  }

  resume() { if (this.ctx.state === 'suspended') this.ctx.resume(); }
  on(vol = 0.55) { this.master.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.2); }
  off() { this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4); }

  // 매 프레임: speed(m/s), accel(가속 중), brake(0~1), crowd(0~1), muffle(0~1 먹먹함), eyes(0~1 감김), dt
  update({ speed, accel, brake, crowd, muffle, eyes, dt }) {
    // 브레이크 끼익 시작은 매 프레임 확인 (짧은 소리라 놓치지 않게)
    if (brake > 0.2 && this.prevBrake <= 0.2 && speed > 2.5) this.squealT = 0.35;
    this.prevBrake = brake;
    this.squealT = Math.max(0, this.squealT - dt);
    this.acc = (this.acc || 0) + dt;
    const squealing = (brake > 0.2 && speed > 1.5) || this.squealT > 0;
    if (this.acc < 0.1 && squealing === this.wasSqueal) return; // 나머지는 0.1초마다만 갱신 (가볍게)
    this.acc = 0; this.wasSqueal = squealing;
    const t = this.ctx.currentTime;
    // 브레이크
    const squeal = squealing ? Math.min(1, 0.4 + speed / 10) : 0;
    this.brakeGain.gain.setTargetAtTime(squeal * 0.1, t, squeal ? 0.03 : 0.12);
    // 먹먹함
    const m = Math.max(muffle, eyes * 0.9);
    this.muffle.frequency.setTargetAtTime(16000 * Math.pow(1 - m, 2.6) + 450, t, 0.15);
  }

  burst(len, vol, freq, type = 'lowpass') {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.muffle); src.start();
  }
  thump(vol = 0.9) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, ctx.currentTime); o.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.3);
    g.gain.setValueAtTime(vol, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    o.connect(g); g.connect(this.muffle); o.start(); o.stop(ctx.currentTime + 0.45);
  }
  crash() { this.thump(1); this.burst(0.7, 0.8, 900); this.burst(0.5, 0.35, 3500, 'highpass'); } // 쿵 + 쾅 + 유리 금
  bump() { this.thump(0.5); this.burst(0.25, 0.3, 300); }
}

function makeNoise(ctx, sec) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 2.5; } // 약간 낮은 쪽이 강한 잡음
  return buf;
}
