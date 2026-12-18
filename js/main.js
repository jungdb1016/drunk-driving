import { STAGES, ROAD, COURSE_LENGTH, SIGNAL, GLASS_NOTE, SEG, MONO, frame, targetSpeed } from './data.js?v=20261218p';
import { World } from './scene.js?v=20261218p';
import { HandWheel, cameraErrorMessage } from './hands.js?v=20261218p';
import { Sfx } from './sound.js?v=20261218p';

const $ = (id) => document.getElementById(id);
// 주소 끝에 #gnb를 붙이면 한국일보 공통 상단바 자리를 가짜 바로 보여줌 (겹침 점검용)
if (location.hash === '#gnb') document.body.classList.add('gnb-preview');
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
// 추천 순서: 맨정신(기준) → 소주 한 병(차이가 가장 확실) → 소주 두 병 → 소주 한두 잔
const REC_ORDER = [0, 2, 3, 1];
function recommended() { return REC_ORDER.find((i) => !results[i]); }
function renderLevels(el, onPick) {
  const rec = recommended();
  const recMsg = rec === 0 ? '처음이라면 여기부터!' : '다음은 이걸 추천!';
  el.innerHTML = STAGES.map((st, i) => `
    <button class="lv${picked === i && el.id === 'levels' ? ' on' : ''}${i === rec ? ' rec' : ''}" data-i="${i}">
      ${i === rec ? `<span class="rec-badge">👉 ${recMsg}</span>` : ''}
      ${results[i] ? '<span class="done">✓ 달려봄</span>' : ''}
      <span class="n">${i + 1}</span>
      <span class="v">${st.bac.replace('%', '')}<small>%</small></span>
      <span class="l">${st.id === 'sober' ? '맨정신' : st.drink}</span>
      <span class="d">${st.id === 'sober' ? '술을 마시지 않은 상태' : st.label + ' 수준'}</span>
      <span class="go"><span class="full">이 상태로 </span>운전하기 →</span>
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
// 엔딩: 다시 달리기 / 처음으로
function retryStage(i) {
  picked = i;
  if (!(mode === 'hand' && hand && hand.ready)) mode = 'key';
  startStage(i);
}
$('btnRetry').onclick = () => retryStage(stageIdx);
$('final').addEventListener('scroll', () => {
  if ($('epBody').querySelector('.ep-cta') && $('final').scrollTop > 160) $('againBar').classList.add('on');
}, { passive: true });
$('btnHome').onclick = () => { show('intro'); $('intro').scrollTop = 0; };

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
  let twoSince = 0, calibrated = false, bothSince = 0;
  const done = { left: false, right: false, brake: false };
  document.querySelectorAll('#practice li').forEach((li) => li.classList.remove('ok', 'now'));
  const tick = (now) => {
    if (!calibRunning) return;
    hand.update(now);
    const two = hand.hands >= 2;
    const st = $('calibStatus');
    $('calibWheel').style.transform = `rotate(${hand.steer * 110}deg)`;
    if (two) {
      twoSince = twoSince || now;
      // 양손이 0.7초 안정되면 그 자세를 '정면'으로
      if (!calibrated && now - twoSince > 700) { hand.calibrate(); calibrated = true; }
      if (calibrated) {
        if (hand.steer < -0.45) done.left = true;
        if (hand.steer > 0.45) done.right = true;
        if (hand.brake > 0.6) done.brake = true;
      }
      const deg = hand.degrees;
      st.textContent = !calibrated ? '좋아요, 그대로 잠깐만…' : hand.brake > 0.5 ? '🖐 브레이크!' : `핸들 ${deg > 0 ? '→ 오른쪽' : deg < 0 ? '← 왼쪽' : '정면'} ${Math.abs(deg)}°`;
      st.classList.add('ok');
    } else {
      twoSince = 0;
      st.textContent = hand.hands === 1 ? '한 손만 보여요. 양손을 들어주세요' : '양손 주먹을 화면에 보여주세요';
      st.classList.remove('ok');
    }
    // 연습 체크리스트
    const order = ['left', 'right', 'brake'];
    const next = order.find((k) => !done[k]);
    document.querySelectorAll('#practice li').forEach((li) => {
      li.classList.toggle('ok', done[li.dataset.k]);
      li.classList.toggle('now', calibrated && li.dataset.k === next);
    });
    const all = order.every((k) => done[k]);
    if (calibrated && two) bothSince = bothSince || now;
    // 연습을 다 했거나, 양손 인식 후 12초가 지나면 출발 가능
    $('btnCalibOk').disabled = !(all || (bothSince && now - bothSince > 12000));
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
  cap.innerHTML = `<div class="cap-bac">${st.bac} <span>${st.label}</span></div><div class="cap-drink">🍶 ${st.drink}</div>${st.equiv ? `<div class="cap-eq">= 🍺 ${st.equiv.replace(' · ', ' · 🍷 ')}</div>` : ''}<div class="cap-feel">${st.feel}</div>`;
  cap.style.opacity = 1;
}

// ── 주행 ─────────────────────────────────────
function beginDrive() {
  show('drive');
  if (!world) {
    world = new World($('gl'));
    window.addEventListener('resize', () => world.resize());
  }
  world.resize();
  world.resetHazards();
  resetGlass();
  $('warn').className = 'warn';
  if (audio) audio.resume();
  const fx = STAGES[stageIdx].fx;
  $('hudStage').textContent = `${STAGES[stageIdx].bac} ${STAGES[stageIdx].label}`;
  document.querySelector('.cam-mini').style.display = mode === 'hand' ? 'block' : 'none';
  $('handHud').style.display = mode === 'hand' ? 'flex' : 'none';
  $('drive').classList.toggle('hand-mode', mode === 'hand');
  buildControls();
  if (hand) { hand.preview = $('drivePreview'); hand.pctx = hand.preview.getContext('2d'); }

  run = {
    fx, s: 14, lane: 1.75, psi: 0, speed: ROAD.speed, t: 0, last: performance.now(),
    started: false, countdown: 4, buf: [], applied: { steer: 0, brake: 0 },
    hits: [], offroad: 0, offNow: false, centerTime: 0, blindDist: 0, violations: 0,
    sig: { state: 'green', t: 0, done: false, seenAt: null, reacted: false },
    nextBlink: fx.blinkEvery ? 3 + Math.random() * 2 : Infinity, blinkStart: 0, blinkLen: 0,
    reactions: [], done: false,
  };
  $('count').textContent = '';
  requestAnimationFrame(loop);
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
  // 만취: 핸들이 가끔(몇 초씩) 생각과 반대로 꺾임
  if (fx.reverse && run.started && run.t > (run.revNext ?? 6)) {
    run.revOn = !run.revOn;
    run.revNext = run.t + (run.revOn ? 1.5 + Math.random() * 1.0 : 7 + Math.random() * 4);
    run.revSaid = false;
  }
  const dirSign = fx.reverse && run.revOn ? -1 : 1;
  if (dirSign < 0 && !run.revSaid && Math.abs(delayed.steer) > 0.3) {
    run.revSaid = true;
    thought(delayed.steer < 0 ? '핸들을 왼쪽으로 돌렸는데… 왜 오른쪽으로 가지?' : '핸들을 오른쪽으로 돌렸는데… 왜 왼쪽으로 가지?');
  }
  run.applied.steer += (delayed.steer * gain * dirSign - run.applied.steer) * Math.min(1, dt * 14);
  run.applied.brake = delayed.brake;

  if (run.started) {
    // 속도: 회전·먹자골목에선 자동 감속(30km/h), 브레이크는 직접
    const target = targetSpeed(run.s);
    // 페달 헷갈림: 소주 한 병은 먹자골목 이후 딱 한 번, 소주 두 병은 브레이크를 밟을 때 가끔(첫 번째 + 약 3번에 1번), 각 1.2초
    const pressed = run.applied.brake > 0.2 && !(run.prevApplied > 0.2);
    if (pressed) {
      if (fx.pedalOnce && !run.pedalOnceUsed && run.s > SEG.turnR.s1) { run.pedalOnceUsed = true; run.pedalOnceT = 1.2; run.pedalSaid = false; }
      else if (fx.pedalSwap && run.t - (run.swapLast ?? -99) > 6 && (!run.swapCount || Math.random() < 0.33)) { run.swapCount = (run.swapCount || 0) + 1; run.swapLast = run.t; run.pedalOnceT = 1.2; run.pedalSaid = false; }
    }
    run.pedalOnceT = Math.max(0, (run.pedalOnceT || 0) - dt);
    run.swapNow = run.pedalOnceT > 0;
    // 브레이크 끼익: 실제로 브레이크가 들어가는 순간, 달리고 있을 때만
    if (audio && pressed && run.speed > 2 && !run.swapNow) audio.brake(run.speed);
    run.prevApplied = run.applied.brake;
    if (run.applied.brake > 0.2 && run.swapNow) {
      // 브레이크를 밟는다는 게 액셀을 밟음
      run.speed = Math.min(14, run.speed + 4 * run.applied.brake * dt);
      if (!run.pedalSaid) { run.pedalSaid = true; thought('브레이크를 밟았는데… 왜 빨라지지?!'); }
    } else if (run.applied.brake > 0.2) run.speed = Math.max(0, run.speed - fx.brake * run.applied.brake * dt);
    else if (run.speed > target) run.speed = Math.max(target, run.speed - 4 * dt);
    else run.speed = Math.min(target, run.speed + 3 * dt);

    // 조향: 핸들을 돌린 만큼 바로 옆으로 움직임(직관적), 손을 떼면 차선 가운데로 복귀
    // 꺾이는 길은 자동으로 따라감 → 어려움은 취기(지연·쏠림·시야)에서만 생김
    const F = frame(run.s);
    const v = run.speed;
    const vk = Math.min(1, v / 6); // 멈춰 있으면 옆으로도 안 감
    const driftNoise = (Math.sin(run.t * 0.43) * 0.7 + Math.sin(run.t * 1.21 + 2) * 0.3) * fx.drift * 2.2;
    const user = run.applied.steer;
    const MAX_LAT = mode === 'hand' ? 2.4 : 3.0; // 핸들 끝까지 돌렸을 때 옆으로 가는 속도(m/s)
    // 손을 놓았을 때 돌아갈 자리: 차선 가운데, 단 옆에 세워진 차가 있으면 그 차를 비켜선 자리
    let home = F.half / 2;
    for (const h of world.hazards) {
      if ((h.type === 'taxi' || h.type === 'double') && Math.abs(h.curS - run.s) < h.len / 2 + 3 && run.lane < h.curLane) {
        home = Math.min(home, h.curLane - h.w / 2 - 1.0);
      }
    }
    let latTarget = Math.abs(user) > 0.08 ? user * MAX_LAT : -(run.lane - home) * 0.9;
    latTarget = (latTarget + driftNoise) * vk;
    run.lat = (run.lat || 0) + (latTarget - (run.lat || 0)) * Math.min(1, dt * 7);
    run.lane += run.lat * dt;
    run.psi = Math.atan2(run.lat, Math.max(4, v)); // 화면 방향만 살짝 틀어줌
    run.s += v * dt;

    // 연석 넘음
    const lim = F.half - 0.4;
    if (Math.abs(run.lane) > lim) {
      run.lane = Math.sign(run.lane) * lim;
      run.lat = 0;
      if (!run.offNow) { run.offroad++; run.offNow = true; bump(); toast('인도 침범', '연석을 들이받았어요'); run.speed *= 0.7; }
    } else if (Math.abs(run.lane) < lim - 0.4) run.offNow = false;
    if (run.lane < 0.9) run.centerTime += dt;

    const prevS = run.s - run.speed * dt;
    updateSignal(dt, prevS);
    world.updateHazards(run.s, dt, run.sig.state === 'red' ? run.sig.t : run.sig.done ? 99 : -1, run.t);
    checkHazards(now);
    updateWarn(inp);
    blink(dt);
    monologue();
  }

  // 장면
  world.updateCamera(run.s, run.lane, run.psi, fx, run.t + 10, run.applied.steer);
  world.updateFx(fx, run.t);
  world.render();
  applyScreenFx(fx);
  // 2초마다 프레임 속도를 보고 느리면 화질을 낮춤
  run.fpsN = (run.fpsN || 0) + 1; run.fpsT = (run.fpsT || 0) + (now - (run.fpsLast || now)) / 1000; run.fpsLast = now;
  if (run.fpsT > 2) { world.adapt(run.fpsN / run.fpsT); run.fpsN = 0; run.fpsT = 0; }

  // HUD
  $('hudSpeed').textContent = Math.round(run.speed * 3.6);
  // 핸들은 실제처럼 최대 ±135° 회전
  const wdeg = inp.steer * 110;
  $('wheel').style.transform = `translateX(-50%) rotate(${wdeg.toFixed(1)}deg)`;
  updateControls(inp, wdeg);
  // 내비게이션 안내
  updateNav();
  $('progress').style.width = `${clamp(run.s / COURSE_LENGTH, 0, 1) * 100}%`;
  if (touchDrive && mode !== 'hand') {
    const showT = pointerSteer === null && run.speed < 1.5 && !$('warn').classList.contains('on');
    if (showT && $('hint').dataset.t !== 'go') { $('hint').textContent = '👆 화면에 손가락을 올려두면 출발해요'; $('hint').dataset.t = 'go'; }
    $('hint').classList.toggle('on', showT);
  }
  if (mode === 'hand') {
    $('hint').classList.toggle('on', hand.hands === 0 && now - hand.lastSeen > 1200);
    const lbl = { two: '✋✋ 양손', one: '✋ 한 손', none: '손 미인식' }[hand.status];
    const deg = hand.degrees;
    $('handHud').className = 'hand-hud ' + hand.status;
    $('handHud').innerHTML = `<b>${lbl}</b><span>핸들 ${deg > 0 ? '→' : deg < 0 ? '←' : ''} ${Math.abs(deg)}°${hand.brake > 0.5 ? ' · 브레이크' : ''}</span>`;
  }

  if (run.s >= COURSE_LENGTH) return finishStage();
  requestAnimationFrame(loop);
}

// ── 위험 경고: 브레이크·핸들을 써야 할 때 화면 가운데에 ─────
const WARN_NAME = { moto: '오토바이', drunkped: '취객', taxi: '정차 택시', double: '주차 차량' };
function warnText(kind) {
  if (kind === 'brake') return mode === 'hand' ? '지금 양손을 쫙 펴세요!' : isTouch ? '지금 손가락을 화면에서 떼세요!' : '지금 스페이스바를 누르세요!';
  return mode === 'hand' ? '핸들을 왼쪽으로 돌려 피하세요!' : isTouch ? '손가락을 왼쪽으로 밀어 피하세요!' : '← 방향키로 피하세요!';
}
function updateWarn(inp) {
  let w = null;
  for (const h of world.hazards) {
    if (h.hit) continue;
    const dist = h.curS - run.s;
    if (dist < -(h.len / 2 + 1.5)) continue;
    if ((h.type === 'moto' || h.type === 'drunkped') && h.active && dist < 32) {
      // 아직 내 차선을 다 건너지 않았으면 계속 경고
      const dir = Math.sign(h.moveTo - h.lane);
      const passed = (h.curLane - run.lane) * dir > 1.1;
      if (!passed && (h.type === 'moto' || Math.abs(h.curLane - run.lane) < 3.4)) { w = { kind: 'brake', what: (h.short || WARN_NAME[h.type]) + '!', d: dist }; break; }
    }
    if ((h.type === 'taxi' || h.type === 'double') && dist < 34 && !w) {
      // 옆을 완전히 지나칠 때까지 경고 유지
      const blocking = Math.abs(h.curLane - run.lane) < h.w / 2 + 0.9;
      if (blocking || dist > -(h.len / 2 + 1.5)) {
        if (blocking || dist < 34) w = { kind: 'steer', what: '앞에 ' + WARN_NAME[h.type] + '!', d: dist, clear: !blocking };
      }
    }
  }
  const toStop = SIGNAL.stop - run.s;
  // 신호등 경고는 정지선 가까이(약 25m)에서만
  if ((run.sig.state === 'yellow' || run.sig.state === 'red') && toStop > -3 && toStop < 25) {
    w = { kind: 'brake', what: run.sig.state === 'red' ? '빨간불! 보행자!' : '신호가 바뀝니다!', d: toStop, low: true };
  }
  const el = $('warn');
  if (!w) { el.className = 'warn'; run.warnKey = null; return; }
  // 손은 폈는데 차는 아직… / 브레이크가 아니라 액셀 → 상태를 그대로 보여줌
  let sub = w.kind === 'info' ? '속도를 줄일 준비를 하세요' : warnText(w.kind), state = '';
  if (w.kind === 'brake' && run.speed < 1.5) {
    sub = run.sig.state === 'red' && toStop > -3 && toStop < 42 ? '멈췄어요. 초록불을 기다리세요' : '멈췄어요. 지나갈 때까지 기다리세요';
    state = 'ok';
  } else if (w.kind === 'brake' && inp.brake > 0.3) {
    if (run.swapNow) { sub = '브레이크가 아니라 액셀이 밟혔어요!'; state = 'bad'; }
    else if (run.applied.brake < 0.2) { sub = isTouch && mode !== 'hand' ? '손가락을 뗐는데… 몸이 아직 반응하지 않아요' : '눌렀는데… 몸이 아직 반응하지 않아요'; state = 'lag'; }
    else if (run.speed > 4) { sub = '브레이크! 그런데 잘 서지 않아요'; state = 'lag'; }
    else { sub = '멈추는 중…'; state = 'ok'; }
  }
  if (w.kind === 'steer' && w.clear) { sub = '잘 피했어요. 다 지나갈 때까지 그대로!'; state = 'ok'; }
  else if (w.kind === 'steer' && Math.abs(inp.steer) > 0.2) { sub = run.revOn ? '왼쪽으로 돌렸는데… 오른쪽으로 가요!' : '피하는 중…'; state = run.revOn ? 'bad' : 'ok'; }
  const html = `<b>⚠ 주의! ${w.what}</b><span>${sub}</span>`;
  if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  el.className = `warn on ${w.kind} ${state} ${w.d < 15 ? 'near' : ''} ${w.low ? 'low' : ''}`;
  // 새 경고가 뜰 때 한 번만 소리 (눈이 감겨 있어도 소리는 들림)
  const key = w.kind + w.what;
  if (audio && key !== run.warnKey && state !== 'ok') { w.kind === 'info' ? audio.chime() : audio.warn(w.d < 15); }
  run.warnKey = key;
}

// ── 앞유리 금: 부딪힐수록 더 크게, 더 많이 ─────────
let cracks = [];
function resetGlass() { cracks = []; drawGlass(); }
function addCrack() {
  const n = cracks.length;
  cracks.push({
    x: 0.25 + Math.random() * 0.5, y: 0.2 + Math.random() * 0.4,
    size: 0.35 + n * 0.18,                // 횟수가 늘수록 크게
    seed: Math.floor(Math.random() * 1e9),
  });
  drawGlass();
}
function drawGlass() {
  const c = $('glass');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const heavy = cracks.length >= 3;
  cracks.forEach((k, idx) => {
    let s = k.seed;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const cx = k.x * W, cy = k.y * H;
    const R = Math.min(W, H) * k.size;
    // 충격점: 하얗게 바스러진 부분
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.18);
    g.addColorStop(0, 'rgba(235,240,245,.85)'); g.addColorStop(0.5, 'rgba(220,228,235,.35)'); g.addColorStop(1, 'rgba(220,228,235,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2); ctx.fill();
    // 많이 부딪히면 유리 전체가 뿌옇게
    if (heavy) {
      const f = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.7);
      f.addColorStop(0, 'rgba(200,210,220,.22)'); f.addColorStop(1, 'rgba(200,210,220,0)');
      ctx.fillStyle = f; ctx.beginPath(); ctx.arc(cx, cy, R * 0.7, 0, Math.PI * 2); ctx.fill();
    }
    // 방사형 금
    const rays = 9 + Math.floor(r() * 6) + idx * 2;
    const pts = [];
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2 + r() * 0.4;
      const len = R * (0.45 + r() * 0.6);
      const line = [[cx, cy]];
      let a = a0, d = 0, x = cx, y = cy;
      while (d < len) {
        const step = 12 + r() * 26;
        a += (r() - 0.5) * 0.35;
        x += Math.cos(a) * step; y += Math.sin(a) * step; d += step;
        line.push([x, y]);
        // 잔가지
        if (r() < 0.18) {
          const b = a + (r() < 0.5 ? 1 : -1) * (0.4 + r() * 0.6);
          const bl = 15 + r() * 45;
          strokeCrack(ctx, [[x, y], [x + Math.cos(b) * bl * 0.5 + (r() - 0.5) * 6, y + Math.sin(b) * bl * 0.5 + (r() - 0.5) * 6], [x + Math.cos(b) * bl, y + Math.sin(b) * bl]], 0.8);
        }
      }
      pts.push({ a: a0, line });
      strokeCrack(ctx, line, 1.2);
    }
    // 동심원 금 (거미줄)
    [0.12, 0.24, 0.38, 0.55].forEach((rr) => {
      for (let i = 0; i < rays; i++) {
        if (r() < 0.35) continue;
        const A = pts[i], B = pts[(i + 1) % rays];
        const pa = pointAt(A.line, R * rr), pb = pointAt(B.line, R * rr * (0.9 + r() * 0.2));
        if (!pa || !pb) continue;
        const mx = (pa[0] + pb[0]) / 2 + (r() - 0.5) * 8, my = (pa[1] + pb[1]) / 2 + (r() - 0.5) * 8;
        strokeCrack(ctx, [pa, [mx, my], pb], 0.9);
      }
    });
  });
}
function strokeCrack(ctx, pts, w) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + 1, y + 1) : ctx.moveTo(x + 1, y + 1)));
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = w + 0.6; ctx.stroke();
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = 'rgba(240,245,250,.8)'; ctx.lineWidth = w; ctx.stroke();
}
function pointAt(line, dist) {
  let d = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1], [x1, y1] = line[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (d + seg >= dist) { const k = (dist - d) / seg; return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]; }
    d += seg;
  }
  return null;
}
window.addEventListener('resize', () => { if (cracks.length) drawGlass(); });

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
      <div class="row" data-c="go"><span class="ic">👆</span><span class="lb">손가락 올려두기<small>출발</small></span></div>
      <div class="row" data-c="steer"><span class="ic">👆⇆</span><span class="lb">올린 채 좌우로 밀기<small>핸들</small></span></div>
      <div class="row" data-c="brake"><span class="ic">✋</span><span class="lb">손가락 떼기<small>브레이크</small></span></div>`;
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
  c.querySelector('[data-c="go"]')?.classList.toggle('on', !brakeOn);
  c.querySelector('[data-k="L"]')?.classList.toggle('on', inp.steer < -0.15);
  c.querySelector('[data-k="R"]')?.classList.toggle('on', inp.steer > 0.15);
  c.querySelector('[data-k="B"]')?.classList.toggle('on', brakeOn);
}

// 입력 읽기 (손 / 키보드 / 터치)
const keys = {};
let pointerSteer = null, pointerStartX = 0, pointerId = null;
// 휴대폰: 손가락을 올려두면 출발(GO), 떼면 브레이크(STOP). 올린 채 좌우로 밀면 핸들
const touchDrive = isTouch;
window.addEventListener('keydown', (e) => { keys[e.key] = true; if (e.key === ' ' && run) e.preventDefault(); });
window.addEventListener('keyup', (e) => { keys[e.key] = false; });
$('drive').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  if (pointerId !== null) return; // 첫 손가락만 핸들로 사용
  pointerId = e.pointerId; pointerStartX = e.clientX; pointerSteer = 0;
});
$('drive').addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) pointerSteer = clamp((e.clientX - pointerStartX) / (window.innerWidth * 0.35), -1, 1); });
['pointerup', 'pointercancel'].forEach((ev) => $('drive').addEventListener(ev, (e) => { if (e.pointerId === pointerId) { pointerId = null; pointerSteer = null; } }));
$('drive').addEventListener('contextmenu', (e) => e.preventDefault());

