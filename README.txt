한 잔쯤이야? 취한 눈으로 운전대를 잡아보세요 — 음주운전 체험 인터랙티브
인터랙티브 | 정다빈 기자

[구성]
index.html        화면 구조 (인트로·농도 선택 → 조작 방법 선택 → 손 인식 → 주행 → 엔딩·바이라인)
css/style.css     스타일 (--gnb 변수 = 상단 한국일보 공통 GNB가 겹치는 높이, 기본 64px)
js/main.js        진행·주행 로직, 위험 경고, 앞유리 금, 눈 감김·잔상 등 화면 효과, 결과 집계, 엔딩 문구
js/scene.js       Three.js 서울 먹자골목 장면(큰길→우회전→먹자골목→좌회전→신호등) + 음주체험 고글식 렌즈 효과
js/hands.js       MediaPipe 손 트래킹 → 핸들 각도/브레이크
js/sound.js       효과음(브레이크 끼익·앞유리 깨짐·경고음·연석)만 순간적으로 합성 — 배경음 없음
js/hand-worker.js 손 인식 전용 작업 공간(Web Worker) — 화면 끊김 방지. 실패하면 hands.js가 기본 방식으로 전환
js/data.js        단계별(맨정신/0.03/0.08/0.20%) 효과 수치·문구, 코스·장애물 배치
images/og.jpg     공유 썸네일 (1200×630)

[한국일보 규격]
- 상단 공통 GNB(로고·공유)가 겹쳐도 핵심 콘텐츠가 가려지지 않도록 모든 화면의 콘텐츠를 상단 64px 아래에 배치했습니다.
  GNB 높이가 다르면 css/style.css 맨 위 --gnb 값만 바꾸면 됩니다.
  점검용: 주소 끝에 #gnb 를 붙이면 GNB 자리에 가짜 바가 표시됩니다. (예: index.html#gnb)
- 엔딩 하단에 바이라인 영역(제목·부제·인터랙티브 | 정다빈 기자·SNS 공유·저작권 문구)이 있습니다.
  공유 버튼은 임시 구현이며 한국일보 공통 공유 모듈로 교체하면 됩니다.

[외부 리소스 — 배포 서버에서 접근 가능해야 함]
- three.js 0.160 : cdn.jsdelivr.net
- MediaPipe tasks-vision 0.10.14 : cdn.jsdelivr.net
- 손 인식 모델 : storage.googleapis.com
- 폰트(Noto Sans KR) : fonts.googleapis.com

[주의]
- 카메라는 HTTPS(또는 localhost)에서만 켜집니다.
- 기사 페이지 안에 iframe으로 넣을 경우 iframe에 allow="camera" 속성이 필요합니다.
- 카메라가 없거나 거부하면 키보드(← → / 스페이스바)·터치(좌우로 밀기 / 두 손가락)로 진행됩니다.
- 체험 속 시야·반응 효과는 이해를 돕기 위한 연출이며, 잔 수는 위드마크 공식 추정값입니다(엔딩·인트로 주석 참고).

[캐시]
- 수정본이 바로 보이도록 index.html·js 파일의 불러오기 주소에 ?v=버전 이 붙어 있습니다.
  파일을 고친 뒤 배포할 때는 index.html, js/main.js, js/scene.js, js/hands.js 안의 ?v= 값을 모두 같은 새 값으로 바꿔 주세요.
