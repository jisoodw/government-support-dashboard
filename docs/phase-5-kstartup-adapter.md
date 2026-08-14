# Phase 5 · K-Startup Adapter

## 공식 데이터 소스

- 제공기관: 창업진흥원
- 데이터셋: `창업진흥원_K-Startup(사업소개,사업공고,콘텐츠 등)_조회서비스`
- 공공데이터포털 데이터셋 ID: `15125364`
- Base URL: `https://apis.data.go.kr/B552735/kisedKstartupService01`
- 공고 endpoint: `GET /getAnnouncementInformation01`
- 인증: query parameter `serviceKey`
- pagination: `page`, `perPage`
- 응답 형식: `returnType=json`
- 응답 구조: `currentCount`, `data`, `matchCount`, `page`, `perPage`, `totalCount`

공식 서비스설계서 v2.0, 공공데이터포털 Swagger, 실제 5건 응답을 함께 확인했습니다.

## 핵심 매핑

| GovernmentProgram | K-Startup 공식 필드 | 처리 |
| --- | --- | --- |
| source | - | `kstartup` |
| source_id | `pbanc_sn` | 공고 일련번호 |
| title | `biz_pbanc_nm` | 지원 사업 공고 명 |
| category | `supt_biz_clsfc` | 지원 분야 |
| ministry | - | 공식 필드가 없어 `null` |
| agency | `pbanc_ntrp_nm` | 공식 명칭: 창업 지원 기관명 |
| description | `pbanc_ctnt` | HTML을 안전한 텍스트로 변환 |
| target | `aply_trgt_ctnt`, `aply_trgt` | 상세 신청대상을 우선 사용 |
| region | `supt_regin` | 지역명 |
| start_date | `pbanc_rcpt_bgng_dt` | Asia/Seoul 시작 시각 |
| end_date | `pbanc_rcpt_end_dt` | Asia/Seoul 종료 시각 |
| published_date | - | 공고 API에 등록일 필드가 없어 `null` |
| updated_date | - | 공고 API에 수정일 필드가 없어 `null` |
| original_url | `detl_pg_url` | K-Startup 상세페이지 |
| application_url | `biz_aply_url` 또는 온라인 접수 설명의 URL | 유효한 HTTP(S) URL만 사용 |
| original_text | `pbanc_ctnt` | 원본 문자열 보존 |
| keywords | - | 공식 필드가 없어 빈 배열 |

`sprv_inst`는 공식 명세상 “주관 기관”이지만 실제 값은 `공공기관`, `민간` 같은 기관
유형이므로 기관명으로 사용하지 않습니다. `pbanc_ntrp_nm`도 장관명·기관장명·기업명 등
원본 값을 그대로 보존하며 소관부처를 추론하지 않습니다.

## 날짜와 본문

- `YYYYMMDD`, `YYYY-MM-DD`, 날짜+시간 형식을 지원합니다.
- 날짜만 있는 시작일은 `00:00:00+09:00`, 종료일은 `23:59:59+09:00`입니다.
- 상시모집은 `is_ongoing=true`, 공통 날짜는 `null`입니다.
- 미정, 별도공지, 잘못된 날짜는 공통 날짜를 `null`로 두고 원본 기간 문자열을 보존합니다.
- HTML 태그는 문단과 줄바꿈 의미를 유지해 텍스트로 변환하며 `original_text`와 raw payload는
  변형하지 않습니다.

## 오류 처리

API Key 누락, 인증 실패, rate limit, timeout, HTTP 오류, 빈 응답, 비JSON, gateway JSON/XML
오류, 응답 구조 변경을 구분합니다. 필수 ID·제목·상세 URL이 없는 개별 공고는 issue로 남기고
나머지 batch는 계속 처리합니다.

## 실제 검증 결과

- 실제 5건: normalize 5 / raw payload 5 / issue 0
- 실제 20건 확대: normalize 20 / 고유 source ID 20 / raw payload 20 / issue 0
- API match count: 29,740건 (검증 시점 응답)
- Supabase 저장: 0건
- 기존 기업마당 DB: 20건 유지

Phase 5에서는 조회와 normalize만 수행하며 K-Startup DB 저장과 Dashboard 통합은 Phase 6 범위입니다.
