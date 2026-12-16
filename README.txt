한 잔쯤이야? 취한 눈으로 밤길을 달려보세요 — 음주운전 체험 인터랙티브

[구성]
index.html        화면 구조 (인트로 → 손 인식 → 단계 안내 → 주행 → 단계 결과 → 엔딩/바이라인)
css/style.css     스타일 (--gnb 변수 = 상단 공통 GNB가 겹치는 높이, 기본 64px)
js/main.js        진행·주행 로직, 시야 효과(흐림·겹침·시야 좁아짐·눈 껌뻑임), 반응 지연, 결과 집계
js/scene.js       Three.js 야간 도로 장면 (전조등, 시선유도봉, 가로등, 장애물)
js/hands.js       MediaPipe 손 트래킹 → 핸들 각도/브레이크
js/data.js        단계별(0.00/0.03/0.08/0.20%) 효과 수치·문구, 코스 장애물 배치
images/           og.jpg(공유 썸네일) 넣을 자리

[외부 리소스 — 배포 서버에서 접근 가능해야 함]
- three.js 0.160 : cdn.jsdelivr.net
- MediaPipe tasks-vision 0.10.14 : cdn.jsdelivr.net
- 손 인식 모델 : storage.googleapis.com
- 폰트 : fonts.googleapis.com

[주의]
- 카메라는 HTTPS(또는 localhost)에서만 켜집니다. 파일을 더블클릭해 열면 동작하지 않으니 로컬 서버로 확인하세요.
  예) 폴더에서  python3 -m http.server  → http://localhost:8000
- 기사 페이지 안에 iframe으로 넣을 경우 iframe에 allow="camera" 속성이 필요합니다.
- 카메라가 없거나 거부하면 키보드(← → / 스페이스바)·터치(좌우 드래그 / 두 손가락)로 진행됩니다.
- 공유 버튼은 임시 구현이며 한국일보 공통 공유 모듈로 교체하면 됩니다. 바이라인 기자명은 OOO로 비워 두었습니다.
