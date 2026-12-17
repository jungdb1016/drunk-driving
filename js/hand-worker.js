// ─────────────────────────────────────────────
// 손 인식 전용 작업 공간 (Web Worker)
// 무거운 손 인식을 화면 그리기와 분리해, 주행 화면이 끊기지 않게 함
// ─────────────────────────────────────────────
const VISION_VER = '0.10.14';
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VER}/wasm`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let landmarker = null;

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const { FilesetResolver, HandLandmarker } = await import(
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VER}/vision_bundle.mjs`
      );
      const fileset = await FilesetResolver.forVisionTasks(WASM);
      const opts = (delegate) => ({
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      // 3D 화면과 그래픽카드를 다투지 않도록 CPU로 (별도 작업 공간이라 화면은 끊기지 않음)
      try { landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
      catch (err) { landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err && err.message || err) });
    }
    return;
  }
  if (m.type === 'frame') {
    let landmarks = [];
    try {
      if (landmarker) landmarks = landmarker.detectForVideo(m.bitmap, m.t).landmarks || [];
    } catch (err) { /* 한 프레임 실패는 건너뜀 */ }
    m.bitmap.close();
    self.postMessage({ type: 'result', landmarks, t: m.t });
  }
};
