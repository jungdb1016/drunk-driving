// ─────────────────────────────────────────────
// 단계(혈중알코올농도)별 설정과 문구
// ※ 효과 수치는 체감 연출용이며 의학적 재현값이 아닙니다.
// ※ 잔 수: 위드마크 공식 추정. 체중 70kg 남성(r=0.7), 소주 1잔 50ml(16%),
//   맥주 1잔 500ml(4.5%), 짧은 시간에 마셨을 때 기준. 개인차가 큽니다.
// ─────────────────────────────────────────────
// fx 항목: brake = 브레이크 감속력(m/s²), trail = 잔상(0~1), reverse = 핸들 반대, pedalSwap = 브레이크가 액셀로
export const STAGES = [
  {
    id: 'sober',
    bac: '0.00%',
    label: '맨정신',
    drink: '술 안 마심',
    feel: '먼저 맨정신으로 같은 길을 달려 보세요',
    glass: '',
    law: '술을 마시지 않은 상태',
    fx: { blur: 0, double: 0, doubleOpacity: 0, sway: 0, delay: 0, vignette: 0.05, blinkEvery: 0, blinkLen: 0, drift: 0, glare: 1, dim: 0, spin: 0, brake: 60, trail: 0, distort: 0, chroma: 0, warp: 0, prism: 0 },
  },
  {
    id: 'stop',
    bac: '0.03%',
    label: '면허정지',
    drink: '소주 한두 잔', equiv: '맥주 500cc 1잔 · 와인 1잔',
    feel: '판단이 느려지고, 움직이는 것을 놓치기 시작해요',
    glass: '소주 한두 잔(맥주 500㎖ 1잔) 정도',
    law: '0.03% 이상 0.08% 미만 · 면허정지, 1년 이하 징역 또는 500만 원 이하 벌금',
    fx: { blur: 0.5, double: 5, doubleOpacity: 0.3, sway: 0.6, delay: 90, vignette: 0.2, blinkEvery: 0, blinkLen: 0, drift: 0.1, glare: 1.7, dim: 0.05, spin: 1.0, brake: 10, trail: 0, distort: 0.12, chroma: 0.004, warp: 0.4, prism: 0.012 },
  },
  {
    id: 'revoke',
    bac: '0.08%',
    label: '면허취소',
    drink: '소주 한 병', equiv: '맥주 500cc 2잔 · 와인 2~3잔',
    feel: '눈이 껌뻑 감기고, 브레이크가 늦게 들고, 사람들이 잔상으로 남아요',
    glass: '소주 한 병(맥주 500㎖ 2~3잔) 정도',
    law: '0.08% 이상 0.2% 미만 · 면허취소, 1~2년 징역 또는 500만~1,000만 원 벌금',
    fx: { blur: 1.4, double: 18, doubleOpacity: 0.5, sway: 1.8, delay: 220, vignette: 0.45, blinkEvery: 4.5, blinkLen: 1.8, drift: 0.32, glare: 3.3, dim: 0.14, spin: 5, brake: 4.5, trail: 0.86, pedalOnce: true, distort: 0.28, chroma: 0.011, warp: 1.1, prism: 0.035 },
  },
  {
    id: 'drunk',
    bac: '0.20%',
    label: '만취',
    drink: '소주 두 병', equiv: '맥주 500cc 5~6잔 · 와인 1병',
    feel: '핸들이 가끔 거꾸로, 브레이크가 가끔 액셀로. 몸이 말을 듣지 않아요',
    glass: '소주 두 병 이상(맥주 500㎖ 5~6잔) 정도',
    law: '0.2% 이상 · 면허취소, 2~5년 징역 또는 1,000만~2,000만 원 벌금',
    fx: { blur: 1.8, double: 26, doubleOpacity: 0.55, sway: 2.4, delay: 300, vignette: 0.55, blinkEvery: 4, blinkLen: 2.0, drift: 0.4, glare: 3.7, dim: 0.18, spin: 7, brake: 4, trail: 0.9, reverse: true, pedalSwap: true, distort: 0.4, chroma: 0.017, warp: 1.7, prism: 0.055 },
  },
];

export const GLASS_NOTE = '잔 수는 위드마크 공식으로 추정한 값입니다(소주 1잔 50㎖·16%, 한 병 360㎖). 체중 70kg 성인 남성이 짧은 시간에 마셨을 때 소주 한 병이면 약 0.08%, 두 병이면 약 0.2%에 이릅니다. 체중이 가볍거나 여성이라면 더 적게 마셔도 같은 수치가 나오며, 체중 55kg 여성은 소주 한두 잔으로 0.03%를 넘을 수 있습니다.';

