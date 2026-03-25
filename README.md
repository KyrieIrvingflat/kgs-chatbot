# KGS 사고연감 AI 조사관

한국가스안전공사 권역별 사고조사팀을 위한 **사고연감 PDF 기반 AI 챗봇**입니다.

## 주요 기능
- PDF 파일 업로드 또는 공개 URL로 사고연감 불러오기
- 사고 유형별 통계 조회 (LPG·도시가스·고압가스)
- 유사 사고 사례 검색
- 원인 분석 및 재발방지 방안 조회
- 연도별 추이 분석
- 대화 내역 저장·불러오기
- 답변 복사·공유
- 모바일·PC 완전 반응형

---

## 로컬 실행

### 1. 사전 준비
- Node.js 18 이상 설치: https://nodejs.org
- Claude API 키 발급: https://console.anthropic.com

### 2. 설치
```bash
git clone <레포 주소>
cd kgs-chatbot
npm install
```

### 3. 환경변수 설정
```bash
cp .env.example .env
```
`.env` 파일을 열어 아래 항목을 수정합니다:
```
ANTHROPIC_API_KEY=sk-ant-여기에_실제_키_입력
ACCESS_PASSWORD=내부접근비밀번호   # 선택사항 (빈 값이면 비밀번호 없음)
```

### 4. 실행
```bash
npm start
# 또는 개발 모드 (자동 재시작):
npm run dev
```
브라우저에서 http://localhost:3000 접속

---

## 배포 (Render.com — 무료, 권장)

> 링크 하나로 PC·안드로이드·아이폰 모두 접속 가능

### 1단계: GitHub에 코드 올리기
```bash
git init
git add .
git commit -m "초기 배포"
git remote add origin https://github.com/내계정/kgs-chatbot.git
git push -u origin main
```

### 2단계: Render.com 설정
1. https://render.com 접속 → GitHub 로그인
2. **New → Web Service** 클릭
3. GitHub 레포 선택
4. 설정:
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
5. **Environment Variables** 탭에서 추가:
   - `ANTHROPIC_API_KEY` = `sk-ant-...`
   - `ACCESS_PASSWORD` = `내부비밀번호` (선택)
6. **Create Web Service** 클릭

약 2~3분 후 `https://kgs-chatbot.onrender.com` 형태의 URL이 생성됩니다.

---

## 배포 (Railway — 대안)

```bash
npm install -g @railway/cli
railway login
railway init
railway up
railway variables set ANTHROPIC_API_KEY=sk-ant-...
railway variables set ACCESS_PASSWORD=비밀번호
```

---

## 환경변수 전체 목록

| 변수 | 필수 | 설명 | 기본값 |
|------|------|------|--------|
| `ANTHROPIC_API_KEY` | ✅ | Claude API 키 | — |
| `PORT` | — | 서버 포트 | 3000 |
| `ACCESS_PASSWORD` | — | 접속 비밀번호 (빈 값: 없음) | — |
| `MAX_FILE_MB` | — | 최대 파일 크기(MB) | 50 |
| `RATE_LIMIT_PER_MIN` | — | 분당 요청 제한 | 30 |

---

## 프로젝트 구조

```
kgs-chatbot/
├── server.js          # Express 서버 (API 키·PDF 파싱·Claude 연동)
├── package.json
├── .env.example       # 환경변수 예시
├── .gitignore
└── public/
    ├── index.html     # 메인 페이지
    ├── css/
    │   └── style.css  # 전체 스타일 (KGS 정부 디자인)
    └── js/
        └── app.js     # 프론트엔드 로직
```

---

## 보안 안내

- API 키는 **서버 환경변수**에만 저장 (클라이언트 노출 없음)
- 내부 사용 시 `ACCESS_PASSWORD` 설정 권장
- Rate Limiting으로 과도한 API 호출 방지
- Helmet.js로 보안 헤더 자동 설정
- PDF는 서버 메모리에만 저장 (재시작 시 초기화)

---

## 기술 스택

| 구분 | 기술 |
|------|------|
| 백엔드 | Node.js · Express |
| AI | Claude claude-sonnet-4-20250514 (Anthropic) |
| PDF 파싱 | pdf-parse |
| 프론트엔드 | Vanilla JS · CSS |
| 폰트 | Noto Sans KR |
| 배포 | Render.com / Railway |

---

## 문의

한국가스안전공사 재난안전처 사고조사부 권역별사고조사팀
