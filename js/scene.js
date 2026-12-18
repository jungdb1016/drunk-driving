// ─────────────────────────────────────────────
// 서울 먹자골목 야간 장면 (Three.js)
// 큰길 → 우회전 → 사람 붐비는 먹자골목 → 좌회전 → 신호등 있는 큰길
// 도로 좌표(s, lane)는 data.js의 toWorld()로 월드 좌표로 바뀜
// ─────────────────────────────────────────────
import * as THREE from 'three';
import { SEGMENTS, SEG, HAZARDS, SIGNAL, ALLEYS, COURSE_LENGTH, frame, toWorld, straightExt } from './data.js?v=20261218e';

const END = SEG.main2.s1;
const SIGNS = [
  ['삼겹살', '#c8102e'], ['치킨·호프', '#f2a900'], ['노래연습장', '#7a1fd6'], ['24시 해장국', '#0a7d3b'],
  ['포장마차', '#e0218a'], ['곱창·막창', '#d4380d'], ['생맥주', '#1d4ed8'], ['닭갈비', '#b91c1c'],
  ['횟집', '#0e7490'], ['족발·보쌈', '#9a3412'], ['소주방', '#be123c'], ['PC방', '#2563eb'],
  ['이자카야', '#7c2d12'], ['감자탕', '#a16207'], ['노래방', '#c026d3'], ['편의점', '#15803d'],
];

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.quality = Math.min(window.devicePixelRatio || 1, 1.25); // 느리면 자동으로 낮춤
    // 그래픽카드가 화면을 잠깐 놓쳐도(컨텍스트 손실) 멈추지 않고 복구되게
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }, false);
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.resize(); }, false);
    this.renderer.setPixelRatio(this.quality);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = makeSky();
    this.scene.fog = new THREE.FogExp2(0x0d0c16, 0.016);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
    this.scene.add(this.camera);

    this.glowTex = makeGlowTexture();
    this.blinkers = [];
    this.glares = [];
    seed = 11;
    this._prepMaterials();
    this._buildRoad();
    this._buildBuildings();
    this._buildCrowd();
    this._buildSignal();
    this._buildHazards();
    this._buildGoggle();
    this.resize();
  }

  // 음주체험 고글처럼: 렌즈 왜곡 + 상이 옆으로 밀림(프리즘) + 겹침 + 색 번짐 + 일렁임
  _buildGoggle() {
    // 장면 → rt(장면) → [고글 효과 + 흐림 + 잔상] → out[0/1] 번갈아 → 화면
    // 흐림·잔상을 그래픽카드 안에서 처리 (CSS 필터·캔버스 복사보다 훨씬 가벼움)
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
    this.outs = [new THREE.WebGLRenderTarget(4, 4, opt), new THREE.WebGLRenderTarget(4, 4, opt)];
    this.outIdx = 0;
    this.postScene = new THREE.Scene();
    this.copyScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.goggle = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture }, tPrev: { value: null },
        uDistort: { value: 0 }, uChroma: { value: 0 }, uWarp: { value: 0 },
        uShift: { value: new THREE.Vector2() }, uDouble: { value: 0 }, uDoubleAmt: { value: 0 },
        uTime: { value: 0 }, uAspect: { value: 1 }, uBlur: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
        uDim: { value: 0 }, uTrail: { value: 0 },
      },
      vertexShader: vs,
      fragmentShader: `
        uniform sampler2D tDiffuse, tPrev;
        uniform float uDistort, uChroma, uWarp, uDouble, uDoubleAmt, uTime, uAspect, uBlur, uDim, uTrail;
        uniform vec2 uShift, uRes;
        varying vec2 vUv;
        vec3 samp(vec2 uv) {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec3(0.0);
          return texture2D(tDiffuse, uv).rgb;
        }
        void main() {
          vec2 c = vUv - 0.5;
          c.x *= uAspect;
          float r2 = dot(c, c);
          c *= (1.0 + uDistort * r2) / (1.0 + uDistort * 0.25);   // 볼록렌즈 왜곡
          c.x /= uAspect;
          vec2 uv = 0.5 + c;
          uv.x += uWarp * 0.006 * sin(uv.y * 7.0 + uTime * 1.3); // 일렁임
          uv.y += uWarp * 0.005 * sin(uv.x * 6.0 + uTime * 0.9);
          uv += uShift;                                           // 프리즘 밀림
          vec2 ca = (uv - 0.5) * uChroma;
          vec3 col = vec3(samp(uv + ca).r, samp(uv).g, samp(uv - ca).b);
          // 흐림: 주변 6점 평균
          if (uBlur > 0.01) {
            vec2 px = uBlur / uRes;
            vec3 acc = col;
            for (int i = 0; i < 6; i++) {
              float a = float(i) * 1.0472 + 0.5;
              acc += samp(uv + vec2(cos(a), sin(a)) * px);
            }
            col = acc / 7.0;
          }
          // 겹쳐 보임
          if (uDoubleAmt > 0.0) {
            vec3 col2 = samp(uv + vec2(uDouble, uDouble * 0.15));
            col = mix(col, max(col, col2), uDoubleAmt);
          }
          col *= 1.0 - uDim;
          // 잔상: 이전 화면의 밝은 부분이 꼬리처럼 남음
          if (uTrail > 0.0) {
            vec3 prev = texture2D(tPrev, vUv).rgb;
            col = mix(col, max(col, prev * uTrail), 0.75);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.copyMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: vs,
      fragmentShader: `
        uniform sampler2D tDiffuse; varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    this.copyMat.toneMapped = true;
    const geo = new THREE.PlaneGeometry(2, 2);
    const q1 = new THREE.Mesh(geo, this.goggle); q1.frustumCulled = false; this.postScene.add(q1);
    const q2 = new THREE.Mesh(geo, this.copyMat); q2.frustumCulled = false; this.copyScene.add(q2);
  }

  // 화면 흐림 정도(px)를 바깥에서 지정
  setBlur(px) { this.goggle.uniforms.uBlur.value = px; }

  // 프레임이 느리면 해상도를 낮춤
  adapt(fps) {
    if (fps < 40 && this.quality > 0.7) {
      this.quality = Math.max(0.7, this.quality - 0.2);
      this.renderer.setPixelRatio(this.quality);
      this.resize();
    }
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.rt) {
      const pr = this.renderer.getPixelRatio();
      const W = Math.round(w * pr), H = Math.round(h * pr);
      this.rt.setSize(W, H); this.outs.forEach((o) => o.setSize(W, H));
      this.goggle.uniforms.uAspect.value = w / h;
      this.goggle.uniforms.uRes.value.set(W, H);
    }
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 80 : 62;
    this.camera.updateProjectionMatrix();
  }

  _prepMaterials() {
    this.facades = Array.from({ length: 7 }, (_, i) => {
      const t = new THREE.CanvasTexture(makeFacade(i)); t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    });
    this.signTex = SIGNS.map(([txt, col]) => {
      const h = new THREE.CanvasTexture(makeSign(txt, col, false)); h.colorSpace = THREE.SRGBColorSpace;
      const v = new THREE.CanvasTexture(makeSign(txt, col, true)); v.colorSpace = THREE.SRGBColorSpace;
      return { h, v, col };
    });
    this.sideMat = new THREE.MeshStandardMaterial({ color: 0x1a1a20, roughness: 0.9 });
    this.si = 0;
  }

  _buildRoad() {
    const S = this.scene;
    S.add(new THREE.HemisphereLight(0x3a3550, 0x14100c, 0.9));
    // 전조등
    this.headTarget = new THREE.Object3D();
    this.headTarget.position.set(0, -1.2, -30);
    this.camera.add(this.headTarget);
    [-0.7, 0.7].forEach((x) => {
      const l = new THREE.SpotLight(0xfff1d6, 55, 70, 0.45, 0.5, 1.4);
      l.position.set(x, -0.5, 0.5); l.target = this.headTarget;
      this.camera.add(l);
    });
    // 바닥 전체 (틈 메우기)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0x141316, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(60, -0.03, -150);
    S.add(ground);

    const tex = (c, rep) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; };
    const asphalt = tex(makeAsphalt());
    const paving = tex(makePaving());
    const S0 = -40, S1 = END + 40;
    const H = (F) => F.half, nH = (F) => -F.half;
    S.add(new THREE.Mesh(ribbon(nH, H, S0, S1, 0.5, 0, 6), new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.75, metalness: 0.1 })));
    const walkMat = new THREE.MeshStandardMaterial({ map: paving, roughness: 0.9, color: 0x9a9a9a });
    S.add(new THREE.Mesh(ribbon(H, (F) => F.half + F.walk + 0.5, S0, S1, 0.5, 0.15, 3), walkMat));
    S.add(new THREE.Mesh(ribbon((F) => -F.half - F.walk - 0.5, nH, S0, S1, 0.5, 0.15, 3), walkMat));
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x8c8c8c, roughness: 0.6 });
    S.add(new THREE.Mesh(ribbon((F) => F.half - 0.02, (F) => F.half + 0.18, S0, S1, 0.5, 0.16), curbMat));
    S.add(new THREE.Mesh(ribbon((F) => -F.half - 0.18, (F) => -F.half + 0.02, S0, S1, 0.5, 0.16), curbMat));
    const yellow = new THREE.MeshStandardMaterial({ color: 0xe0a400, roughness: 0.5, emissive: 0x3a2800, emissiveIntensity: 0.3 });
    const white = new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.5, emissive: 0x222222, emissiveIntensity: 0.3 });
    S.add(new THREE.Mesh(ribbon(-0.22, -0.1, S0, S1, 0.5, 0.01), yellow));
    S.add(new THREE.Mesh(ribbon(0.1, 0.22, S0, S1, 0.5, 0.01), yellow));
    S.add(new THREE.Mesh(ribbon(0.25, H, SIGNAL.stop - 0.25, SIGNAL.stop + 0.25, 0.5, 0.012), white));
    for (let l = -3.1; l < 3.2; l += 1.0) S.add(new THREE.Mesh(ribbon(l, l + 0.5, SIGNAL.cross[0], SIGNAL.cross[1], 4, 0.012), white));

    // 가로등 (직선 구간 양쪽)
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.7 });
    const poolMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0xffc27a, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
    SEGMENTS.filter((g) => g.type === 'straight').forEach((g) => {
      for (let s = g.s0 + 8; s < g.s1 - 6; s += 30) {
        [1, -1].forEach((side, k) => {
          const ss = s + k * 15;
          if (ss > g.s1 - 4) return;
          const p = toWorld(ss, side * (g.half + 0.6));
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 7, 6), poleMat);
          pole.position.set(p.x, 3.5, p.z);
          const q = toWorld(ss, side * (g.half - 0.6));
          const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false }));
          lamp.position.set(q.x, 6.9, q.z); lamp.scale.set(2, 2, 1);
          this.glares.push({ sprite: lamp, base: 2 });
          const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), poolMat);
          pool.rotation.x = -Math.PI / 2; pool.position.set(q.x, 0.03, q.z);
          S.add(pole, lamp, pool);
        });
      }
    });
  }

  // 건물 한 채: 도로 좌표 기준 (s 중앙, 옆면 시작 lane, 폭 w, 높이 h)
  _building(pos, th, side, w, h, d, opts = {}) {
    const S = this.scene;
    const fm = new THREE.MeshBasicMaterial({ map: this.facades[Math.floor(rnd() * this.facades.length)].clone(), color: 0x9a9a9a });
    fm.map.repeat.set(w / 10, h / 20); fm.map.needsUpdate = true;
    const mats = Array(6).fill(this.sideMat);
    if (opts.allFaces) mats.fill(fm); else mats[opts.face ?? (side > 0 ? 1 : 0)] = fm;
    const b = new THREE.Mesh(new THREE.BoxGeometry(opts.lat ?? d, h, opts.lat ? d : w), mats);
    b.position.set(pos.x, h / 2, pos.z); b.rotation.y = -th;
    S.add(b);
  }

  _buildBuildings() {
    const S = this.scene;
    const straight = SEGMENTS.filter((g) => g.type === 'straight');
    straight.forEach((g, gi) => {
      [1, -1].forEach((side) => {
        // 회전의 바깥쪽 벽(직진 연장) — 먹자골목 진입 우회전의 바깥은 큰길 왼쪽
        const next = SEGMENTS[SEGMENTS.indexOf(g) + 1];
        const outer = next && next.type === 'arc' && side === -next.dir;
        const nextStraight = next && SEGMENTS[SEGMENTS.indexOf(g) + 2];
        let sEnd = g.s1;
        if (outer && nextStraight) sEnd = g.s1 + next.R + nextStraight.half + nextStraight.walk;
        else if (next && next.type === 'arc') sEnd = g.s1 - 2;
        let s = g.s0 - (gi === 0 ? 40 : -2);
        if (gi > 0) {
          // 이전 회전의 바깥쪽이면 시작을 조금 뒤로
          const prev = SEGMENTS[SEGMENTS.indexOf(g) - 1];
          if (prev.type === 'arc' && side === -prev.dir) s = g.s0 - 1;
          else s = g.s0 + 2;
        }
        while (s < sEnd - 3) {
          const w = Math.min(7 + rnd() * 8, sEnd - s);
          const inAlley = ALLEYS.some(([a, b, sd]) => sd === side && s + w > a && s < b);
          if (inAlley) { s += 3; continue; }
          const h = 8 + rnd() * 16, d = 12, mid = s + w / 2;
          const lane = side * (g.half + g.walk + d / 2);
          const pos = mid <= g.s1 ? toWorld(mid, lane) : straightExt(g, mid, lane);
          this._building(pos, pos.th, side, w, h, d);
          // 간판
          const fl = side * (g.half + g.walk - 0.05);
          const fp = mid <= g.s1 ? toWorld(mid, fl) : straightExt(g, mid, fl);
          const st = this.signTex[this.si++ % this.signTex.length];
          const hs = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w - 1, 6), 1.1), new THREE.MeshBasicMaterial({ map: st.h }));
          hs.position.set(fp.x, 3.4, fp.z); hs.rotation.y = -fp.th - side * Math.PI / 2;
          S.add(hs);
          if (rnd() > 0.3 && h > 9) {
            const vt = this.signTex[this.si++ % this.signTex.length];
            const vl = side * (g.half + g.walk - 0.75);
            const vp = s + 1.2 <= g.s1 ? toWorld(s + 1.2, vl) : straightExt(g, s + 1.2, vl);
            const vs = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3.4), new THREE.MeshBasicMaterial({ map: vt.v, side: THREE.DoubleSide }));
            vs.position.set(vp.x, 6.5 + rnd() * 2, vp.z); vs.rotation.y = -vp.th;
            const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: vt.col, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55, transparent: true }));
            gl.position.copy(vs.position); gl.scale.set(3, 5, 1);
            this.glares.push({ sprite: gl, base: 3, sy: 5 / 3 });
            S.add(vs, gl);
          }
          const sl = side * (g.half + g.walk - 1.4);
          const sp = mid <= g.s1 ? toWorld(mid, sl) : straightExt(g, mid, sl);
          const spill = new THREE.Mesh(new THREE.PlaneGeometry(3.2, w * 0.9), new THREE.MeshBasicMaterial({ map: this.glowTex, color: st.col, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
          spill.rotation.order = 'YXZ'; spill.rotation.y = -sp.th; spill.rotation.x = -Math.PI / 2;
          spill.position.set(sp.x, 0.17, sp.z);
          S.add(spill);
          s += w + 0.3;
        }
      });
    });

    // 회전 구간: 정면 T자 벽 + 안쪽 모서리 건물
    SEGMENTS.forEach((g, i) => {
      if (g.type !== 'arc') return;
      const a = SEGMENTS[i - 1], b = SEGMENTS[i + 1];
      const ahead = g.R + b.half + b.walk;
      const d = 12;
      // 정면 벽: 들어오는 길을 곧게 연장한 끝
      const latFrom = -g.dir * (a.half + a.walk + 14);
      const latTo = g.dir * (g.R + b.half + 30);
      const latMid = (latFrom + latTo) / 2, latW = Math.abs(latTo - latFrom);
      const wp = straightExt(a, a.s1 + ahead + d / 2, latMid);
      this._building(wp, wp.th, 0, latW, 22, d, { lat: latW, face: 4 });
      // 정면 벽 1층 간판 몇 개
      for (let k = 0; k < 4; k++) {
        const st = this.signTex[this.si++ % this.signTex.length];
        const lp = straightExt(a, a.s1 + ahead - 0.05, g.dir * (2 + k * 7) - g.dir * 6);
        const hs = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.1), new THREE.MeshBasicMaterial({ map: st.h }));
        hs.position.set(lp.x, 3.4, lp.z); hs.rotation.y = -lp.th;
        S.add(hs);
      }
      // 안쪽 모서리 건물
      const cp = straightExt(a, a.s1, g.dir * g.R);
      const inner = g.R - Math.max(a.half + a.walk, b.half + b.walk);
      const half = inner / Math.SQRT2 + 1.5;
      this._building({ x: cp.x, z: cp.z }, cp.th, 0, half * 2, 14, half * 2, { allFaces: true });
    });
  }

  // 사람들: 먹자골목엔 빽빽하게, 가게 앞엔 무리 지어 서서 비틀거림
  _buildCrowd() {
    const S = this.scene;
    const spots = [];
    const add = (s, lane, sway, v = 0) => spots.push({ s, lane, sway, v, ph: rnd() * 6 });
    const A = SEG.alley, T1 = SEG.turnR, T2 = SEG.turnL;
    // 먹자골목: 양쪽 인도에 무리
    for (let s = A.s0 - 4; s < A.s1 + 4; s += 1.5 + rnd() * 1.5) {
      [1, -1].forEach((side) => {
        if (rnd() < 0.15) return;
        const n = 1 + Math.floor(rnd() * 4);
        for (let k = 0; k < n; k++) add(s + rnd() * 1.6, side * (A.half + 0.35 + rnd() * (A.walk - 0.6)), rnd() < 0.55);
      });
    }
    // 회전 모서리 바깥쪽: 술집에서 쏟아져 나온 무리 (차도 가장자리까지)
    [T1, T2].forEach((g) => {
      for (let k = 0; k < 14; k++) add(g.s0 + rnd() * g.len, -g.dir * (3.6 + rnd() * 2.6), rnd() < 0.7);
      for (let k = 0; k < 8; k++) add(g.s0 - 6 + rnd() * 6, -g.dir * (3.8 + rnd() * 2.6), true);
    });
    // 큰길: 드문드문 걷는 사람
    [SEG.main, SEG.main2].forEach((g) => {
      for (let k = 0; k < 18; k++) { const side = rnd() > 0.5 ? 1 : -1; add(g.s0 + rnd() * g.len, side * (g.half + 0.8 + rnd() * 2.4), false, (rnd() - 0.5) * 2.4); }
    });
    this.crowd = spots;
    const bodyGeo = new THREE.CylinderGeometry(0.22, 0.18, 1.5, 7); bodyGeo.translate(0, 0.9, 0);
    const headGeo = new THREE.SphereGeometry(0.13, 8, 6); headGeo.translate(0, 1.82, 0);
    this.people = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), spots.length);
    this.heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0x6b5244, roughness: 0.8 }), spots.length);
    const cols = [0x1d2129, 0x3b2f2a, 0x2a3346, 0x4a4a4a, 0x5b1e24, 0x1f3b2c, 0x777066, 0x8a8f99, 0x2f2f3a];
    const c = new THREE.Color();
    spots.forEach((_, i) => this.people.setColorAt(i, c.setHex(cols[i % cols.length])));
    S.add(this.people, this.heads);
    this._placeCrowd(0);

    // 먹자골목 인도의 야외 테이블·의자 + 포장마차 천막
    const tables = [], stools = [];
    for (let s = A.s0 + 4; s < A.s1 - 2; s += 7 + rnd() * 5) {
      const side = rnd() > 0.5 ? 1 : -1;
      const lane = side * (A.half + A.walk - 1.0);
      tables.push([s, lane]);
      [[0.7, 0], [-0.7, 0], [0, 0.6]].forEach(([ds, dl]) => stools.push([s + ds, lane + dl]));
    }
    const tm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.7, 0.8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xc4302b, roughness: 0.6 }), tables.length);
    const sm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.2, 0.42, 8).translate(0, 0.36, 0), new THREE.MeshStandardMaterial({ color: 0x2a5fc9, roughness: 0.6 }), stools.length);
    const m = new THREE.Matrix4();
    tables.forEach(([s, l], i) => { const p = toWorld(s, l); m.makeRotationY(-p.th).setPosition(p.x, 0.15, p.z); tm.setMatrixAt(i, m); });
    stools.forEach(([s, l], i) => { const p = toWorld(s, l); m.makeTranslation(p.x, 0.15, p.z); sm.setMatrixAt(i, m); });
    S.add(tm, sm);
    [A.s0 + 22, A.s0 + 54].forEach((s, k) => {
      const side = k ? -1 : 1;
      const p = toWorld(s, side * (A.half + A.walk - 1.1));
      const tent = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.3, 4).translate(0, 1.3, 0), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.75 }));
      tent.position.set(p.x, 0.15, p.z); tent.rotation.y = -p.th;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff8a2a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6, transparent: true }));
      glow.position.set(p.x, 1.6, p.z); glow.scale.set(6, 4, 1);
      this.glares.push({ sprite: glow, base: 6, sy: 4 / 6 });
      S.add(tent, glow);
    });
  }

  _placeCrowd(t) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    this.crowd.forEach((p, i) => {
      const w = toWorld(p.s, p.lane);
      e.set(0, -w.th + p.ph, p.sway ? Math.sin(t * 1.3 + p.ph) * 0.12 : 0);
      q.setFromEuler(e);
      m.compose(v.set(w.x, 0.15, w.z), q, one);
      this.people.setMatrixAt(i, m); this.heads.setMatrixAt(i, m);
    });
    this.people.instanceMatrix.needsUpdate = true; this.heads.instanceMatrix.needsUpdate = true;
  }

  _buildSignal() {
    const S = this.scene;
    const s = SIGNAL.head;
    const F = frame(s);
    const P = (lane, y) => { const p = toWorld(s, lane); return new THREE.Vector3(p.x, y, p.z); };
    const mat = new THREE.MeshStandardMaterial({ color: 0x2d2d2d, roughness: 0.6 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 6, 8), mat); pole.position.copy(P(F.half + 0.5, 3));
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 0.14), mat); arm.position.copy(P(F.half - 1.2, 5.8)); arm.rotation.y = -F.th;
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.5, 0.3), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    head.position.copy(P(F.half - 2.1, 5.55)); head.rotation.y = -F.th;
    S.add(pole, arm, head);
    const colors = { red: 0xff2a1a, yellow: 0xffb000, left: 0x22dd66, green: 0x22dd66 };
    this.lamps = {};
    ['red', 'yellow', 'left', 'green'].forEach((k, i) => {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      const lp = toWorld(s - 0.17, F.half - 2.75 + i * 0.42);
      lamp.position.set(lp.x, 5.55, lp.z); lamp.rotation.y = -F.th;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: colors[k], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      glow.position.copy(lamp.position); glow.scale.set(2.6, 2.6, 1);
      this.glares.push({ sprite: glow, base: 2.6 });
      S.add(lamp, glow);
      this.lamps[k] = { lamp, glow, on: colors[k] };
    });
    this.setSignal('green');
  }

  setSignal(state) {
    this.signalState = state;
    Object.entries(this.lamps).forEach(([k, o]) => {
      const on = k === state;
      o.lamp.material.color.setHex(on ? o.on : 0x222222);
      o.glow.material.opacity = on ? 0.9 : 0;
    });
  }

  _buildHazards() {
    this.hazards = HAZARDS.map((h, i) => {
      const g = new THREE.Group();
      if (h.type === 'taxi') buildCar(g, this, { hazardLights: true, color: 0xd98a1c, taxi: true });
      if (h.type === 'double') buildCar(g, this, { color: 0x15171c, dark: true });
      if (h.type === 'oncoming') buildCar(g, this, { headlights: true, color: 0x2a2e36 });
      if (h.type === 'moto') (h.kick ? buildKick : buildMoto)(g, this);
      if (h.type === 'crosser') buildPerson(g, [0x2a2f3a, 0x5b2a2a, 0x3d3d3d][i % 3]);
      if (h.type === 'drunkped') buildPerson(g, [0x262a33, 0x6b6f78, 0x3a2a2a][i % 3]);
      this.scene.add(g);
      return { ...h, group: g };
    });
    this.resetHazards();
  }

  resetHazards() {
    this.setSignal('green');
    this.hazards.forEach((h) => {
      h.curS = h.s; h.curLane = h.lane; h.active = false; h.hit = false; h.seenAt = null; h.reactedAt = null; h.t = 0; h.face = 0;
      h.group.visible = true; h.group.rotation.set(0, 0, 0);
      this._place(h);
    });
  }

  _place(h) {
    const p = toWorld(h.curS, h.curLane);
    h.group.position.x = p.x; h.group.position.z = p.z;
    h.group.rotation.y = -p.th + (h.face || 0);
  }

  updateHazards(playerS, dt, signalRedFor, t) {
    const toward = (h, k) => {
      const d = h.moveTo - h.curLane;
      if (Math.abs(d) < 0.01) return false;
      h.curLane += Math.sign(d) * Math.min(Math.abs(d), h.speed * dt * k);
      return true;
    };
    this.hazards.forEach((h) => {
      const dist = h.curS - playerS;
      h.t += dt;
      if (h.type === 'moto') {
        if (!h.active && dist < h.trigger) h.active = true;
        if (h.active) toward(h, 1);
        h.face = Math.sign(h.moveTo - h.lane) < 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      if (h.type === 'oncoming') {
        if (!h.active && dist < (h.trigger || 120)) h.active = true;
        if (h.active) h.curS -= h.speed * dt;
      }
      if (h.type === 'crosser') {
        h.face = Math.PI / 2;
        const walking = signalRedFor > h.wait && toward(h, 1);
        bob(h.group, h.t, walking);
      }
      if (h.type === 'drunkped') {
        if (!h.active && dist < h.trigger) h.active = true;
        if (h.active) toward(h, 0.6 + 0.6 * Math.sin(h.t * 3));
        h.group.rotation.z = Math.sin(h.t * 1.7) * 0.18;
        h.face = Math.sign(h.moveTo - h.lane) * Math.PI / 2 + Math.sin(h.t * 0.9) * 0.6;
      }
      this._place(h);
    });
    this._placeCrowd(t);
  }

  // psi: 도로 방향 대비 차의 방향(rad)
  updateCamera(s, lane, psi, fx, t, steer) {
    const cam = this.camera;
    const p = toWorld(s, lane);
    cam.position.set(p.x, 1.22, p.z);
    // 회전할 때는 가려는 쪽을 살짝 미리 봄
    const ahead = frame(s + 7);
    const th = p.th * 0.45 + ahead.th * 0.55 + psi + steer * 0.08;
    cam.lookAt(p.x + Math.sin(th) * 20, 1.1, p.z - Math.cos(th) * 20);
    const a = fx.sway;
    if (a > 0) {
      cam.rotateZ((Math.sin(t * 0.7) * 0.6 + Math.sin(t * 1.9 + 1) * 0.4) * 0.03 * a);
      cam.rotateY((Math.sin(t * 0.5 + 2) * 0.7 + Math.sin(t * 1.3) * 0.3) * 0.025 * a);
      cam.rotateX(Math.sin(t * 0.9 + 0.5) * 0.012 * a);
    }
  }

  updateFx(fx, t) {
    const k = 1 + (fx.glare - 1) * 0.6;
    this.glares.forEach((g) => g.sprite.scale.set(g.base * k, g.base * k * (g.sy || 1), 1));
    this.blinkers.forEach((b) => { b.material.opacity = Math.floor(t * 1.6) % 2 === 0 ? 1 : 0.05; });
    const u = this.goggle.uniforms;
    u.uTime.value = t;
    u.uDistort.value = fx.distort || 0;
    u.uChroma.value = fx.chroma || 0;
    u.uWarp.value = fx.warp || 0;
    // 프리즘 밀림: 한쪽으로 치우친 채 천천히 오감
    const p = fx.prism || 0;
    u.uShift.value.set(p * (0.6 + 0.4 * Math.sin(t * 0.27)), p * 0.25 * Math.sin(t * 0.19 + 1));
    // 겹침 간격(px → 화면 비율), 천천히 벌어졌다 좁혀짐
    const w = this.canvas.clientWidth || window.innerWidth;
    u.uDouble.value = (fx.double || 0) / w * (0.6 + 0.4 * Math.sin(t * 0.6));
    u.uDoubleAmt.value = fx.doubleOpacity || 0;
    u.uDim.value = fx.dim || 0;
    u.uTrail.value = fx.trail || 0;
  }

  render() {
    if (this.lost) return;
    const R = this.renderer;
    R.setRenderTarget(this.rt);
    R.render(this.scene, this.camera);
    const cur = this.outs[this.outIdx], prev = this.outs[1 - this.outIdx];
    this.goggle.uniforms.tPrev.value = prev.texture;
    R.setRenderTarget(cur);
    R.render(this.postScene, this.postCam);
    R.setRenderTarget(null);
    this.copyMat.uniforms.tDiffuse.value = cur.texture;
    R.render(this.copyScene, this.postCam);
    this.outIdx = 1 - this.outIdx;
  }
}