let keySteer = 0;
function readInput(now) {
  if (mode === 'hand' && hand) {
    hand.update(now);
    return { steer: hand.steer, brake: hand.brake };
  }
  const dir = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
  // 키보드는 누르는 동안 천천히 돌아가고(최대 절반), 떼면 천천히 풀림
  const kdt = Math.min(0.05, (now - (readInput.last || now)) / 1000); readInput.last = now;
  keySteer += ((dir * 0.8) - keySteer) * Math.min(1, kdt * (dir ? 9 : 12));
  const steer = pointerSteer !== null ? pointerSteer * 0.8 : keySteer;
  const brake = keys[' '] || keys.ArrowDown || (touchDrive && pointerSteer === null) ? 1 : 0;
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
    // 충돌: 내 차 앞쪽에 겹치고, 차가 실제로 움직이고 있을 때만 (멈춘 차에 사람이 다가와 닿는 건 사고가 아님)
    if (run.speed > 2.2 && dist > -1.2 && dist < h.len / 2 + 2.0 && Math.abs(h.curLane - run.lane) < h.w / 2 + 0.75) {
      h.hit = true;
      run.hits.push(h.name);
      run.speed = Math.min(run.speed, 3);
      if (['crosser', 'drunkped', 'moto'].includes(h.type)) h.group.visible = false;
      crash();
      addCrack();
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
    // 눈 감길 때 혼잣말 (첫 번째, 세 번째 감길 때)
    run.blinkCount = (run.blinkCount || 0) + 1;
    const line = { 1: '너무 무리했나… 눈이 막 감기네', 3: '정신 차려… 집까지 얼마 안 남았어' }[run.blinkCount];
    if (line) thought(line);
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
  // 흐림·어둡게·잔상은 3D 화면 안(셰이더)에서 처리 → 가벼움
  const blur = fx.blur * (0.75 + 0.25 * Math.sin(t * 0.9)) + (run.refocus || 0) * (2 + fx.blur);
  world.setBlur(blur * 1.4);
  // 세상이 빙글: 천천히 기울며 돌고, 몇 초마다 어지러움이 몰려옴 (화면 회전은 가벼운 CSS 변환)
  const v = $('view');
  const spin = fx.spin || 0;
  const surge = 1 + 1.2 * Math.pow(Math.max(0, Math.sin(t * 0.42)), 6);
  const ang = spin * surge * (Math.sin(t * 0.33) * 0.7 + Math.sin(t * 0.91 + 1) * 0.3);
  const sc = 1 + spin * 0.014 * surge;
  v.style.transform = spin ? `rotate(${ang.toFixed(2)}deg) scale(${sc.toFixed(3)})` : 'none';
  $('vignette').style.opacity = (fx.vignette * (0.85 + 0.15 * Math.sin(t * 0.7))).toFixed(3);
}

// 단계별 혼잣말: 정해진 지점에서 한 번씩 (다른 혼잣말이 떠 있으면 잠깐 미룸)
function monologue() {
  const M = MONO[STAGES[stageIdx].id];
  if (!M) return;
  run.said = run.said || {};
  const busy = $('thought').classList.contains('on');
  const say = (k) => { if (!run.said[k] && !busy) { run.said[k] = true; thought(M[k]); } };
  if (run.t > 1.2) say('start');
  if (run.s > SEG.alley.s0 + 2) say('alley');
  if (run.s > SIGNAL.stop + 14) say('after');
  if (run.s > COURSE_LENGTH - 30) say('end');
  if (run.hits.length && !run.said.hit) { run.said.hit = true; thought(M.hit); }
  // 경고가 떴다가 아무 일 없이 사라지면 "휴…"
  const warnOn = $('warn').classList.contains('on') && !$('warn').classList.contains('info');
  if (warnOn) run.warnHits = run.hits.length;
  if (run.prevWarnOn && !warnOn && run.hits.length === run.warnHits) say('phew');
  run.prevWarnOn = warnOn;
}

// 운전자 속마음 자막 (핸들 아래쪽)
let thoughtTimer;
function thought(msg) {
  const el = $('thought');
  el.textContent = `(${msg})`;
  el.classList.add('on');
  clearTimeout(thoughtTimer);
  thoughtTimer = setTimeout(() => el.classList.remove('on'), 2600);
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
  showFinal(r);
}

function showFinal(r) {
  const st = r.stage;
  $('resLabel').textContent = `${st.bac} ${st.label}`;
  $('resDrink').textContent = st.equiv ? `${st.drink} = ${st.equiv}` : '';
  $('resWho').textContent = r.hits.length ? `${withJosa(r.hits.join(', '))} 부딪혔습니다` : `먹자골목 ${COURSE_LENGTH}m를 무사히 달렸습니다`;
  $('resTitle').textContent = r.hits.length ? `${r.hits.length}번 부딪혔습니다` : '사고 없이 도착했습니다';
  const tiles = [
    `<div class="stat ${r.hits.length ? 'bad' : ''}"><div class="v">${r.hits.length}<small>회</small></div><div class="k">충돌</div></div>`,
    `<div class="stat"><div class="v">${r.react !== null ? r.react.toFixed(2) + '<small>초</small>' : r.missed ? '없음' : '–'}</div><div class="k">반응 시간</div></div>`,
  ];
  tiles.push(`<div class="stat ${r.violations ? 'bad' : ''}"><div class="v">${r.violations}<small>회</small></div><div class="k">신호위반</div></div>`);
  tiles.push(`<div class="stat ${r.blind > 0 ? 'bad' : ''}"><div class="v">${Math.round(r.blind)}<small>m</small></div><div class="k">눈 감고 달린 거리</div></div>`);
  $('resStats').innerHTML = tiles.join('');
  $('resStats').style.setProperty('--n', tiles.length);
  $('resStats').classList.toggle('n4', tiles.length === 4);
  // 이 상태로 단속·사고 났다면 받게 될 처벌
  const PEN = { stop: ['면허정지', '징역 1년'], revoke: ['면허취소', '징역 2년'], drunk: ['면허취소', '징역 5년'] }[st.id];
  const hurt = r.hits.some((h) => PERSON.test(h));
  $('resPenalty').classList.toggle('on', !!PEN);
  $('resPenalty').innerHTML = PEN ? `<p>⚖️ 이대로 단속되면 <b>${PEN[0]} · 최대 ${PEN[1]}</b></p>` +
    (r.hits.length ? `<p class="hot">${hurt ? '사람을 쳤으니' : '사람이 다쳤다면'} <b>최대 징역 15년</b></p>` : '') : '';
  document.querySelectorAll('#lawTable tr[data-st]').forEach((tr) => tr.classList.toggle('me', tr.dataset.st === st.id));
  document.querySelectorAll('.law tr[data-acc]').forEach((tr) => tr.classList.toggle('me', !!PEN && r.hits.length > 0));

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
  });

  buildEpilogue(r);
  show('final');
  $('final').scrollTop = 0;
  const ep = $('epilogue');
  ep.classList.remove('play'); void ep.offsetWidth;
  $('againBar').classList.remove('on'); void $('againBar').offsetWidth;
  requestAnimationFrame(() => {
    ep.classList.add('play');
    // 2차 버튼이 있는 엔딩은 스크롤을 내린 뒤에 아래 버튼 바를 보여줌(겹치지 않게)
    $('againBar').classList.toggle('on', !$('epBody').querySelector('.ep-cta'));
    document.querySelectorAll('.fill').forEach((f) => { f.style.width = f.dataset.w; });
  });
}
function withJosa(w) {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  return w + (c >= 0 && c % 28 ? '과' : '와');
}
// ── 엔딩 경고 문구: 결과에 따라 달라짐 ─────────
const PERSON = /보행자|취객|오토바이|킥보드/;
const LINES = {
  sober: [['m', '맨정신으로는 무사히 도착했습니다.'], ['m', '그런데 부장님이 2차를 가자고 조르네요.<br>소주 한 병을 비웠습니다.'], ['big', '집 앞인데,<br>괜찮겠지?']],
  soberHit: [['m', '맨정신도 쉽지 않은 밤 골목 운전'], ['m', '그런데 부장님이 2차를 가자고 하네요.'], ['big', '집 앞이니까<br>괜찮겠지…?']],
  safe: [['m', '이번엔 아무도 다치지 않았습니다.'], ['m', '운이 좋았을 뿐입니다.'], ['big', '다음 한 잔에도,<br>운이 따를까요?']],
};
let hitEndingCount = 0;
function buildEpilogue(r) {
  const items = [];
  let t = 0.9;
  const push = (html, cls, gap) => { items.push(`<div class="ep-line ${cls}" style="transition-delay:${t}s;animation-delay:${t + 0.9}s">${html}</div>`); t += gap; };
  if (r.stage.id === 'sober') {
    (r.hits.length ? LINES.soberHit : LINES.sober).forEach(([k, s], i) => push(s, 'ep-' + k, 1.2));
    push('<button class="ep-cta" data-go="2">🍶 소주 한 병 마시고 운전대 잡기 →</button>', 'ep-btn', 0.8);
  } else if (!r.hits.length) {
    LINES.safe.forEach(([k, s]) => push(s, 'ep-' + k, 1.2));
  } else {
    // 술 마시고 부딪힘: "한 잔쯤이야" 마신 소주 ○○, 뉴스에선 '○○ 운전자'라고 부릅니다.
    const amount = { stop: '소주 한두 잔', revoke: '소주 한 병', drunk: '소주 두 병' }[r.stage.id];
    const called = r.stage.id === 'stop' ? '음주 운전자' : '만취 운전자';
    // 결과를 볼 때마다 다른 문구 (순서대로 돌아가며)
    const sets = [
      [['m', '"한 잔쯤이야"'], ['m', `마신 ${amount},`], ['big', `뉴스에선<br>'${called}'라고 부릅니다.`]],
      [['m', "'금방 가니까'라는 마음으로 잡은 핸들,"], ['big', '도로 위의<br>살인병기가 됩니다.']],
      [['m', '순간의 선택, 평생의 후회.'], ['m', '평범했던 누군가의 일상이'], ['big', "당신의 잘못된 선택으로<br>'지옥'이 됩니다."]],
      [['m', '대리비 몇만 원을 아끼려다'], ['m', '벌금 수천만 원,'], ['big', '되돌릴 수 없는<br>사고를 냅니다.']],
    ];
    sets[hitEndingCount++ % sets.length].forEach(([k, txt], i, a) => push(txt, 'ep-' + k, i === a.length - 1 ? 1.6 : 1.1));
  }
  $('epBody').innerHTML = items.join('');
  $('epBody').querySelectorAll('[data-go]').forEach((b) => b.onclick = () => {
    const i = +b.dataset.go; picked = i;
    if (!(mode === 'hand' && hand && hand.ready)) mode = 'key';
    startStage(i);
  });
  $('epScroll').style.transitionDelay = `${t + 0.6}s`;
  $('againBar').style.transitionDelay = `${Math.min(t, 3)}s`;
  $('epilogue').querySelector('.ep-lights').style.transitionDelay = `${Math.max(1.5, t - 1.5)}s`;
}

