// ─────────────────────────────────────────────
// 노트북 카메라 손 트래킹 (MediaPipe Hand Landmarker)
// 양손 = 두 손바닥 중심을 잇는 선의 기울기로 조향
// 한 손만 보이면 = 마지막 각도를 유지하며 천천히 풀림
// 양손 쫙 펴기 = 브레이크 / 손이 사라지면 핸들이 천천히 정중앙으로
// ─────────────────────────────────────────────
const VISION_VER = '0.10.14';
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VER}/wasm`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const EMA = 0.2;            // 좌표 떨림 줄이기 (작을수록 부드럽고 느림)
const MAX_DEG = 55;         // 이 각도에서 핸들 끝까지 (대신 가운데는 둔하고, 급하게는 못 돌림)
const RETURN_PER_SEC = 2.5; // 손이 사라졌을 때 중앙 복원 속도
const DEADZONE = 0.12;       // 약 10° 이내 기울기는 무시
const SLEW = 1.8;            // 핸들이 1초에 움직일 수 있는 최대 폭 (갑자기 확 꺾이지 않게)

// 손 21개 관절 연결선
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export class HandWheel {
  constructor(videoEl, previewCanvas) {
    this.video = videoEl;
    this.preview = previewCanvas;
    this.pctx = previewCanvas.getContext('2d');
    this.ready = false;
    this.steer = 0;          // -1(왼쪽) ~ 1(오른쪽)
    this.brake = 0;          // 0 ~ 1
    this.hands = 0;          // 감지된 손 개수
    this.status = 'none';    // 'two' | 'one' | 'none'
    this.lastSeen = 0;
    this._lastVideoTime = -1;
    this._lastNow = 0;
    this._sm = {};           // EMA로 다듬은 좌표 (왼쪽/오른쪽)
    this.neutral = 0;        // 정면 기준 각도 (준비 화면에서 잡음)
    this.rawDeg = 0;         // 보정 전 각도
    this._target = 0;
  }

  get degrees() { return Math.round(this.steer * MAX_DEG); }

  async init() {
    if (!window.isSecureContext) throw Object.assign(new Error('insecure'), { name: 'InsecureContext' });
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no media'), { name: 'NotSupportedError' });
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }, audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();

    // 1순위: 손 인식을 별도 작업 공간(Worker)에서 → 화면이 끊기지 않음
    try {
      await this._initWorker();
      this.useWorker = true;
    } catch (err) {
      console.warn('worker 손 인식 실패, 기본 방식으로 전환', err);
      await this._initMain();
    }
    this.ready = true;
  }

  _initWorker() {
    return new Promise((resolve, reject) => {
      let w;
      try { w = new Worker(new URL('./hand-worker.js?v=20261222a', import.meta.url), { type: 'module' }); }
      catch (err) { reject(err); return; }
      const timer = setTimeout(() => { w.terminate(); reject(new Error('worker timeout')); }, 20000);
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { clearTimeout(timer); this.worker = w; w.onmessage = (ev) => this._onResult(ev.data); resolve(); }
        if (m.type === 'error') { clearTimeout(timer); w.terminate(); reject(new Error(m.message)); }
      };
      w.onerror = (err) => { clearTimeout(timer); w.terminate(); reject(err); };
      w.postMessage({ type: 'init' });
    });
  }

  async _initMain() {
    let vision;
    try {
      vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VER}/vision_bundle.mjs`);
    } catch (e) { throw Object.assign(e, { name: 'ModelLoadError' }); }
    const { FilesetResolver, HandLandmarker } = vision;
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try {
      const fileset = await FilesetResolver.forVisionTasks(WASM);
      try { this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
      catch (e) { this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
    } catch (e) { throw Object.assign(e, { name: 'ModelLoadError' }); }
  }

  _onResult(m) {
    this._busy = false;
    if (m.type !== 'result') return;
    this._lms = m.landmarks;
    this._draw(this._lms);
    this._read(this._lms, performance.now());
  }

  update(now) {
    const dt = this._lastNow ? Math.min(0.1, (now - this._lastNow) / 1000) : 0.016;
    this._lastNow = now;
    if (!this.ready || this.video.readyState < 2) return;

    // 같은 카메라 프레임이면 새로 읽지 않고 복원만 처리
    // 손 인식은 초당 최대 약 25번만 (매 화면마다 하면 무거움)
    if (this.video.currentTime !== this._lastVideoTime && now - (this._lastDetect || 0) > 38) {
      if (this.useWorker) {
        // 작은 크기로 잘라 Worker에 넘기고, 결과는 _onResult에서 받음 (기다리지 않음)
        if (this._busy && now - this._lastDetect > 1000) this._busy = false; // 응답이 없으면 다시 시도
        if (!this._busy) {
          this._busy = true;
          this._lastDetect = now;
          this._lastVideoTime = this.video.currentTime;
          createImageBitmap(this.video, { resizeWidth: 320, resizeHeight: 240 })
            .then((bitmap) => this.worker.postMessage({ type: 'frame', bitmap, t: now }, [bitmap]))
            .catch(() => { this._busy = false; });
        }
      } else {
        this._lastDetect = now;
        this._lastVideoTime = this.video.currentTime;
        const res = this.landmarker.detectForVideo(this.video, now);
        this._lms = res.landmarks || [];
        this._draw(this._lms);
        this._read(this._lms, now);
      }
    }

    if (this.hands === 0) {
      // 손을 놓으면 실제 핸들처럼 서서히 정중앙으로
      this._target *= Math.exp(-RETURN_PER_SEC * dt);
      this.brake = 0;
    } else if (this.hands === 1) {
      // 한 손만 보이면 마지막 각도를 유지하며 천천히 풀림 (갑자기 튀지 않게)
      this._target *= Math.exp(-0.8 * dt);
      this.brake = 0;
    }
    // 핸들은 정해진 속도 이상으로 돌아가지 않음
    const d = this._target - this.steer;
    this.steer += Math.sign(d) * Math.min(Math.abs(d), SLEW * dt);
    if (Math.abs(this.steer) < 0.005 && this._target === 0) this.steer = 0;
  }

  _read(lms, now) {
    this.hands = lms.length;
    this.status = lms.length >= 2 ? 'two' : lms.length === 1 ? 'one' : 'none';
    if (!lms.length) { this._sm = {}; return; }
    this.lastSeen = now;

    // 화면은 거울처럼 보이므로 x를 뒤집어 계산
    const P = (h, i) => ({ x: 1 - h[i].x, y: h[i].y });
    const hands = lms.map((h) => ({
      palm: P(h, 9), wrist: P(h, 0), open: openness(h),
    })).sort((a, b) => a.palm.x - b.palm.x);

    if (hands.length < 2) return; // 한 손일 땐 update()에서 마지막 각도를 유지
    const [L, R] = hands;
    const l = this._ema('L', L.palm), r = this._ema('R', R.palm);
    // 오른손이 내려가면 오른쪽으로 회전. 두 손 순서가 뒤바뀌어도 ±90° 안으로 접어서 튀지 않게
    let ang = Math.atan2(r.y - l.y, r.x - l.x) * 180 / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    this.rawDeg = ang;
    let target = clamp((ang - this.neutral) / MAX_DEG, -1, 1);
    // 가운데 부근은 둔하게, 크게 돌릴수록 확실하게
    target = Math.abs(target) < DEADZONE ? 0 : Math.sign(target) * Math.pow((Math.abs(target) - DEADZONE) / (1 - DEADZONE), 1.25);
    this._target = target;
    const open = (L.open + R.open) / 2;
    this.brake = clamp((open - 0.55) / 0.25, 0, 1);
  }

  // 지금 손 기울기를 '정면'으로 삼음
  calibrate() { this.neutral = clamp(this.rawDeg, -25, 25); }

  _ema(key, p) {
    const s = this._sm[key];
    if (!s) { this._sm[key] = { x: p.x, y: p.y }; return this._sm[key]; }
    s.x += (p.x - s.x) * EMA;
    s.y += (p.y - s.y) * EMA;
    return s;
  }

  _draw(lms) {
    const c = this.preview, ctx = this.pctx;
    const w = c.width, h = c.height;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w, 0); ctx.scale(-1, 1);
    ctx.globalAlpha = 0.8;
    ctx.drawImage(this.video, 0, 0, w, h);
    ctx.globalAlpha = 1;
    const lw = Math.max(1.5, w / 160);
    lms.forEach((hand) => {
      ctx.strokeStyle = 'rgba(255,211,77,.9)'; ctx.lineWidth = lw;
      ctx.beginPath();
      CONNECTIONS.forEach(([a, b]) => {
        ctx.moveTo(hand[a].x * w, hand[a].y * h);
        ctx.lineTo(hand[b].x * w, hand[b].y * h);
      });
      ctx.stroke();
      hand.forEach((p, i) => {
        ctx.fillStyle = i === 0 || i === 9 ? '#ff4b3e' : '#fff';
        ctx.beginPath(); ctx.arc(p.x * w, p.y * h, lw * 1.3, 0, Math.PI * 2); ctx.fill();
      });
    });
    ctx.restore();
  }
}

