import { STAGES, ROAD, COURSE_LENGTH, SIGNAL, GLASS_NOTE, SEG, frame, targetSpeed } from './data.js';
import { World } from './scene.js';
import { HandWheel, cameraErrorMessage } from './hands.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ── 상태 ─────────────────────────────────────
let mode = 'key';            // 'hand' | 'key'
let hand = null;
let world = null;
let stageIdx = 0;
const results = [];
let run = null;              // 현재 주행 상태
let audio = null;

// ── 화면 전환 ─────────────────────────────────
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
}

// ── 인트로: 농도 선택 ─────────────────────────
let picked = null;
function renderLevels(el, onPick) {
  el.innerHTML = STAGES.map((st, i) => `
    <button class="lv${picked === i && el.id === 'levels' ? ' on' : ''}" data-i="${i}">
      ${results[i] ? '<span class="done">✓ 달려봄</span>' : ''}
      <span class="n">${i + 1}</span>
      <span class="v">${st.bac.replace('%', '')}<small>%</small></span>
      <span class="l">${st.id === 'sober' ? '맨정신' : st.drink}</span>
      <span class="d">${st.id === 'sober' ? '술을 마시지 않은 상태' : st.label + ' 수준'}</span>
      <span class="go">이 상태로 운전하기 →</span>
    </button>`).join('');
  el.querySelectorAll('.lv').forEach((b) => b.onclick = () => onPick(+b.dataset.i, b));
}
document.querySelectorAll('.glass-note').forEach((el) => { el.textContent = '* ' + GLASS_NOTE; });
renderLevels($('levels'), (i) => {
  picked = i;
  const st = STAGES[i];
  $('pickedChip').innerHTML = `<b>${st.bac}</b> ${st.label} · ${st.drink}`;
  show('how');
});
$('btnBack').onclick = () => show('intro');

$('btnCam').onclick = async () => {
  initAudio();
  mode = 'hand';
  if (hand && hand.ready) { startStage(picked); return; } // 이미 손 인식 준비됨
  show('calib');
  hand = new HandWheel($('video'), $('calibPreview'));
  try {
    await hand.init();
    $('calibStatus').textContent = '양손 주먹을 화면에 보여주세요';
    calibLoop();
  } catch (e) {
    console.error(e);
    $('calibStatus').textContent = cameraErrorMessage(e);
    $('calibStatus').classList.add('err');
    if (hand) { const s = $('video').srcObject; if (s) s.getTracks().forEach((x) => x.stop()); hand = null; }
    $('btnCalibOk').disabled = true;
  }
};
$('btnKey').onclick = () => { initAudio(); mode = 'key'; startStage(picked); };
$('btnCalibSkip').onclick = () => { mode = 'key'; stopCamera(); hand = null; startStage(picked); };
$('btnCalibOk').onclick = () => { calibRunning = false; startStage(picked); };

