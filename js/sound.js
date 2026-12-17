// ─────────────────────────────────────────────
// 소리 (파일 없이 브라우저에서 직접 합성)
// 엔진 "우웅" · 브레이크 "끼익" · 먹자골목 웅성거림 · 충돌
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

    // 엔진: 톱니파 + 한 옥타브 아래 사각파 → 저역 통과
    this.eng1 = ctx.createOscillator(); this.eng1.type = 'triangle';
    this.eng2 = ctx.createOscillator(); this.eng2.type = 'sine';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 300; this.engFilter.Q.value = 0.7;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const sub = ctx.createGain(); sub.gain.value = 0.4;
    this.eng1.connect(this.engFilter); this.eng2.connect(sub); sub.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.muffle);
    this.eng1.start(); this.eng2.start();

    // 브레이크 끼익: 좁은 대역 잡음 + 떨리는 높은 음
    const bn = this.loopNoise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3100; bp.Q.value = 12;
    this.squealTone = ctx.createOscillator(); this.squealTone.type = 'triangle'; this.squealTone.frequency.value = 2650;
    const vib = ctx.createOscillator(); vib.frequency.value = 23;
    const vibAmt = ctx.createGain(); vibAmt.gain.value = 90;
    vib.connect(vibAmt); vibAmt.connect(this.squealTone.frequency);
    const toneGain = ctx.createGain(); toneGain.gain.value = 0.35;
    this.brakeGain = ctx.createGain(); this.brakeGain.gain.value = 0;
    bn.connect(bp); bp.connect(this.brakeGain);
    this.squealTone.connect(toneGain); toneGain.connect(this.brakeGain);
    this.brakeGain.connect(this.muffle);
    this.squealTone.start(); vib.start();

    // 웅성거림: 목소리 대역의 잡음 여러 갈래를 말하는 리듬(3~6Hz)으로 들썩이게
    this.crowdGain = ctx.createGain(); this.crowdGain.gain.value = 0;
    const crowdLP = ctx.createBiquadFilter(); crowdLP.type = 'lowpass'; crowdLP.frequency.value = 3200;
    crowdLP.connect(this.crowdGain); this.crowdGain.connect(this.muffle);
    for (let i = 0; i < 9; i++) {
      const src = this.loopNoise(Math.random() * 2);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.value = 600 + Math.random() * 1400; f.Q.value = 6 + Math.random() * 5;
      const syll = ctx.createGain(); syll.gain.value = 0.45;                 // 음절 리듬
      const phrase = ctx.createGain(); phrase.gain.value = 0.5;             // 말 덩어리(쉬었다 말했다)
      const l1 = ctx.createOscillator(); l1.frequency.value = 3 + Math.random() * 3.5;
      const a1 = ctx.createGain(); a1.gain.value = 0.55;
      const l2 = ctx.createOscillator(); l2.frequency.value = 0.15 + Math.random() * 0.35;
      const a2 = ctx.createGain(); a2.gain.value = 0.5;
      l1.connect(a1); a1.connect(syll.gain); l2.connect(a2); a2.connect(phrase.gain);
      src.connect(f); f.connect(syll); syll.connect(phrase); phrase.connect(crowdLP);
      l1.start(ctx.currentTime + Math.random()); l2.start(ctx.currentTime + Math.random() * 3);
    }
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
    const t = this.ctx.currentTime, k = 0.12;
    // 엔진: 평소엔 아주 작게, 가속할 때만 "우웅"
    const rev = accel ? 1 : 0;
    const base = 40 + speed * 4 + rev * 25;
    this.eng1.frequency.setTargetAtTime(base, t, k);
    this.eng2.frequency.setTargetAtTime(base / 2, t, k);
    this.engFilter.frequency.setTargetAtTime(220 + speed * 18 + rev * 380, t, k);
    this.engGain.gain.setTargetAtTime(0.012 + speed * 0.0008 + rev * 0.05, t, 0.18);
    // 브레이크
    const squeal = squealing ? Math.min(1, 0.4 + speed / 10) : 0;
    this.brakeGain.gain.setTargetAtTime(squeal * 0.08, t, squeal ? 0.03 : 0.12);
    // 웅성거림: 골목에선 들리고 큰길에선 거의 안 들림
    this.crowdGain.gain.setTargetAtTime(0.01 + crowd * 0.16, t, 0.6);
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