// 카메라 오류를 사람이 읽을 안내문으로
export function cameraErrorMessage(e) {
  switch (e && e.name) {
    case 'InsecureContext': return '카메라는 https 주소에서만 켜져요. 키보드·터치로 진행해 주세요';
    case 'NotAllowedError':
    case 'SecurityError': return '카메라 권한이 거부됐어요. 주소창의 카메라 아이콘에서 허용해 주세요';
    case 'NotFoundError':
    case 'OverconstrainedError': return '연결된 카메라를 찾지 못했어요';
    case 'NotReadableError': return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요';
    case 'NotSupportedError': return '이 브라우저는 카메라를 지원하지 않아요';
    case 'ModelLoadError': return '손 인식 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요';
    default: return '카메라를 켤 수 없어요. 키보드·터치로 진행해 주세요';
  }
}

// 손가락을 얼마나 폈는지 (0=주먹, 1=쫙 편 손)
function openness(h) {
  const d = (a, b) => Math.hypot(h[a].x - h[b].x, h[a].y - h[b].y);
  const palm = d(0, 9) || 0.0001;
  const tips = [8, 12, 16, 20].map((t) => d(0, t) / palm);
  const avg = tips.reduce((a, b) => a + b, 0) / tips.length; // 주먹≈1.0, 편 손≈1.9
  return clamp((avg - 1.0) / 0.9, 0, 1);
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
