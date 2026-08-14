# Phase 4 · Supabase 저장 및 중복 방지

## 처리 흐름

```text
Source Adapter
  → fetch / validate / normalize
  → generic sync orchestration
  → PostgreSQL repository
  → government_programs upsert + raw payload upsert
  → sync_logs result
```

기업마당 필드명은 Adapter 밖의 저장 계층에 노출하지 않습니다. 저장소는 공통
`NormalizedGovernmentProgram`과 원본 JSON 객체만 받으므로 K-Startup, NIPA 등도 같은
동기화 흐름을 재사용할 수 있습니다.

## Transaction 범위

각 공고마다 다음 두 작업을 하나의 짧은 transaction으로 처리합니다.

1. `government_programs`를 `(source, source_id)` 기준으로 upsert
2. 반환된 공고 UUID로 `government_program_raw_payloads`를 upsert

둘 중 하나가 실패하면 해당 공고 transaction만 rollback합니다. 다음 공고 처리는 계속되며
전체 batch 결과는 `success`, `partial`, `failed` 중 하나로 `sync_logs`에 기록됩니다. 이 범위는
공고와 원본 JSON의 정합성을 보장하면서 한 건의 오류가 전체 수집을 막지 않도록 합니다.

## 재수집 규칙

- `(source, source_id)` unique 제약으로 중복 행을 차단합니다.
- 원본에서 바뀔 수 있는 정규화 필드는 `ON CONFLICT DO UPDATE`로 갱신합니다.
- `collected_at`은 insert 때만 설정되며 DB trigger가 이후 변경을 차단합니다.
- `last_collected_at`과 raw payload의 `fetched_at`은 재수집 시 갱신합니다.
- raw payload는 JSONB로 변형 없이 저장합니다.

## 실제 원격 검증 결과

### 핵심 5건 검증

- 첫 동기화: fetched 5 / inserted 5 / updated 0 / failed 0
- Phase 4 당시 두 번째 동기화: fetched 5 / inserted 0 / updated 5 / failed 0
- 최종 레코드 5, 고유 source ID 5, 중복 0
- 최초 `collected_at` 5건 모두 유지
- 오래된 값으로 만든 필드가 두 번째 원문 동기화에서 복원됨
- raw payload 5건 일치
- 두 실행의 `sync_logs` 기록 확인

Phase 4 당시 `updated_count`는 실제 변경 여부가 아니라 기존 행에 대한 upsert 실행 횟수를
세고 있었습니다. Phase 4.5에서 저장 필드와 raw payload를 비교하도록 수정했으며, 이제 실제
변경이 없는 재수집은 `unchanged_count`로 기록됩니다.

### 소규모 20건 확대

- page size 10으로 두 페이지만 요청
- 최종 기업마당 레코드 20, 고유 source ID 20
- raw payload 20건
- 전체 1,553건 수집은 실행하지 않음

## 서버 비밀정보

- `SUPABASE_DATABASE_URL`과 `SUPABASE_SECRET_KEY`는 루트 `.env.local`에서만 읽습니다.
- 환경변수 이름에 `NEXT_PUBLIC_` 접두사를 사용하지 않습니다.
- PostgreSQL 저장 모듈은 `server-only`로 표시되어 있습니다.
- 실제 키 값과 서버 API endpoint가 `.next/static` 클라이언트 번들에 없는지 빌드 후 검사합니다.
