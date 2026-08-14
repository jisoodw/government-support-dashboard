# 정부지원사업 인텔리전스 대시보드

기업마당과 K-Startup의 정부지원사업 공고를 한곳에서 조회·분석하기 위한 한국어 웹 대시보드입니다.

## 현재 구현 범위

- Phase 1: Next.js + TypeScript + Tailwind CSS 프로젝트 구성
- 반응형 대시보드 레이아웃
- 데스크톱 사이드바와 모바일 메뉴
- 실제 데이터의 로딩·조회 실패·빈 상태를 구분하는 UI
- 데이터 소스 연결 상태와 최근 동기화 정보 표시
- Phase 2: Supabase 마이그레이션과 공통 GovernmentProgram 모델
- 원본 payload·규칙 분류·AI 분석·동기화 로그 분리
- Asia/Seoul 기준 대시보드 날짜 집계 함수
- RLS 정책과 서버 전용 쓰기 권한
- Phase 3: 기업마당 공공데이터포털 Adapter와 실제 공고 정규화
- Phase 4: 원격 Supabase transaction upsert, raw payload 및 sync log 저장
- Phase 4.5: Supabase 서버 조회와 실제 대시보드 end-to-end 연결
- 실제 기업마당 최근 공고, 날짜 통계, D-Day 및 원문 링크 표시
- 동기화 결과를 inserted / updated / unchanged / failed로 구분
- Phase 5: 공식 K-Startup 공고 API Adapter와 실제 5~20건 정규화 검증
- Phase 6: K-Startup 실제 20건 공통 upsert 및 기업마당과 Dashboard 통합

## 로컬 실행

```bash
npm install
npm run dev
```

브라우저에서 `http://localhost:3000`을 엽니다.

## 환경변수

API 키는 코드에 작성하지 않습니다. 이후 단계에서 `.env.example`을 복사한 `.env.local`에 필요한 값만 입력합니다.

## 데이터베이스 스키마 검증

```bash
npm run db:validate
```

상세 구조는 [`docs/phase-2-database-schema.md`](docs/phase-2-database-schema.md)를 참고합니다.

Phase별 상세 문서:

- [`docs/phase-3-bizinfo-adapter.md`](docs/phase-3-bizinfo-adapter.md)
- [`docs/phase-4-supabase-persistence.md`](docs/phase-4-supabase-persistence.md)
- [`docs/phase-4.5-dashboard-connection.md`](docs/phase-4.5-dashboard-connection.md)
- [`docs/phase-5-kstartup-adapter.md`](docs/phase-5-kstartup-adapter.md)
- [`docs/phase-6-kstartup-dashboard-integration.md`](docs/phase-6-kstartup-dashboard-integration.md)
