# Phase 6 · K-Startup 저장 및 Dashboard 통합

## 저장 경로

K-Startup도 기업마당과 동일한 공통 경로를 사용합니다.

`KstartupAdapter → GovernmentProgram normalize → PostgresGovernmentProgramRepository → sync result`

- `source + source_id` 고유키로 source 내부 중복을 방지합니다.
- 원본 payload는 `government_program_raw_payloads`에 분리해 저장합니다.
- 재동기화 시 실제 정규화 필드 또는 raw payload가 달라진 경우만 `updated`입니다.
- 내용이 같으면 `unchanged`, 최초 `collected_at`은 DB trigger가 보존합니다.
- 공고별 transaction을 사용해 한 건의 실패가 나머지 batch를 중단하지 않습니다.

## Dashboard 최근 공고 정렬

공식 `published_date`가 있는 공고는 그 날짜를 우선 사용합니다. K-Startup처럼 공식 등록일이
없는 공고는 **Dashboard 조회 정렬에서만** `collected_at`을 fallback으로 사용합니다. DB의
`published_date`에는 fallback 값을 저장하지 않습니다.

한 소스가 화면을 모두 차지하지 않도록 현재 연결된 각 소스의 최근 4건을 먼저 선정한 뒤,
`published_date → collected_at fallback` 기준으로 8건을 표시합니다. 따라서 기업마당과
K-Startup이 각각 4건씩 표시됩니다.

## 정책 유지

- K-Startup `published_date`: 20건 모두 `null`
- K-Startup `ministry`: 20건 모두 `null`
- 오늘 신규공고: 기존과 동일하게 공식 `published_date`만 집계
- 유사 제목의 서로 다른 source 공고: 병합하지 않음
- 전체 수집, AI 분석, 타 source 연결: 수행하지 않음

## 실행 및 검증

```bash
npm run sync:kstartup:sample20
npm run phase6:verify
```

첫 명령은 실제 API snapshot 20건을 저장하고 동일 snapshot을 다시 동기화합니다. 두 번째
명령은 총 40건, source별 20건, raw payload, 고유키, null 정책, 집계, source 상태와 최근
공고 혼합 조회를 읽기 전용으로 검증합니다.
