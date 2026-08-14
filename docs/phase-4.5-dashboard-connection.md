# Phase 4.5 · 실제 대시보드 연결

## 데이터 흐름

```text
Supabase PostgreSQL
  → Next.js Server Component
  → 직렬화된 화면 전용 데이터
  → Dashboard UI
```

`lib/dashboard/get-dashboard-data.ts`는 `server-only` 저장 모듈을 통해 PostgreSQL을 조회합니다.
브라우저에는 최근 공고 8건과 집계값, 데이터 소스 상태만 전달하며 DB 접속 문자열이나 Secret
Key는 전달하지 않습니다.

## 대시보드 집계

- 전체, 오늘 신규, 오늘 마감, 7일 내 마감은 Phase 2의
  `get_dashboard_metrics()`를 재사용합니다.
- 날짜 기준은 `Asia/Seoul`입니다.
- 오늘 신규는 `published_date`, 마감 통계는 `end_date`를 기준으로 합니다.
- AI·AX와 R&D는 저장된 제목, 원본 카테고리, 원본 키워드만 규칙 검색하며 AI 생성 데이터는
  사용하지 않습니다.
- 최근 공고는 `published_date desc nulls last`로 정렬하고 8건만 표시합니다.

## 동기화 변경 감지

`sync_logs`에 `unchanged_count integer not null default 0`을 추가했습니다. 기존 공고는
다음 값들을 DB에서 null-safe 비교합니다.

- 모든 정규화 저장 필드
- keywords 배열
- is_ongoing
- JSONB raw payload

`collected_at`, `last_collected_at`, DB 생성 시각은 원본 내용 비교에서 제외합니다.

실제 기업마당 5건 검증 결과:

- 같은 최신 데이터 재수집: inserted 0 / updated 0 / unchanged 5 / failed 0
- 한 건의 저장 필드를 변경 후 재수집: inserted 0 / updated 1 / unchanged 4 / failed 0
- 전체 기업마당 20건, 고유 source ID 20건, 중복 0건
- 최초 `collected_at` 유지
- raw payload 5건 확인

## 화면 상태

- 로딩: `app/loading.tsx`의 skeleton
- 조회 실패: 오류 안내와 연결 실패 상태
- 데이터 없음: 별도의 빈 상태
- 기업마당: 실제 저장 건수와 최근 `sync_logs` 상태 표시
- K-Startup: 연결 전 유지
