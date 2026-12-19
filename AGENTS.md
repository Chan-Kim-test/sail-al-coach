# SAIL AL 코치 — 프로젝트 인수인계 & 운영 가이드 (`AGENTS.md`)

이 문서는 `Chan-Kim-test/sail-al-coach` 프로젝트에서 계속 작업할 AI 에이전트와 개발자를 위한 **사용자 학습 프로필**, **확정 서베이**, **앱 아키텍처 및 배포·운영 규칙**을 정리합니다.

---

## 1. 사용자 프로필 & SAIL 목표

- **현재/목표**: 기존 OPIc **IH** 반복 → **삼성 SAIL AL(사내 1등급)** 취득 목표
- **학습자 성향 & 핵심 공략**:
  - 스크립트 통암기를 잘 못 하고 평상시 한국어 말투도 느린 편임.
  - 따라서 빠른 말하기 속도나 화려한 암기식 표현 대신 아래 5가지 기준에 집중:
    1. **말하기 속도**: `75~110 WPM` 유지 (느려도 또박또박)
    2. **침묵 방어**: 침묵 `2초 이내` (시간 벌기 필러로 즉시 연결)
    3. **명확한 발음**: AI 음성인식(STT)이 정확히 받아적는 또박또박한 발음
    4. **시제·수 일치 정확도**: 과거 경험 문항에서 과거형(`-ed` 및 불규칙 과거)과 수 일치 놓치지 않기
    5. **4단 문단 구조**: `결론 → 이유 → 내 경험 → 마무리` 흐름으로 95~120단어 완결

### 시험 일정
- **12/20(일)**: JPT 응시
- **12/21(월) ~ 12/27(일)**: SAIL 집중 훈련 기간
- **12/28(월) ~ 12/29(화)**: SAIL 첫 응시 목표

### 확정 서베이 (난이도 3단계, 4~7번 합계 12개)
- **여가(5)**: 콘서트 보기, 공연 보기, 영화 보기, 공원 가기, 카페/커피전문점 가기
- **취미(1)**: 음악 감상하기
- **운동(3)**: 걷기, 조깅, 운동을 전혀 하지 않음
- **휴가(3)**: 집에서 보내는 휴가, 국내 여행, 해외 여행
- **핵심 실제 생활 공간**: **콘서트 공연장**, **집 앞 공원**, **단골 카페**

### 콘텐츠 제작·편집 가이드
- 신규 연습문제·키워드 3개·4단 뼈대·모범 답변(`sampleAL`) 작성 시 위 **확정 서베이**와 **실제 생활 공간(콘서트 공연장·집 앞 공원·단골 카페)**을 우선 반영합니다.
- `sampleAL`은 통암기 티가 나지 않고 느린 화자도 자연스럽게 말할 수 있는 **95~120단어**, **4단 구조**, **시간 벌기 필러·연결어 포함**, **명확한 시제 전환** 기준으로 작성합니다.

---

## 2. 앱 아키텍처 & 배포 환경 요약

- **GitHub 저장소**: `https://github.com/Chan-Kim-test/sail-al-coach`
- **주 사용 환경 (Chrome PWA)**: `https://Chan-Kim-test.github.io/sail-al-coach/` (`gh-pages` 브랜치)
  - Android Chrome 환경에서 실시간 Web Speech API(`SpeechRecognition`) 기반 WPM·침묵·STT 진단이 가장 안정적으로 동작하며, 배포 시 자동 업데이트됩니다.
- **Android APK Releases**: `https://github.com/Chan-Kim-test/sail-al-coach/releases/latest`
  - `.github/workflows/release-android-apk.yml`이 `v*` 태그 푸시 시 GitHub Repository Secrets(`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`)의 고정 릴리스 서명 키와 `ANDROID_CERT_SHA256` 검증으로 Signed Release APK를 빌드해 `sail-al-coach-v*.apk` 이름으로 Release를 생성·업로드합니다. `v1.1.6` 이상부터는 동일 서명 키로 덮어쓰기 업데이트되어 학습 기록과 GitHub 백업 토큰이 유지됩니다.
- **원격 OTA 콘텐츠 피드 URL**:
  `https://raw.githubusercontent.com/Chan-Kim-test/sail-al-coach/main/public/content/feed.json`
- **주간 자동 OTA 업데이트**:
  - `.github/workflows/weekly-content-update.yml`: 매주 월요일 오전 9시(KST, `cron: '0 0 * * 1'` UTC)에 `scripts/weekly-feed-updater.mjs`를 실행해 신규 SAIL 연습문제 2문항을 `public/content/feed.json`에 자동 커밋·푸시합니다.
  - GitHub Repository Secret `GEMINI_API_KEY`를 사용하며, 기본 모델은 `gemini-3.5-flash-lite`입니다.