let calibRunning = false;
function calibLoop() {
  calibRunning = true;
  let okSince = 0;
  const tick = (now) => {
    if (!calibRunning) return;
    hand.update(now);
    const two = hand.hands >= 2;
    const st = $('calibStatus');
    if (two) {
      okSince = okSince || now;
      const deg = hand.degrees;
      st.textContent = hand.brake > 0.5 ? '✋ 브레이크!' : `핸들 ${deg > 0 ? '오른쪽' : deg < 0 ? '왼쪽' : '정면'} ${Math.abs(deg)}°`;
      st.classList.add('ok');
      if (now - okSince > 800) $('btnCalibOk').disabled = false;
    } else {
      okSince = 0;
      st.textContent = hand.hands === 1 ? '한 손만 보여요. 양손을 들어주세요' : '양손 주먹을 화면에 보여주세요';
      st.classList.remove('ok');
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function stopCamera() {
  calibRunning = false;
  const s = $('video').srcObject;
  if (s) s.getTracks().forEach((t) => t.stop());
}

// ── 선택한 단계로 바로 주행 ───────────────────
function startStage(i) {
  stageIdx = i;
  beginDrive();
  const st = STAGES[i];
  const cap = $('introCap');
  cap.innerHTML = `<div class="cap-bac">${st.bac} <span>${st.label}</span></div><div class="cap-drink">🍺 ${st.drink}</div><div class="cap-feel">${st.feel}</div>`;
  cap.style.opacity = 1;
}

// ── 주행 ─────────────────────────────────────
function beginDrive() {
  show('drive');
  if (!world) {
    world = new World($('gl'));
    window.addEventListener('resize', () => { world.resize(); sizeGhost(); });
  }
  world.resize(); sizeGhost();
  world.resetHazards();
  if (audio) audio.gain.gain.value = 0.05;
  const fx = STAGES[stageIdx].fx;
  $('hudStage').textContent = `${STAGES[stageIdx].bac} ${STAGES[stageIdx].label}`;
  document.querySelector('.cam-mini').style.display = mode === 'hand' ? 'block' : 'none';
  $('handHud').style.display = mode === 'hand' ? 'flex' : 'none';
  $('drive').classList.toggle('hand-mode', mode === 'hand');
  buildControls();
  if (hand) { hand.preview = $('drivePreview'); hand.pctx = hand.preview.getContext('2d'); }

  run = {
    fx, s: 0, lane: 1.75, psi: 0, speed: ROAD.speed, t: 0, last: performance.now(),
    started: false, countdown: 4, buf: [], applied: { steer: 0, brake: 0 },
    hits: [], offroad: 0, offNow: false, centerTime: 0, blindDist: 0, violations: 0,
    sig: { state: 'green', t: 0, done: false, seenAt: null, reacted: false },
    nextBlink: fx.blinkEvery ? 3 + Math.random() * 2 : Infinity, blinkStart: 0, blinkLen: 0,
    reactions: [], done: false,
  };
  $('count').textContent = '';
  requestAnimationFrame(loop);
}

let ghostCtx = null;
function sizeGhost() {
  const g = $('ghost');
  g.width = Math.round(window.innerWidth / 2);
  g.height = Math.round(window.innerHeight / 2);
  ghostCtx = g.getContext('2d');
}

function loop(now) {
  if (!run || run.done) return;
  const dt = Math.min(0.05, (now - run.last) / 1000);
  run.last = now;
  run.t += dt;
  const prevNow = run.prevNow; run.prevNow = now;
  const { fx } = run;

  // 입력
  const inp = readInput(now);

  // 카운트다운
  if (!run.started) {
    run.countdown -= Math.min(0.2, (now - (prevNow || now)) / 1000);
    const c = Math.ceil(run.countdown);
    $('count').textContent = c > 0 && c <= 3 ? c : '';
    if (run.countdown <= 0) { run.started = true; run.t = 0; $('introCap').style.opacity = 0; }
  }

  // 반응 지연: 취할수록 손을 움직여도 차가 늦게 반응
  run.buf.push({ t: now, ...inp });
  while (run.buf.length > 2 && run.buf[1].t <= now - fx.delay) run.buf.shift();
  const delayed = run.buf[0].t <= now - fx.delay ? run.buf[0] : { steer: 0, brake: 0 };
  // 취하면 핸들 조작이 과해지는 경향(오버슈트)
  const gain = 1 + fx.drift * 0.8;
  // 만취: 핸들이 생각과 반대로 꺾임
  const dirSign = fx.reverse ? -1 : 1;
  run.applied.steer += (delayed.steer * gain * dirSign - run.applied.steer) * Math.min(1, dt * 8);
  run.applied.brake = delayed.brake;
  if (fx.reverse && !run.revNoticed && run.started && Math.abs(delayed.steer) > 0.3) {
    run.revNoticed = true; toast('어?!', '핸들이 반대로 꺾여요');
  }

  if (run.started) {
    // 속도: 회전·먹자골목에선 자동 감속(30km/h), 브레이크는 직접
    const target = targetSpeed(run.s);
    if (run.applied.brake > 0.2 && fx.pedalSwap) {
      // 만취: 브레이크를 밟는다는 게 액셀을 밟음
      run.speed = Math.min(19.4, run.speed + 6 * run.applied.brake * dt);
      if (!run.pedalNoticed) { run.pedalNoticed = true; toast('부웅—', '브레이크가 아니라 액셀을 밟았어요'); }
    } else if (run.applied.brake > 0.2) run.speed = Math.max(0, run.speed - fx.brake * run.applied.brake * dt);
    else if (run.speed > target) run.speed = Math.max(target, run.speed - 4 * dt);
    else run.speed = Math.min(target, run.speed + 3 * dt);

    // 차의 방향(psi, 도로 대비) = 핸들 − 도로가 꺾이는 만큼 + 취기로 인한 쏠림
    // 회전 구간에서는 핸들을 계속 돌리고 있어야 길을 따라감
    const F = frame(run.s);
    const v = run.speed;
    const driftNoise = (Math.sin(run.t * 0.43) * 0.7 + Math.sin(run.t * 1.21 + 2) * 0.3) * fx.drift;
    // 운전 보조: 길이 꺾이는 만큼은 자동으로 따라가고, 손을 떼면 차선 가운데로 살짝 돌아옴
    // → 맨정신이면 쉽게 달리고, 차이는 취기(반응 지연·쏠림·시야)에서만 생기도록
    const user = run.applied.steer;
    const G = 0.045; // 조향 민감도 (작을수록 둔함)
    const follow = F.k / G;
    const keep = (-(run.lane - F.half / 2) * 0.35 - run.psi * 1.0) * (Math.abs(user) > 0.15 ? 0.25 : 1);
    run.psi += ((user + follow + keep) * v * G - F.k * v - run.psi * 1.6 + driftNoise * 1.6 * (v / ROAD.speed)) * dt;
    run.psi = clamp(run.psi, -1.2, 1.2);
    run.lane += v * Math.sin(run.psi) * dt;
    run.s += v * Math.cos(run.psi) * dt;

    // 연석 넘음
    const lim = F.half - 0.4;
    if (Math.abs(run.lane) > lim) {
      run.lane = Math.sign(run.lane) * lim;
      run.psi *= 0.3;
      if (!run.offNow) { run.offroad++; run.offNow = true; bump(); toast('인도 침범', '연석을 들이받았어요'); run.speed *= 0.7; }
    } else if (Math.abs(run.lane) < lim - 0.4) run.offNow = false;
    if (run.lane < 0.9) run.centerTime += dt;

    const prevS = run.s - run.speed * dt;
    updateSignal(dt, prevS);
    world.updateHazards(run.s, dt, run.sig.state === 'red' ? run.sig.t : run.sig.done ? 99 : -1, run.t);
    checkHazards(now);
    blink(dt);
  }

  // 장면
  world.updateCamera(run.s, run.lane, run.psi, fx, run.t + 10, run.applied.steer);
  world.updateFx(fx, run.t);
  world.render();
  applyScreenFx(fx);

  // HUD
  $('hudSpeed').textContent = Math.round(run.speed * 3.6);
  // 핸들은 실제처럼 최대 ±135° 회전
  const wdeg = inp.steer * 135;
  $('wheel').style.transform = `translateX(-50%) rotate(${wdeg.toFixed(1)}deg)`;
  updateControls(inp, wdeg);
  // 내비게이션 안내
  updateNav();
  $('progress').style.width = `${clamp(run.s / COURSE_LENGTH, 0, 1) * 100}%`;
  if (mode === 'hand') {
    $('hint').classList.toggle('on', hand.hands === 0 && now - hand.lastSeen > 1200);
    const lbl = { two: '✋✋ 양손', one: '✋ 한 손', none: '손 미인식' }[hand.status];
    const deg = hand.degrees;
    $('handHud').className = 'hand-hud ' + hand.status;
    $('handHud').innerHTML = `<b>${lbl}</b><span>핸들 ${deg > 0 ? '→' : deg < 0 ? '←' : ''} ${Math.abs(deg)}°${hand.brake > 0.5 ? ' · 브레이크' : ''}</span>`;
  }
  if (audio) audio.engine.frequency.value = 40 + run.speed * 2.4;

  if (run.s >= COURSE_LENGTH) return finishStage();
  requestAnimationFrame(loop);
}

// 내비게이션: 다음 할 일 + 남은 거리
function updateNav() {
  const s = run.s;
  let ic, txt, d;
  if (s < SEG.turnR.s0 - 1) { ic = '↱'; txt = '우회전 · 먹자골목'; d = SEG.turnR.s0 - s; }
  else if (s < SEG.turnR.s1) { ic = '↱'; txt = '우회전'; d = 0; }
  else if (s < SEG.turnL.s0 - 1) { ic = '↰'; txt = '좌회전 · 큰길'; d = SEG.turnL.s0 - s; }
  else if (s < SEG.turnL.s1) { ic = '↰'; txt = '좌회전'; d = 0; }
  else if (s < SIGNAL.stop) { ic = '🚦'; txt = '신호등'; d = SIGNAL.stop - s; }
  else { ic = '🏁'; txt = '도착'; d = COURSE_LENGTH - s; }
  const nav = $('nav');
  const html = `<i>${ic}</i><span><b>${d > 1 ? Math.round(d) + 'm' : '지금'}</b>${txt}</span>`;
  if (nav.dataset.h !== html) { nav.innerHTML = html; nav.dataset.h = html; }
  nav.classList.toggle('soon', d > 1 && d < 25);
}

// 조작법 안내 (주행 내내 화면에 표시, 누르는 키는 노랗게 켜짐)
const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
function buildControls() {
  let html;
  if (mode === 'hand') {
    html = `
      <div class="row" data-c="steer"><span class="ic">✊↻✊</span><span class="lb">양손 주먹 돌리기<small>핸들처럼 기울이면 방향 전환</small></span></div>
      <div class="row" data-c="brake"><span class="ic">🖐🖐</span><span class="lb">양손 쫙 펴기<small>브레이크</small></span></div>`;
  } else if (isTouch) {
    html = `
      <div class="row" data-c="steer"><span class="ic">👆⇆</span><span class="lb">화면 좌우로 밀기<small>핸들</small></span></div>
      <div class="row" data-c="brake"><span class="ic">✌️</span><span class="lb">두 손가락 누르기<small>브레이크</small></span></div>`;
  } else {
    html = `
      <div class="row" data-c="steer"><span class="keys"><kbd data-k="L">◀</kbd><kbd data-k="R">▶</kbd></span><span class="lb">핸들<small>방향키 ← →</small></span></div>
      <div class="row" data-c="brake"><span class="keys"><kbd class="wide" data-k="B">SPACE</kbd></span><span class="lb">브레이크<small>스페이스바</small></span></div>`;
  }
  $('ctrl').innerHTML = html;
}
function updateControls(inp, wdeg) {
  const c = $('ctrl');
  const st = c.querySelector('[data-c="steer"] small');
  if (st) {
    st.dataset.base = st.dataset.base || st.textContent;
    st.textContent = Math.abs(wdeg) > 3 ? `${wdeg > 0 ? '↻ 오른쪽' : '↺ 왼쪽'} ${Math.abs(Math.round(wdeg))}°` : st.dataset.base;
  }
  const steerOn = Math.abs(inp.steer) > 0.15, brakeOn = inp.brake > 0.3;
  c.querySelector('[data-c="steer"]')?.classList.toggle('on', steerOn);
  c.querySelector('[data-c="brake"]')?.classList.toggle('on', brakeOn);
  c.querySelector('[data-k="L"]')?.classList.toggle('on', inp.steer < -0.15);
  c.querySelector('[data-k="R"]')?.classList.toggle('on', inp.steer > 0.15);
  c.querySelector('[data-k="B"]')?.classList.toggle('on', brakeOn);
}

// 입력 읽기 (손 / 키보드 / 터치)
const keys = {};
let pointerSteer = null, twoFinger = false, pointerStartX = 0;
window.addEventListener('keydown', (e) => { keys[e.key] = true; if (e.key === ' ' && run) e.preventDefault(); });
window.addEventListener('keyup', (e) => { keys[e.key] = false; });
$('drive').addEventListener('pointerdown', (e) => { pointerStartX = e.clientX; pointerSteer = 0; });
$('drive').addEventListener('pointermove', (e) => { if (pointerSteer !== null) pointerSteer = clamp((e.clientX - pointerStartX) / (window.innerWidth * 0.35), -1, 1); });
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('drive').addEventListener(ev, () => { pointerSteer = null; }));
$('drive').addEventListener('touchstart', (e) => { twoFinger = e.touches.length >= 2; }, { passive: true });
$('drive').addEventListener('touchend', (e) => { twoFinger = e.touches.length >= 2; }, { passive: true });

let keySteer = 0;
function readInput(now) {
  if (mode === 'hand' && hand) {
    hand.update(now);
    return { steer: hand.steer, brake: hand.brake };
  }
  const dir = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
  // 키보드는 누르는 동안 천천히 돌아가고(최대 절반), 떼면 천천히 풀림
  const kdt = Math.min(0.05, (now - (readInput.last || now)) / 1000); readInput.last = now;
  keySteer += ((dir * 0.5) - keySteer) * Math.min(1, kdt * (dir ? 2.2 : 5));
  const steer = pointerSteer !== null ? pointerSteer * 0.6 : keySteer;
  const brake = keys[' '] || keys.ArrowDown || twoFinger ? 1 : 0;
  return { steer, brake };
}

// 장애물 충돌·반응시간
// 신호등: 다가가면 황색 → 적색, 보행자가 건너기 시작
function updateSignal(dt, prevS) {
  const sg = run.sig;
  sg.t += dt;
  const dist = SIGNAL.stop - run.s;
  if (sg.state === 'green' && !sg.done && dist < SIGNAL.yellowAt) { sg.state = 'yellow'; sg.t = 0; sg.seenAt = run.t; world.setSignal('yellow'); }
  else if (sg.state === 'yellow' && sg.t > SIGNAL.yellowLen) { sg.state = 'red'; sg.t = 0; world.setSignal('red'); }
  else if (sg.state === 'red' && sg.t > SIGNAL.redLen) { sg.state = 'green'; sg.done = true; world.setSignal('green'); }
  // 반응: 신호가 바뀐 뒤 브레이크를 밟기까지
  if (sg.seenAt !== null && !sg.reacted) {
    if (run.buf[run.buf.length - 1].brake > 0.3) { sg.reacted = true; run.reactions.push(run.t - sg.seenAt + run.fx.delay / 1000); }
    else if (run.s > SIGNAL.stop) { sg.reacted = true; run.reactions.push(null); }
  }
  if (prevS < SIGNAL.stop && run.s >= SIGNAL.stop && sg.state === 'red') {
    run.violations++; toast('신호위반', '빨간불에 정지선을 넘었어요');
  }
}

function checkHazards(now) {
  world.hazards.forEach((h) => {
    const dist = h.curS - run.s;
    // 반응시간: 전조등에 들어온 순간(약 45m)부터 조작이 시작될 때까지 + 몸의 반응 지연
    if (h.react) {
      if (h.seenAt === null && dist > 0 && dist < 45) { h.seenAt = run.t; h.steerAtSeen = run.applied.steer; h.baseRaw = run.buf[run.buf.length - 1].steer; }
      if (h.seenAt !== null && h.reactedAt === null) {
        const raw = run.buf[run.buf.length - 1];
        if (Math.abs(raw.steer - h.baseRaw) > 0.22 || raw.brake > 0.3) {
          h.reactedAt = run.t;
          run.reactions.push(run.t - h.seenAt + run.fx.delay / 1000);
        } else if (dist < -2) { h.reactedAt = -1; run.reactions.push(null); } // 반응 못 함
      }
    }
    if (h.hit) return;
    if (Math.abs(dist) < h.len / 2 + 2.0 && Math.abs(h.curLane - run.lane) < h.w / 2 + 0.8) {
      h.hit = true;
      run.hits.push(h.name);
      run.speed = Math.min(run.speed, 3);
      if (['crosser', 'drunkped', 'moto'].includes(h.type)) h.group.visible = false;
      crash();
      toast('쾅!', withJosa(h.name) + ' 충돌');
    }
  });
}

// 눈 껌뻑임(순간 졸음) — 감긴 동안에도 차는 달린다
function blink(dt) {
  const fx = run.fx;
  // 취할수록 눈꺼풀이 무겁게 내려와 있음
  const id = STAGES[stageIdx].id;
  let close = id === 'drunk' ? 0.16 + 0.08 * Math.sin(run.t * 0.8) : id === 'revoke' ? 0.05 + 0.04 * Math.sin(run.t * 0.7) : 0;
  if (run.t >= run.nextBlink) {
    run.blinkStart = run.t;
    run.blinkLen = fx.blinkLen * (0.8 + Math.random() * 0.6);
    run.nextBlink = run.t + run.blinkLen + fx.blinkEvery * (0.6 + Math.random() * 0.8);
  }
  const p = (run.t - run.blinkStart) / (run.blinkLen || 1);
  if (run.blinkLen && p >= 0 && p <= 1) {
    // 툭 감겼다가 → 한참 감겨 있고 → 껌뻑껌뻑하며 겨우 뜸
    let e;
    if (p < 0.12) e = p / 0.12;
    else if (p < 0.68) e = 1;
    else { const q = (p - 0.68) / 0.32; e = Math.max(0, 1 - q) + 0.55 * Math.sin(q * Math.PI * 2) * (1 - q); }
    close = Math.max(close, clamp(e, 0, 1));
    if (close > 0.85) run.blindDist += run.speed * dt;
    if (p > 0.68) run.refocus = 1; // 눈을 뜬 직후엔 초점이 안 맞음
  }
  run.refocus = Math.max(0, (run.refocus || 0) - dt * 0.8);
  const y = (1 - close) * 100;
  $('lidTop').style.transform = `translateY(-${y}%)`;
  $('lidBottom').style.transform = `translateY(${y}%)`;
}

// 흐림·겹쳐 보임·세상이 도는 느낌·시야 좁아짐
function applyScreenFx(fx) {
  const t = run.t;
  const blur = fx.blur * (0.75 + 0.25 * Math.sin(t * 0.9)) + (run.refocus || 0) * (2 + fx.blur);
  const v = $('view');
  v.style.filter = blur > 0.05 || fx.dim
    ? `blur(${blur.toFixed(2)}px) brightness(${1 - fx.dim}) contrast(${1 - fx.dim * 0.4})` : 'none';
  // 세상이 빙글: 천천히 기울며 돌고, 몇 초마다 어지러움이 몰려옴
  const spin = fx.spin || 0;
  const surge = 1 + 1.2 * Math.pow(Math.max(0, Math.sin(t * 0.42)), 6);
  const ang = spin * surge * (Math.sin(t * 0.33) * 0.7 + Math.sin(t * 0.91 + 1) * 0.3);
  const sc = 1 + spin * 0.014 * surge;
  v.style.transform = spin ? `rotate(${ang.toFixed(2)}deg) scale(${sc.toFixed(3)})` : 'none';
  const g = $('ghost');
  if (fx.double) {
    // 잔상: 이전 장면 위에 새 장면을 옅게 덧칠 → 움직이는 사람·불빛이 꼬리를 남김
    ghostCtx.globalAlpha = fx.trail ? 1 - fx.trail : 1;
    ghostCtx.drawImage($('gl'), 0, 0, g.width, g.height);
    ghostCtx.globalAlpha = 1;
    const k = 0.6 + 0.4 * Math.sin(t * 0.6);
    g.style.opacity = fx.doubleOpacity;
    // 겹친 상이 옆으로 밀리면서 살짝 더 돌아감
    g.style.transform = `translate(${(fx.double * k).toFixed(1)}px, ${(fx.double * 0.25 * Math.sin(t * 0.4)).toFixed(1)}px) rotate(${(spin * 0.45 * Math.sin(t * 0.5 + 2)).toFixed(2)}deg) scale(1.02)`;
  } else g.style.opacity = 0;
  $('vignette').style.opacity = fx.vignette * (0.85 + 0.15 * Math.sin(t * 0.7));
}

let toastTimer;
function toast(big, small) {
  const el = $('toast');
  el.innerHTML = `${big}<small>${small}</small>`;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 1400);
}
function flash() {
  const f = $('flash'); f.classList.add('on');
  setTimeout(() => f.classList.remove('on'), 80);
}

// ── 주행 종료 → 엔딩 ──────────────────────────
function finishStage() {
  run.done = true;
  const valid = run.reactions.filter((r) => r !== null);
  const r = {
    stage: STAGES[stageIdx],
    hits: run.hits,
    react: valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null,
    missed: run.reactions.filter((x) => x === null).length,
    center: run.centerTime,
    violations: run.violations,
    offroad: run.offroad,
    blind: run.blindDist,
  };
  results[stageIdx] = r;
  if (audio) audio.engine.frequency.value = 30, audio.gain.gain.value = 0;
  showFinal(r);
}

function showFinal(r) {
  const st = r.stage;
  $('epSum').innerHTML = `혈중알코올농도 ${st.bac}로 먹자골목 ${COURSE_LENGTH}m를 달렸습니다.<br>` +
    (r.hits.length ? `${withJosa(r.hits.join(', '))} 부딪혔습니다.` : '이번에는 아무와도 부딪히지 않았습니다.');
  $('resLabel').textContent = `${st.bac} ${st.label}`;
  $('resTitle').textContent = r.hits.length ? `${r.hits.length}번 부딪혔습니다` : '사고 없이 도착했습니다';
  $('resStats').innerHTML = `
    <div class="stat ${r.hits.length ? 'bad' : ''}"><div class="v">${r.hits.length}<small>회</small></div><div class="k">충돌</div></div>
    <div class="stat"><div class="v">${r.react !== null ? r.react.toFixed(2) + '<small>초</small>' : r.missed ? '없음' : '–'}</div><div class="k">평균 반응 시간${r.missed ? ` · 못 본 위험 ${r.missed}개` : ''}</div></div>
    <div class="stat ${r.violations ? 'bad' : ''}"><div class="v">${r.violations}<small>회</small></div><div class="k">신호위반</div></div>
    <div class="stat ${r.blind > 0 ? 'bad' : ''}"><div class="v">${Math.round(r.blind)}<small>m</small></div><div class="k">눈 감고 달린 거리</div></div>`;
  $('resMsg').textContent = resultMessage(r);

  // 두 단계 이상 달렸으면 비교
  const done = results.map((x, i) => x && { ...x, i }).filter(Boolean);
  $('compareWrap').classList.toggle('on', done.length >= 2);
  if (done.length >= 2) {
    const maxReact = Math.max(1.5, ...done.map((x) => x.react || 0));
    const maxHits = Math.max(3, ...done.map((x) => x.hits.length));
    const maxBlind = Math.max(20, ...done.map((x) => x.blind));
    $('compare').innerHTML = done.map((x) => `
      <div class="row">
        <div class="row-head"><b>${x.stage.bac} ${x.stage.label}</b><span>${x.hits.length ? '충돌 ' + x.hits.length + '회' : '무사고'}</span></div>
        ${bar('반응 시간', x.react || 0, maxReact, x.react !== null ? x.react.toFixed(2) + '초' : '–', true)}
        ${bar('충돌', x.hits.length, maxHits, x.hits.length + '회', true)}
        ${bar('신호위반', x.violations, 2, x.violations + '회', true)}
        ${bar('눈 감고 주행', x.blind, maxBlind, Math.round(x.blind) + 'm', true)}
      </div>`).join('');
  }
  renderLevels($('levelsAgain'), (i) => {
    picked = i;
    if (mode === 'hand' && hand && hand.ready) startStage(i);
    else { mode = 'key'; startStage(i); }
    if (audio) audio.gain.gain.value = 0.05;
  });

  buildEpilogue(r);
  show('final');
  $('final').scrollTop = 0;
  const ep = $('epilogue');
  ep.classList.remove('play'); void ep.offsetWidth;
  requestAnimationFrame(() => {
    ep.classList.add('play');
    document.querySelectorAll('.fill').forEach((f) => { f.style.width = f.dataset.w; });
  });
}
function withJosa(w) {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  return w + (c >= 0 && c % 28 ? '과' : '와');
}
// ── 엔딩 경고 문구: 결과에 따라 달라짐 ─────────
const PERSON = /보행자|취객|오토바이/;
const LINES = {
  sober: [['m', '맨정신으로는 무사히 도착했습니다.'], ['m', '같은 길, 같은 사람들.'], ['big', '이번엔 소주 한 병을<br>마시고 달려볼까요?']],
  soberHit: [['m', '맨정신에도 밤 골목은 위험합니다.'], ['m', '여기에 술이 더해진다면,'], ['big', '그 위험은<br>몇 배가 됩니다.']],
  safe: [['m', '이번엔 아무도 다치지 않았습니다.'], ['m', '운이 좋았을 뿐입니다.'], ['big', '다음 한 잔에도,<br>운이 따를까요?']],
  A: [['m', '방금 당신이 친 사람은'], ['m', '화면 속이라 다시 일어났습니다.'], ['big', '현실엔 \'다시 하기\'<br>버튼이 없습니다.']],
  B: [['m', '오늘 밤 누군가는'], ['m', '집에 돌아가지 못합니다.'], ['big', '당신이 \'괜찮다\'고 생각한<br>그 한 잔 때문에.']],
  C: [['m', '운전대를 잡는 순간'], ['m', '당신은 취한 사람이 아니라'], ['big', '흉기를 쥔 사람입니다.']],
};
function buildEpilogue(r) {
  const hitPerson = r.hits.some((h) => PERSON.test(h));
  const items = [];
  let t = 1.4;
  const push = (html, cls, gap) => { items.push(`<div class="ep-line ${cls}" style="transition-delay:${t}s;animation-delay:${t + 0.9}s">${html}</div>`); t += gap; };
  if (r.stage.id === 'sober') {
    (r.hits.length ? LINES.soberHit : LINES.sober).forEach(([k, s], i) => push(s, 'ep-' + k, i === 1 ? 1.6 : 1.8));
  } else if (!r.hits.length) {
    LINES.safe.forEach(([k, s], i) => push(s, 'ep-' + k, i === 1 ? 1.6 : 1.8));
  } else if (r.stage.id === 'drunk' && hitPerson) {
    // 만취 + 사람을 침: 피해자에게 오는 휴대폰 알림
    const notis = [
      ['💬', '', '엄마', '어디쯤이야? 늦으면 연락해', '23:41'],
      ['💬', '', '엄마', '왜 전화를 안 받아', '00:12'],
      ['📞', 'call', '엄마', '부재중 전화 7통', '00:58'],
    ];
    notis.forEach(([ic, c, who, msg, time]) => push(
      `<div class="ep-noti"><div class="ic ${c}">${ic}</div><div class="tx"><div class="top"><span>${c ? '전화' : '메시지'}</span><span>${time}</span></div><div class="who">${who}</div><div class="msg">${msg}</div></div></div>`,
      'ep-n', 1.5));
    t += 0.8;
    push('그 사람은 오늘<br>집에 오지 않습니다.', 'ep-big', 2.4);
  } else {
    const pool = hitPerson ? ['A', 'B', 'C'] : ['B', 'C'];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    LINES[pick].forEach(([k, s], i) => push(s, 'ep-' + k, i === 1 ? 1.4 : 1.8));
  }
  $('epBody').innerHTML = items.join('');
  $('epScroll').style.transitionDelay = `${t + 0.6}s`;
  $('epilogue').querySelector('.ep-lights').style.transitionDelay = `${Math.max(2, t - 2.5)}s`;
}

function resultMessage(r) {
  if (r.stage.id === 'sober') return r.hits.length ? '맨정신에도 사고는 납니다. 술을 마시면 반응은 더 늦어지고, 시야는 더 좁아집니다.' : '맨정신이면 브레이크도 핸들도 생각한 대로 움직입니다. 같은 길을 술 마신 상태로도 달려보세요.';
  if (r.blind > 0) return `눈이 감긴 사이 차는 ${Math.round(r.blind)}m를 그대로 달렸습니다. 시속 50km에서는 1초에 약 14m를 갑니다.`;
  if (r.violations && !r.hits.length) return '빨간불을 봤을 때는 이미 늦었습니다. 브레이크를 밟겠다는 생각과 발 사이에 술이 끼어 있었습니다.';
  if (r.hits.length) return '보였는데도 피하지 못했다면, 그게 술입니다. 머리는 핸들을 돌렸는데 몸과 차는 한 박자 늦었습니다.';
  return '사고는 피했지만 반응은 맨정신보다 늦었습니다. 운이 좋았던 것일 수 있습니다.';
}
function bar(label, v, max, txt, red) {
  return `<div class="bar"><label>${label}</label><div class="track"><div class="fill ${red && v > 0 ? 'red' : ''}" data-w="${clamp(v / max, 0, 1) * 100}%"></div></div><em>${txt}</em></div>`;
}

// 공유 (한국일보 공통 공유 모듈로 교체 가능)
document.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
  const url = location.href.split('#')[0];
  const text = '한 잔쯤이야? 취한 눈으로 운전해 보세요';
  const t = b.dataset.share;
  if (t === 'facebook') window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
  if (t === 'x') window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`);
  if (t === 'link' || t === 'kakao') {
    try { await navigator.clipboard.writeText(url); toastOnce(b, '링크 복사됨'); } catch (e) { /* noop */ }
  }
}));
function toastOnce(btn, msg) { const o = btn.textContent; btn.textContent = '✓'; btn.title = msg; setTimeout(() => (btn.textContent = o), 1200); }

// ── 소리 ─────────────────────────────────────
function initAudio() {
  if (audio) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const gain = ctx.createGain(); gain.gain.value = 0.05; gain.connect(ctx.destination);
    const engine = ctx.createOscillator(); engine.type = 'sawtooth'; engine.frequency.value = 30;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    engine.connect(lp); lp.connect(gain); engine.start();
    audio = { ctx, gain, engine };
  } catch (e) { audio = null; }
}
function noiseBurst(len, vol, freq) {
  if (!audio) return;
  const { ctx } = audio;
  const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(ctx.destination); src.start();
}
function crash() { flash(); noiseBurst(0.8, 0.9, 900); if (navigator.vibrate) navigator.vibrate(200); }
function bump() { noiseBurst(0.3, 0.4, 300); }