// ── 지오메트리 도우미 ─────────────────────────
// 도로를 따라가는 띠. l0, l1은 숫자 또는 frame을 받는 함수
function ribbon(l0, l1, s0, s1, step, y, vScale = 0) {
  const L0 = typeof l0 === 'function' ? l0 : () => l0;
  const L1 = typeof l1 === 'function' ? l1 : () => l1;
  const n = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const st = (s1 - s0) / (n - 1);
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
  for (let i = 0; i < n; i++) {
    const s = s0 + i * st, F = frame(s);
    const a = L0(F), b = L1(F), c = Math.cos(F.th), d = Math.sin(F.th);
    pos.set([F.x + c * a, y, F.z + d * a, F.x + c * b, y, F.z + d * b], i * 6);
    const v = vScale ? s / vScale : 0;
    uv.set([vScale ? a / vScale : 0, v, vScale ? b / vScale : 1, v], i * 4);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function bob(g, t, walking) { g.position.y = walking ? Math.abs(Math.sin(t * 6)) * 0.04 : 0; }

function buildCar(g, world, { hazardLights, headlights, color, taxi, dark }) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 4.4), new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1 }));
  body.position.y = 0.6;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 2.2), new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.5, metalness: 0.2 }));
  cabin.position.set(0, 1.2, 0.2);
  g.add(body, cabin);
  const nearZ = 2.21;
  if (!headlights) {
    // 뒷면: 정차·이중주차 차량. 불 꺼진 차는 반사판만 희미하게
    const tailMat = dark ? new THREE.MeshStandardMaterial({ color: 0x661010, roughness: 0.3 }) : new THREE.MeshBasicMaterial({ color: 0xff2020 });
    [-0.7, 0.7].forEach((x) => { const t = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.15, 0.05), tailMat); t.position.set(x, 0.75, nearZ); g.add(t); });
  }
  if (taxi) {
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
    top.position.set(0, 1.6, 0.3); g.add(top);
  }
  if (hazardLights) {
    [-0.75, 0.75].forEach((x) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.glowTex, color: 0xffa000, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.set(x, 0.8, nearZ + 0.1); s.scale.set(0.9, 0.9, 1);
      world.blinkers.push(s); g.add(s);
    });
  }
  if (headlights) {
    [-0.65, 0.65].forEach((x) => {
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      core.position.set(x, 0.65, nearZ); g.add(core);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.glowTex, color: 0xfff4dd, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.position.set(x, 0.65, nearZ + 0.2); s.scale.set(3, 3, 1);
      world.glares.push({ sprite: s, base: 3 }); g.add(s);
    });
  }
}

