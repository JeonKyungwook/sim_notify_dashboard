# sim_notify Web (v3.0)

정적 단일 페이지 사이트: sim_notify 안내 + 브라우저 안에서 실제로 동작하는 판정 체험판. 빌드 단계·서버·DB 없음.
로그·CSV·known 목록은 브라우저 메모리에서만 처리되고 밖으로 나가지 않는다(외부 접속은 실시간 알림 탭의 ntfy 구독뿐).

## 파일

| 파일 | 내용 |
|---|---|
| `index.html` | 페이지 (탭: 시작하기 · 로그 판정 체험 · 실행 기록 · known_errors 편집 · 실시간 알림 · AI triage 발췌 · 다운로드·서버 설치 · 주의사항 · 피드백) |
| `judge.js` | 판정 규칙 — `sim_notify.py` v2.6 의 PROFILES / check / verify / triage 를 옮긴 것. 페이지와 parity 테스트가 같이 씀 |
| `samples/` | 합성 예시: 로그 10개, `known_errors.txt`, `runs_example.csv`, `runs_with_problems.csv`, `manifest.json`(설명 + CLI 기대 결과) |
| `tests/parity.js` | JS 판정 == `python sim_notify.py check/triage/verify` 인지 검사 → `tests/parity_result.txt` |
| `tests/smoke.js` | 헤드리스 Chrome 으로 주요 흐름을 눌러 보고 캡처 → `tests/smoke_result.txt`, `tests/screens/*.png` |
| `DESIGN.md` | 색상 용도·글자 크기·버튼 역할·레이아웃 |

HW5(v2.0) 기능은 그대로 있다: ntfy 실시간 구독(최근 48h + SSE, 브라우저 알림), runs.csv / synth_logs/index.csv 대시보드 + verify, 브라우저 판정(vcs/xcelium/dc, --new-only), known_errors 편집·저장·내려받기, triage 발췌·마스킹.
v3.0 에서 바뀐 점: 탭 구조와 첫 화면, 예시 10개 + 기대 결과 비교표, 판정 코드를 `judge.js` 로 분리, CLI 와 다르던 세부 3가지 수정(아래), 모바일 1열, 피드백·주의사항·다운로드 탭.

CLI 와 맞춘 세부: (1) 파일 끝 줄바꿈 뒤 빈 줄을 줄로 세지 않음(완료 마커 탐색 범위 = 마지막 20줄), (2) 프로파일 자동 감지 정규식에 플래그 없음(Python 과 같게 `^xrun(` 은 파일 맨 앞에서만), (3) verify 에 `FAIL but errors=0 and exit=0`, `INTERRUPTED but sent≠no` 검사를 CLI 와 같은 조건으로. 경로 마스킹은 결정 D10 대로 `/home/<계정>` 만 가린다(파일 이름은 남김).

## 로컬에서 보기

```sh
cd web
python -m http.server 8080      # http://localhost:8080
```
`index.html` 을 파일로 직접 열면(file://) 예시 목록은 못 불러오고(브라우저 보안), 내 로그 올리기는 된다.

## 검증 (저장소 최상위에서, Node 22 이상 + Python)

```sh
node web/tests/parity.js         # JS vs CLI, 불일치 0 이어야 함 (예시를 바꿨으면 --write-expect 로 기대값 재생성)
node web/tests/smoke.js          # 브라우저 흐름 + 캡처 (Chrome/Edge 필요, CHROME=경로 로 지정 가능)
```
Windows 콘솔 인코딩 문제는 parity.js 가 `PYTHONIOENCODING=utf-8` 로 CLI 를 불러 피한다.

## 배포

Vercel: 기존 프로젝트 설정 그대로(Framework "Other", 빌드 명령 없음, 이 폴더가 사이트 루트). GitHub 에 push 하면 자동 재배포. `judge.js` 와 `samples/` 가 `index.html` 옆에 같이 올라가야 한다.
`index.html` 의 `RELEASE_ZIP_URL` 은 v3.0 ZIP(GitHub Release, 2026-12-13)로 설정됨. 남은 자리표시자: `FEEDBACK_FORM_URL`(외부 설문) — 비어 있으면 "준비 중"으로 표시된다.

## 가상 시연 반영 (2026-12-13)

V02 ZIP "준비 중" → v3.0 (2026-12-13) 표시 · V04 known 목록 [파일에서 불러오기(.txt)] · V05 에러 줄 NEW만/KNOWN만/전체 필터 + 코드별 개수 · V06 390px 탭 줄바꿈·에러 줄 줄바꿈 · V07 첫 화면 버튼 → xcelium_fail.log (과제 T2와 같게) · V08 xcelium 예시 설명에 에러 5줄 내역 · V11 내 파일이면 "예시 로그 내려받기" 숨김 · V12 다운로드 3단계에 "Windows PC면 python, 서버는 python3". 판정 코드(judge.js)는 바꾸지 않았다.