function resultMessage(r) {
  if (r.stage.id === 'sober') return r.hits.length ? '맨정신에도 사고는 납니다. 술을 마시면 반응은 더 늦어지고, 시야는 더 좁아집니다.' : '맨정신이면 브레이크도 핸들도 생각한 대로 움직입니다. 같은 길을 술 마신 상태로도 달려보세요.';
  if (r.blind > 0) return `눈이 감긴 사이 차는 ${Math.round(r.blind)}m를 그대로 달렸습니다. 시속 40km로도 1초에 약 11m를 갑니다.`;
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
// 효과음만 (브레이크·유리 깨짐·경고음) — 계속 깔리는 소리 없음
let muted = false;
function initAudio() {
  if (audio) { audio.resume(); return; }
  try { audio = new Sfx(); audio.setMuted(muted); } catch (e) { audio = null; }
}
$('btnMute').onclick = (e) => {
  e.stopPropagation();
  muted = !muted;
  $('btnMute').textContent = muted ? '🔇' : '🔊';
  if (audio) audio.setMuted(muted);
};
function shake() { const d = $('drive'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
function crash() { shake(); crashFx(); }
function crashFx() { flash(); if (audio) audio.crash(); if (navigator.vibrate) navigator.vibrate(200); }
function bump() { if (audio) audio.bump(); }