- **주요 앱 기능 (v1.1.0 기준)**:
  - 오늘의 10분 출퇴근 루틴 & IH → AL 약점 집중 트래커 (`src/components/HomeView.jsx`)
  - 24시간 복습 큐 (`REVIEW_INTERVAL_MS = 24h`, AL 달성 시 자동 졸업) 및 5대 발화 약점 원인 태깅·필터링 (`src/components/PracticeView.jsx`, `src/components/SpeechRecorderPanel.jsx`)
  - 전체 학습 기록 JSON 안전 백업/복원(복원 전 현재 기록 자동 안전 백업 다운로드) & WebView 저장소 차단 대비 인메모리 폴백 (`src/utils/storage.js`)
  - GitHub 비공개(Secret) Gist(`sail-al-coach-backup.json`) 자동 클라우드 백업/복원 (`src/utils/cloudSync.js`, `src/components/UpdateAiView.jsx`)

---

## 3. 앱 운영 및 배포 규칙

### A. 문제·공략·필러 콘텐츠만 추가/수정할 때
- `public/content/feed.json`의 `version`, `updatedAt`, `changelog`를 함께 올리고 **`main` 브랜치에만 푸시**합니다.
- 앱/PWA가 실행 시 원격 OTA 피드를 자동 동기화하므로 `gh-pages`나 APK를 다시 빌드·배포할 필요가 없습니다.

### B. UI 또는 앱 기능을 수정할 때
1. **스타일 유지**: 기존 Vanilla CSS(`src/index.css`) 디자인 시스템과 변수 체계를 그대로 유지합니다. (Tailwind 등 외부 CSS 프레임워크 임의 도입 금지)
2. **PWA 캐시 갱신**: `public/sw.js`의 `CACHE_NAME` 버전을 올려 기존 사용자의 서비스 워커 캐시가 갱신되도록 합니다.
3. **품질 검증**: `npm run lint` 및 `npm run build`를 반드시 통과시킵니다.
4. **Chrome PWA 재배포**: 빌드 결과물(`dist/` 내용 전체 + `.nojekyll`)을 `gh-pages` 브랜치에 배포합니다.
5. **필요 시 Android APK 릴리즈 갱신**:
   - `package.json`의 `version`과 `android/app/build.gradle`의 `versionCode`/`versionName`을 올립니다.
   - `npx cap sync android`로 웹 자산을 동기화하고, 로컬 Gradle 검증이 필요할 때 `repo.maven.apache.org` 요청 제한(HTTP 429)이 발생하면 `android/` 폴더에서 `./gradlew -I init.mirror.gradle assembleDebug --no-daemon`(서명 환경변수 지정 시 `assembleRelease`)을 사용합니다.
   - `v*` 태그(예: `v1.1.6`)를 푸시해 `.github/workflows/release-android-apk.yml`이 고정 서명 키로 Signed Release APK 릴리즈를 생성하도록 합니다.

### C. Gemini API 구현 규칙
- 무료 티어 기본 모델은 `gemini-3.5-flash-lite` (또는 `gemini-4-hydrogen`)를 유지합니다. (`gemini-2.5-*` 폐기 모델 사용 금지; `gemini-4-neon`, `gemini-4-carbon`은 유료 API 전용)
- Gemini 3.5 이상 모델 응답 파싱 시 `src/utils/geminiService.js`와 `scripts/weekly-feed-updater.mjs`처럼 thinking 파트(`part.thought === true`)를 제외하고 JSON 블록을 추출하는 로직을 유지합니다.

### D. 보안 및 Git 제외 규칙
- `GEMINI_API_KEY`, GitHub PAT(`githubToken`), Android 서명 키스토어(`*.keystore`, `*.jks`, `*.p12`), 키스토어 비밀번호, 기타 시크릿·개인 토큰 등 민감 정보는 **절대 코드, 커밋, `feed.json`, JSON 백업 파일에 포함하지 않습니다.** (릴리스 서명 키는 GitHub Actions Secrets에만 보관합니다.)
- `node_modules/`, `dist/`, `*.apk`, `*.keystore`, `*.jks`, `*.p12`, `android/local.properties`, `android/app/build/`, `android/app/src/main/assets/public/`는 `.gitignore`를 통해 커밋에서 항상 제외합니다.