// ─────────────────────────────────────────────
// 코스: 큰길 → 우회전 → 먹자골목(사람 많음, 30km/h) → 좌회전 → 큰길(신호등)
// s = 출발점부터 거리(m), lane = 도로 중심 기준 가로 위치(+ = 오른쪽)
// ─────────────────────────────────────────────
const R = 16;
export const SEGMENTS = [
  { name: 'main',  type: 'straight', len: 150, half: 3.5, walk: 3.5 },
  { name: 'turnR', type: 'arc', len: R * Math.PI / 2, dir: 1, R },
  { name: 'alley', type: 'straight', len: 54, half: 3.0, walk: 2.6 },
  { name: 'turnL', type: 'arc', len: R * Math.PI / 2, dir: -1, R },
  { name: 'main2', type: 'straight', len: 160, half: 3.5, walk: 3.5 },
];
let acc = 0;
SEGMENTS.forEach((g) => { g.s0 = acc; acc += g.len; g.s1 = acc; });
export const SEG = Object.fromEntries(SEGMENTS.map((g) => [g.name, g]));

export const COURSE_LENGTH = Math.round(SEG.main2.s0 + 120);              // ≈ 400m
const C = SEG.main2.s0;                                                    // 두 번째 큰길 시작
export const SIGNAL = { stop: C + 32, cross: [C + 34, C + 38], head: C + 40, yellowAt: 46, yellowLen: 1.6, redLen: 4 };
const B = SEG.alley.s0;                                                    // 먹자골목 시작
export const HAZARDS = [
  { type: 'taxi',     s: 52,     lane: 2.7,  w: 1.8, len: 4.5, name: '비상등 켠 정차 택시', react: true },
  { type: 'moto',     s: 90,     lane: 6.5,  w: 0.8, len: 1.9, name: '골목에서 나온 배달 오토바이', short: '오토바이', moveTo: -2.5, trigger: 26, speed: 3.6, react: true },
  { type: 'moto',     s: 134,    lane: -6.5, w: 0.7, len: 1.4, name: '골목에서 튀어나온 전동킥보드', short: '전동킥보드', kick: true, moveTo: 4.5, trigger: 22, speed: 4.2, react: true },
  { type: 'oncoming', s: B + 12, lane: -1.5, w: 1.8, len: 4.3, name: '마주 오는 차량', speed: 5, trigger: 60 },
  { type: 'drunkped', s: B + 30, lane: 3.6,  w: 0.6, len: 0.6, name: '차도로 나온 취객', moveTo: -4.4, trigger: 15, speed: 1.9, react: true },
  { type: 'crosser',  s: SIGNAL.cross[0] + 2, lane: 4.3, w: 0.6, len: 0.6, name: '횡단보도 보행자', moveTo: -5.5, speed: 2.6, wait: 0 },
  { type: 'crosser',  s: SIGNAL.cross[0] + 1, lane: 5.0, w: 0.6, len: 0.6, name: '횡단보도 보행자', moveTo: -5.5, speed: 2.5, wait: 0.3 },
  { type: 'crosser',  s: SIGNAL.cross[0] + 3, lane: 5.6, w: 0.6, len: 0.6, name: '횡단보도 보행자', moveTo: -5.5, speed: 2.8, wait: 0.6 },
  { type: 'double',   s: C + 64, lane: 2.6,  w: 1.9, len: 4.5, name: '불 꺼진 이중주차 차량', react: true },
  { type: 'oncoming', s: C + 72, lane: -1.7, w: 1.9, len: 4.3, name: '마주 오는 차량', speed: 9, trigger: 120 },
  { type: 'moto',     s: C + 98, lane: 6.5, w: 0.8, len: 1.9, name: '골목에서 나온 배달 오토바이', short: '오토바이', moveTo: -2.5, trigger: 24, speed: 3.8, react: true },
];
// 골목 틈 [s0, s1, side]
export const ALLEYS = [[84, 96, 1], [128, 140, -1], [B + 40, B + 46, -1], [C + 52, C + 58, 1], [C + 92, C + 104, 1]];

export const ROAD = { speed: 11.1, slow: 6.9 }; // 큰길 40km/h, 먹자골목·회전 25km/h

// 구간별 목표 속도 (회전·먹자골목에선 자동으로 감속)
export function targetSpeed(s) {
  const a = SEG.turnR.s0, b = SEG.main2.s0;
  if (s < a - 14) return ROAD.speed;
  if (s < a - 2) return ROAD.speed + (ROAD.slow - ROAD.speed) * (s - (a - 14)) / 12;
  if (s < b) return ROAD.slow;
  if (s < b + 12) return ROAD.slow + (ROAD.speed - ROAD.slow) * (s - b) / 12;
  return ROAD.speed;
}

