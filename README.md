# 탁감견적 · 구분건물 (모바일 웹앱)

`탁감견적_구분건물.xlsm` 매크로를 휴대폰에서 쓰도록 옮긴 웹앱입니다.

1. **대상**: 지번주소·동·호 → 건축물대장(표제부·전유공용), 공동주택가격
2. **사례**: 같은 단지 아파트 실거래(1~3년, 면적 ±10~30%) + R-ONE 매매가격지수 시점수정, 단가 낮은 순 기호 1~5
   - 주용도가 아파트·공동주택이 아니면(숙박시설·근린생활시설 등) **상업업무용 부동산 매매** 실거래로 조회합니다. 단지명·동호수가 공개되지 않아 같은 법정동·지번·용도·건축년도·면적으로 거르고, 사례명은 지번이 같으면 대상 건물명으로 표시합니다. 공공데이터포털에서 '국토교통부_상업업무용 부동산 매매 실거래가 자료' 활용신청이 필요합니다.
3. **산출**: 사례 단가 × 사정보정 × 시점수정치 × 요인 누계 → 단가, 천만원 미만 절사 → 결정가액
4. **견적**: 수수료계산.xlsx 요율·출장비 표로 평가수수료·여비·총액(부가세 포함) → 견적서 이미지 저장·공유

계산식은 엑셀과 같습니다(우면동 서초호반써밋 106동 1804호로 단가 19,601,305원, 결정가액 1,980,000,000원 대조).

## 구성

| 파일 | 내용 |
|---|---|
| `index.html`, `app.js` | 화면 |
| `api.js` | 공공 API 조회 (매크로 UnitAutoFill 와 같은 순서·규칙) |
| `calc.js` | 단가·수수료·여비 계산 |
| `travel.js` | 수수료계산.xlsx '출장비' 시트의 총 여비 청구액 (표가 바뀌면 다시 만들어야 함) |
| `worker/worker.js` | 중계 서버 (Cloudflare Workers). 인증키는 여기 두지 않고 Cloudflare 설정에 넣음 |
| `dev/` | PC 시험용 (견본 응답, 로컬 중계 서버) |

## 처음 설치 (한 번만)

### 1. 중계 서버 (Cloudflare Workers, 무료)
1. https://dash.cloudflare.com 에서 계정을 만들고 로그인합니다.
2. **Workers & Pages → 만들기(Create) → Worker 만들기** → 이름 `takgam-proxy` → 배포(Deploy).
3. **코드 편집(Edit code)** 을 눌러 기존 코드를 지우고 `worker/worker.js` 내용을 붙여 넣은 뒤 **배포(Deploy)**.
4. Worker의 **설정(Settings) → 변수 및 비밀(Variables and Secrets)** 에 아래를 추가합니다. 키는 '비밀(Secret)' 종류로 넣습니다.
   - `DATA_GO_KEY`: 공공데이터포털 인증키 (매크로 DATA_GO_KEY 와 같은 값)
   - `RONE_KEY`: 한국부동산원 R-ONE 인증키
   - `VWORLD_KEY`: VWorld 인증키 (공동주택가격용, 없으면 생략)
   - `ALLOWED_ORIGINS`: `https://unchunw1-tech.github.io`
   - `APP_TOKEN` (선택): 아무 암호. 넣으면 앱 설정에도 같은 암호를 넣어야 동작합니다.
5. Worker 주소(예: `https://takgam-proxy.○○○.workers.dev`)를 적어 둡니다.

### 2. 앱 올리기 (GitHub Pages)
1. GitHub에서 공개 저장소 `takgam-app` 을 만들고 이 폴더를 올립니다.
2. 저장소 **Settings → Pages → Branch: main / (root) → Save**.
3. 1~2분 뒤 `https://unchunw1-tech.github.io/takgam-app/` 이 열립니다.

### 3. 휴대폰
1. 위 주소를 휴대폰 브라우저(아이폰 Safari, 안드로이드 Chrome)로 엽니다.
2. ⚙ 설정에 중계 서버 주소(와 접속 암호)를 넣고 **연결 시험** → "연결 성공".
3. 공유 메뉴의 **홈 화면에 추가**로 앱처럼 씁니다.

## 엑셀과 다른 점
- 대지권면적·전월세 등 견적에 쓰지 않는 칸은 없습니다.
- 수수료 기준은 전체 평가액 합계입니다(지분금액 기준 없음).
- 여비표·요율이 바뀌면 `travel.js`, `calc.js` 의 BANDS 를 고쳐야 합니다.

## PC에서 시험
```
python dev/dev_proxy.py 8789        # 키 환경변수가 없으면 dev/fixtures 견본으로 답함
python -m http.server 8090          # http://127.0.0.1:8090 → 설정에 http://127.0.0.1:8789
```
