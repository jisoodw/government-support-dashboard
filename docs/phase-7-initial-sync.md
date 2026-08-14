# Phase 7 Initial Sync

## 실행 범위

- 2026-08-12 현재 기업마당 API 전체 건수: 1,553건
- 2026-08-12 현재 K-Startup API 전체 건수: 29,740건
- 이번 검증은 각 source 100건으로 제한했다.
- K-Startup 전체 29,740건 수집은 사용자 승인 전 실행할 수 없다. CLI의 `--full`은 `ALLOW_FULL_INITIAL_SYNC=true`가 없으면 즉시 중단된다.

## K-Startup 제한 수집 정책

K-Startup은 공식 API 필터를 우선 사용한다.

1. 현재 접수 중: `cond[rcrt_prgs_yn::EQ]=Y`
2. 최근 12개월 종료 후보: `cond[rcrt_prgs_yn::EQ]=N`, `cond[pbanc_rcpt_bgng_dt::GTE]=20250812`, `cond[pbanc_rcpt_end_dt::LTE]=20260812`
3. 종료 후보는 normalize 후 `end_date >= 2025-08-12`인지 다시 확인한다.

공식 API에는 `pbanc_rcpt_end_dt::GTE` 조건이 문서화되어 있지 않다. 따라서 12개월보다 먼저 시작해 최근 종료된 장기사업은 위 API 후보군에서 누락될 수 있다. 문서화되지 않은 조건을 추측해 사용하지 않는다.

실제 count 조회 결과는 접수 중 264건, 최근 종료 후보 3,923건, 합계 상한 4,187건이다. 20건/page 기준 예상 호출은 count 확인 2회 + 접수 중 14 page + 종료 후보 197 page = 213회다.

## Daily Incremental Sync

- 매일: 접수 중(`rcrt_prgs_yn=Y`) 전체를 page 단위로 갱신한다. 현재 기준 약 14회 호출이다.
- 매일: 최근 시작한 종료 공고를 짧은 rolling window로 재조회해 접수 상태 전환과 원문 변경을 반영한다.
- 정기 보정: 최근 12개월 종료 후보 범위를 주 1회 또는 월 1회 재동기화한다.
- `source + source_id` upsert를 사용하고 `collected_at`은 최초 값으로 유지한다.
- `updated_count`는 공통 GovernmentProgram의 의미 있는 필드가 바뀐 경우만 증가한다. 조회수 같은 raw-only 변경은 raw payload에는 저장하지만 `unchanged_count`로 집계한다.

종료일 하한 필터가 없는 API 한계 때문에 정확한 일일 변경분만 요청하는 방식은 불가능하다. 전체 29,740건을 매일 호출하지 않고, 현재 접수 중 범위와 rolling window/정기 보정을 조합한다.

## 안정성

- page fetch → normalize → page transaction/upsert → sync log → checkpoint 순서다.
- 429, timeout, 5xx 등 retryable 오류만 최대 3회 exponential backoff(1초, 2초, 4초)로 재시도한다.
- 실패 page 번호와 실행 누계를 `initial_sync_runs`, `initial_sync_pages`에 저장한다.
- 재실행은 마지막 성공 page 다음부터 resume할 수 있다.
- 한 공고가 DB 제약을 위반하면 batch를 rollback한 후 해당 page만 개별 저장으로 격리해 성공/실패를 분리한다.

## Dashboard 정렬과 규모 대응

- 기본 목록은 상시접수 또는 `end_date >= Asia/Seoul 오늘`인 공고만 조회한다.
- UI 정렬값은 `published_date → start_date → collected_at` 순서의 fallback이다.
- fallback은 조회 시에만 사용하며 K-Startup의 `published_date`에는 값을 저장하지 않는다.
- Dashboard에는 source별 최대 4건, 총 8건만 서버에서 조회한다.
- 전체 목록용 DAL은 20/50건 단위 server-side pagination과 DB 검색/필터를 제공한다.