// ── 경로 테이블 (0.2m 간격) ───────────────────
// 방향 θ: 0 = 화면 안쪽(-z), +는 오른쪽으로 회전
const STEP = 0.2, MIN_S = -80, MAX_S = acc + 80;
const N = Math.ceil((MAX_S - MIN_S) / STEP) + 1;
const TX = new Float32Array(N), TZ = new Float32Array(N), TH = new Float32Array(N), TK = new Float32Array(N);
const THALF = new Float32Array(N), TWALK = new Float32Array(N);
(() => {
  let x = 0, z = -MIN_S, th = 0; // s=MIN_S 지점은 z=+80
  for (let i = 0; i < N; i++) {
    const s = MIN_S + i * STEP;
    const g = segAt(s);
    const k = g.type === 'arc' ? g.dir / g.R : 0;
    TX[i] = x; TZ[i] = z; TH[i] = th; TK[i] = k;
    const [h, w] = widthAt(s);
    THALF[i] = h; TWALK[i] = w;
    // 다음 칸으로 적분
    const thm = th + k * STEP / 2;
    x += Math.sin(thm) * STEP; z -= Math.cos(thm) * STEP;
    th += k * STEP;
  }
})();
function segAt(s) {
  for (const g of SEGMENTS) if (s < g.s1) return g;
  return SEGMENTS[SEGMENTS.length - 1];
}
function widthAt(s) {
  // 회전 구간은 앞뒤 직선의 폭을 섞음
  const i = SEGMENTS.indexOf(segAt(s));
  const g = SEGMENTS[i];
  if (g.type !== 'arc') return [g.half, g.walk];
  const a = SEGMENTS[i - 1], b = SEGMENTS[i + 1];
  const t = Math.min(1, Math.max(0, (s - g.s0) / g.len));
  return [a.half + (b.half - a.half) * t, a.walk + (b.walk - a.walk) * t];
}
function idx(s) {
  const f = (Math.min(MAX_S, Math.max(MIN_S, s)) - MIN_S) / STEP;
  const i = Math.min(N - 2, Math.floor(f));
  return [i, f - i];
}
const lerp = (A, i, f) => A[i] + (A[i + 1] - A[i]) * f;
export function frame(s) {
  const [i, f] = idx(s);
  const th = lerp(TH, i, f);
  return { x: lerp(TX, i, f), z: lerp(TZ, i, f), th, k: TK[i], half: lerp(THALF, i, f), walk: lerp(TWALK, i, f) };
}
// 도로 좌표 → 월드 좌표
export function toWorld(s, lane) {
  const F = frame(s);
  return { x: F.x + Math.cos(F.th) * lane, z: F.z + Math.sin(F.th) * lane, th: F.th, F };
}
// 직선 구간을 끝 너머로 곧게 연장한 좌표 (T자 교차로 벽 배치용)
export function straightExt(seg, s, lane) {
  const F = frame(seg.s0);
  const d = s - seg.s0;
  const tx = Math.sin(F.th), tz = -Math.cos(F.th), rx = Math.cos(F.th), rz = Math.sin(F.th);
  return { x: F.x + tx * d + rx * lane, z: F.z + tz * d + rz * lane, th: F.th };
}

// 운전 중 혼잣말: 단계별로 정해진 지점에서 한 번씩
// start = 출발 직후, alley = 먹자골목 들어설 때, after = 신호등 지난 뒤, end = 도착 직전
// hit = 처음 부딪혔을 때, phew = 위험을 무사히 넘겼을 때(첫 번째만)
export const MONO = {
  sober:  { start: '오늘은 한 잔도 안 마셨으니까, 조심히 가자', alley: '골목에 사람이 많네… 천천히 가야겠다', after: '신호 잘 보고… 좋아', end: '다 왔다. 맨정신이라 다행이다', hit: '깜짝이야! 맨정신인데도 이렇게 위험하다니', phew: '휴, 하마터면 큰일 날 뻔했다' },
  stop:   { start: '딱 한두 잔인데 뭐… 괜찮겠지', alley: '얼굴이 좀 달아오르네', after: '방금… 브레이크 좀 늦게 밟았나?', end: '별일 없었으니까 괜찮은 거지?', hit: '어? 분명 봤는데… 왜 늦었지?', phew: '휴… 조금만 늦었으면 큰일 날 뻔' },
  revoke: { start: '아 너무 많이 마셨나… 지금이라도 대리를 부를까', alley: '간판 불빛이 왜 이렇게 번지지', after: '신호가… 빨간불이었나?', end: '거의 다 왔어, 조금만 더', hit: '방금 뭐… 친 거 아니야?', phew: '휴… 운이 좋았다' },
  drunk:  { start: '괜찮아, 나 하나도 안 취했어', alley: '길이 왜 이렇게 흔들려…', after: '방금 사람… 지나갔나?', end: '집이… 어느 쪽이었더라', hit: '뭐야… 방금 무슨 소리였지?', phew: '어… 지나갔나…?' },
};
