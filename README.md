# 스팀 할인목록

평가 좋은 스팀 할인 게임을 보여주고, 눌러 본 게임으로 취향을 익혀 비슷한 할인을 추천하는 개인용 안드로이드 앱입니다. 취향은 폰에만 저장합니다.

- `www/`: 앱 화면. `steam.js`가 스팀, `nintendo.js`가 닌텐도 할인 정보를 읽고 `taste.js`가 추천을 고릅니다.
- `android/`: 화면을 띄우는 안드로이드 껍데기와 빌드 스크립트

## 닌텐도 할인 목록

`nintendo/collect.mjs`가 닌텐도 한국 홈페이지의 게임 목록과 닌텐도 가격 조회로 할인 중인 게임을 모으고, 이름이 같은 스팀 게임의 장르 태그와 평가를 붙입니다. GitHub Actions가 하루 네 번 실행해 결과를 `nintendo` 브랜치에 올리고, 앱은 그 `sale.json`을 읽습니다. `nintendo/known.json`은 홈페이지 목록에 없는 게임의 번호와 이름이며, [Daily-Nin-Sale-Archive](https://github.com/superjoe723/Daily-Nin-Sale-Archive)의 기록에서 가져왔습니다.

## 업데이트

앱은 켜질 때 이 저장소의 `www/manifest.txt`를 보고, 버전 번호가 더 크면 파일을 받아 바꿉니다. 이미 쓰는 중이면 바꿀지 물어봅니다. 켜진 화면은 `update.js`가 바꾸고, 폰에는 안드로이드 쪽이 저장합니다.
`www/`를 고친 뒤 `./release.sh 번호`를 실행하고 `main`에 올리면 됩니다. `android/`를 고쳤을 때만 APK를 다시 설치합니다.

서명 키는 이 저장소에 올리지 않습니다. 글꼴은 Pretendard이며 `LICENSE-Pretendard.txt`를 따릅니다. Valve, 닌텐도와 관련 없는 비공식 앱입니다.
