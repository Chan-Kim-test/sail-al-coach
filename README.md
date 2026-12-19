# SAIL AL 코치 (Android PWA + Capacitor App)

스크립트 통암기를 못 하고 평상시 말투가 느린 학습자(기존 OPIc IH)가 **삼성 SAIL (Samsung AI Language Test) AL 등급**을 정복할 수 있도록 설계된 안드로이드 앱입니다.

## 핵심 기능
1. **오늘의 10분 출퇴근 루틴 & 약점 집중 트래커**: D-Day 관리, 매일 10분 루틴 체크, 최근 연습 데이터 기반 약점(시제·속도/침묵·연결어·문단 길이) 자동 진단
2. **SAIL 완벽 가이드 & 필러 트레이너**: OPIc vs SAIL 비교표, IH→NH 급락 4대 함정, 느린 화자 4단 뼈대 공식, 시간 벌기 필러 20선 원어민 음성(TTS) 훈련
3. **비암기 '키워드 3개 + 4단 뼈대' & STT 발화 진단**: 질문 듣기(속도 조절/리스닝 모드), 내 경험 키워드 메모, 실시간 녹음·다시 듣기, WPM·최장 침묵·시제·연결어·NH 위험도 즉시 진단
4. **SAIL 실전 모의고사 (6세트)**: 내 맞춤 콘서트·공원·카페 세트, 콘서트 롤플레이 완주 세트, 2회 청취 제한, 2분 타이머, 문항별 STT 종합 성적표
5. **Gemini 3.5 AI 정밀 AL 교정 & 주기적 OTA 콘텐츠 업데이트**:
   - 앱 재설치 없이 `public/content/feed.json` 원격 URL 동기화로 매주 최신 기출·공략 자동 업데이트 (`gemini-3.5-flash-lite` 기본 탑재)
   - Gemini API 키 연결 시 내 답변 AL 모의 채점·시제 교정·느린 화자 맞춤 리라이팅 & 신규 SAIL 문제 즉시 생성
6. **24시간 복습 큐 · 발화 약점 원인 태깅 · 클라우드(Gist) 자동 백업 (v1.1.0)**:
   - AL 미달·복습 예약 문항을 24시간 뒤 홈 상단에 자동 노출하고 AL 달성 시 큐에서 졸업
   - 발화 진단 직후 5대 약점 원인(시제·침묵·키워드·구조·의도) 원클릭 태깅 및 약점별 집중 필터링
   - 전체 학습 기록 JSON 안전 백업/복원(복원 전 자동 안전 백업) 및 GitHub 비공개(Secret) Gist 자동 클라우드 동기화

## 설치 및 바로 가기 링크 (`Chan-Kim-test/sail-al-coach`)
- **안드로이드 APK 다운로드**: https://github.com/Chan-Kim-test/sail-al-coach/releases/latest
- **Chrome PWA 웹앱 (실시간 STT 최적)**: https://Chan-Kim-test.github.io/sail-al-coach/
- **앱 기본 내장 OTA 피드 URL**: `https://raw.githubusercontent.com/Chan-Kim-test/sail-al-coach/main/public/content/feed.json`

## 실행 및 안드로이드 APK 빌드
```bash
# 개발 서버 실행
npm run dev

# 웹 프로덕션 빌드 & 안드로이드 동기화
npm run build
npx cap sync android

# 안드로이드 APK 빌드 (Android Studio 없이 터미널 빌드)
cd android && ./gradlew assembleDebug
# 결과물: android/app/build/outputs/apk/debug/app-debug.apk
# ※ GitHub Releases(v1.1.6+) APK는 Repository Secrets의 고정 릴리스 키스토어로 서명되어 덮어쓰기 업데이트 시 기록과 백업 토큰이 유지됩니다.
```

## 주기적 문제/공략 자동 업데이트 (GitHub 연동)
1. 앱 내부에 위 원격 피드 URL(`Chan-Kim-test/sail-al-coach`)이 **이미 기본 내장**되어 있어 별도로 주소를 입력할 필요가 없습니다.
2. GitHub 저장소 **Settings → Secrets and variables → Actions**에 `GEMINI_API_KEY` 시크릿 1개만 등록합니다.
3. `.github/workflows/weekly-content-update.yml`이 매주 월요일 오전 9시(KST)마다 최신 SAIL 연습문제 2문항을 `public/content/feed.json`에 자동 추가하며, 앱 실행 시 자동 반영됩니다.
