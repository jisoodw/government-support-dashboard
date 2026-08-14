# Phase 2 · Supabase 데이터베이스 스키마

## 핵심 구조

| 테이블 | 역할 | 생성 데이터 여부 |
| --- | --- | --- |
| `data_sources` | Adapter 데이터 소스 레지스트리 | 시스템 설정 |
| `government_programs` | 출처와 무관한 공통 정규화 모델 | 아니요 |
| `government_program_raw_payloads` | 기관 API 원본 JSON 보존 | 아니요 |
| `program_classifications` | 규칙 기반 다중 카테고리 | 규칙 기반 |
| `program_ai_analyses` | 향후 AI 요약·점수·추천 이유 | AI 생성 |
| `sync_logs` | 소스별 수집 실행 결과 | 시스템 로그 |

`source + source_id`에는 unique 제약이 있어 같은 공고를 재수집해도 중복 행이 만들어지지 않습니다.

## 날짜 필드의 의미

- `published_date`: 원본 기관의 공고 등록일입니다. **오늘 신규공고**의 유일한 집계 기준입니다.
- `collected_at`: 시스템이 해당 공고를 최초 수집한 시각입니다. 트리거가 변경을 차단합니다.
- `last_collected_at`: 재수집을 포함해 시스템이 마지막으로 확인한 시각입니다.
- `end_date`: 기관이 제공한 접수 종료 시각입니다.
- `db_updated_at`: 정규화된 DB 레코드가 마지막으로 변경된 시각입니다.

모든 시각 필드는 `timestamptz`로 저장합니다. 날짜 집계 함수는 세션 설정과 무관하게 `Asia/Seoul`을 명시적으로 적용합니다.

## 대시보드 집계 규칙

`get_dashboard_metrics(as_of_date)` 함수가 다음 규칙을 한곳에서 관리합니다.

- 오늘 신규공고: `published_date = 기준일`
- 오늘 마감: 서울 날짜로 변환한 `end_date = 기준일`
- 7일 내 마감: `end_date > 기준일 AND end_date <= 기준일 + 7일`
- 이미 종료된 사업과 오늘 마감 사업은 7일 내 마감에서 제외
- 기준일을 생략하면 `Asia/Seoul`의 오늘 날짜 사용

## 보안

모든 `public` 테이블에 RLS를 활성화했습니다. 공개 역할은 정규화된 공고·분류·AI 분석만 읽을 수 있고, 원본 payload·동기화 로그·모든 쓰기 작업은 서버의 `service_role`만 수행합니다. `SUPABASE_SERVICE_ROLE_KEY`는 `NEXT_PUBLIC_` 접두사를 사용하지 않으며 브라우저 코드에서 참조하지 않습니다.

## 검증

로컬 PostgreSQL 호환 엔진에서 전체 마이그레이션을 처음부터 실행한 뒤 다음을 자동 검증합니다.

```powershell
npm.cmd run db:validate
```

검증 항목은 날짜 경계, 서울 시간대, 최초 수집일 불변성, 중복 방지, AI 데이터 분리, 신규 데이터 소스 확장, RLS 활성화입니다.