function buildPerson(g, color) {
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.75, 8), cloth); body.position.y = 1.15;
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.8, 8), new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 1 })); legs.position.y = 0.4;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a55, roughness: 0.8 })); head.position.y = 1.67;
  g.add(body, legs, head);
}

function buildKick(g, world) {
  const dark = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.8 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 1.0), dark); deck.position.y = 0.15;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), dark); stem.position.set(0, 0.65, -0.45);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.75, 8), new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.9 })); body.position.set(0, 1.25, 0);
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.75, 8), dark); legs.position.set(0, 0.55, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a55, roughness: 0.8 })); head.position.set(0, 1.75, 0);
  g.add(deck, stem, body, legs, head);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.glowTex, color: 0xd8f0ff, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.position.set(0, 1.1, -0.5); s.scale.set(0.8, 0.8, 1);
  world.glares.push({ sprite: s, base: 0.8 }); g.add(s);
}

function buildMoto(g, world) {
  const dark = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.8 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 }));
  box.position.set(0, 1.15, 0.55);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.45, 1.6), dark); frame.position.y = 0.55;
  const rider = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.7, 8), dark); rider.position.set(0, 1.2, -0.05);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.3 })); helmet.position.set(0, 1.68, -0.1);
  g.add(box, frame, rider, helmet);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: world.glowTex, color: 0xfff4dd, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.position.set(0, 0.9, -0.85); s.scale.set(1.4, 1.4, 1);
  world.glares.push({ sprite: s, base: 1.4 }); g.add(s);
}

// ── 텍스처 ───────────────────────────────────
function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.15)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeSky() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#05050b'); g.addColorStop(0.55, '#141220'); g.addColorStop(1, '#2a1c22');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeAsphalt() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3c3c3e'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 45 + Math.random() * 55;
    ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
  }
  return c;
}
function makePaving() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#6b6662'; ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#4a4643'; ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke(); }
  return c;
}
// 건물 정면: 위층 창문 + 1층 상가 유리창 불빛
function makeFacade(seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const ctx = c.getContext('2d');
  const wall = ['#26232a', '#2c2722', '#1f2329', '#2a2a2e', '#302624', '#22262a', '#2b2b26'][seed % 7];
  ctx.fillStyle = wall; ctx.fillRect(0, 0, 256, 512);
  const lit = ['#ffd9a0', '#ffe8c4', '#cfe3ff', '#ffc7a8'];
  for (let y = 20; y < 420; y += 46) {
    for (let x = 14; x < 240; x += 40) {
      const r = Math.random();
      ctx.fillStyle = r < 0.45 ? lit[Math.floor(Math.random() * lit.length)] : r < 0.6 ? '#3b4250' : '#121418';
      ctx.globalAlpha = r < 0.45 ? 0.55 + Math.random() * 0.4 : 1;
      ctx.fillRect(x, y, 26, 28);
    }
  }
  ctx.globalAlpha = 1;
  // 1층 상가
  const shops = [['#ffcf8a', '#c9763c'], ['#fff1d8', '#a8a090'], ['#ffb38a', '#8a3f22'], ['#d8e6ff', '#6d7f99']];
  for (let x = 0; x < 256; x += 64) {
    const [a, b] = shops[Math.floor(Math.random() * shops.length)];
    const g = ctx.createLinearGradient(0, 470, 0, 512);
    g.addColorStop(0, a); g.addColorStop(1, b);
    ctx.fillStyle = Math.random() < 0.2 ? '#1a1612' : g;
    ctx.fillRect(x + 3, 472, 58, 40);
    ctx.fillStyle = 'rgba(30,20,15,.6)'; ctx.fillRect(x + 30, 472, 2, 40);
  }
  return c;
}
function makeSign(text, color, vertical) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (vertical) {
    c.width = 96; c.height = 360;
    ctx.fillStyle = color; ctx.fillRect(0, 0, 96, 360);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 84, 348);
    const chars = [...text.replace(/[·\s]/g, '')];
    const size = Math.min(64, 320 / chars.length);
    ctx.font = `900 ${size}px 'Noto Sans KR', sans-serif`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    chars.forEach((ch, i) => ctx.fillText(ch, 48, 20 + size / 2 + i * (320 / chars.length)));
  } else {
    c.width = 512; c.height = 96;
    ctx.fillStyle = '#0d0d10'; ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = color; ctx.fillRect(0, 0, 512, 96);
    ctx.font = `900 58px 'Noto Sans KR', sans-serif`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(255,255,255,.8)'; ctx.shadowBlur = 10;
    ctx.fillText(text, 256, 52);
  }
  return c;
}
