# Phase 3 · 기업마당 공공데이터포털 Adapter

## 공식 명세

- 서비스: 중소벤처기업부 `중소기업 지원사업 공고 조회 서비스`
- 공공데이터포털 데이터 ID: `15157820`
- Base URL: `https://apis.data.go.kr/1421000/bizinfo`
- Operation: `GET /pblancBsnsService`
- 형식: JSON 또는 XML (`dataType=json` 사용)

Swagger의 response model은 `header/body`를 표시하지만 실제 호출 결과는 이를
`response` 객체로 한 번 감싼 `response.header/response.body` 형태임을 확인했습니다.
Adapter는 실제 구조와 Swagger 예시 구조를 명시적으로 검증합니다.

공식 Swagger에서 확인한 요청 파라미터만 사용합니다.

| 파라미터 | 용도 |
| --- | --- |
| `serviceKey` | 공공데이터포털 인증키, 필수 |
| `dataType` | 응답 형식 |
| `pageNo` | 페이지 번호 |
| `numOfRows` | 페이지당 결과 수 |
| `searchLclasId` | 분야 |
| `hashtags` | 해시태그 |
| `pblancId` | 공고 ID |
| `registDe` | 등록일자 |
| `updtPnttm` | 수정일자 |

## 공식 응답 매핑

| 공식 필드 | 공통 필드 | 처리 |
| --- | --- | --- |
| `pblancId` | `sourceId` | 필수 |
| `pblancNm` | `title` | 필수 |
| `pblancUrl` | `originalUrl` | 필수 |
| `jrsdInsttNm` | `ministry` | 그대로 |
| `excInsttNm` | `agency` | 그대로 |
| `bsnsSumryCn` | `description`, `originalText` | 화면용 텍스트와 원문 분리 |
| `pldirSportRealmLclasCodeNm` | `category` | 그대로 |
| `creatPnttm` | `publishedDate` | 공식 등록일의 날짜 |
| `reqstBeginEndDe` | `startDate`, `endDate`, `rawApplicationPeriod` | 안전하게 파싱하고 원문도 함께 반환 |
| `updtPnttm` | `sourceUpdatedDate` | 공식 수정 시각 |
| `trgetNm` | `target` | 그대로 |
| `hashtags` | `keywords` | 구분자 분리, 중복 제거 |
| `reqstMthPapersCn` | `applicationMethod` | HTML을 텍스트로 정규화 |
| `refrncNm` | `contactInfo` | 그대로 |
| `rceptEngnHmpgUrl` | `applicationUrl` | 그대로 |

공식 응답에 없는 `region`, `supportType`, `supportAmount`는 `null`입니다. `inqireCo`는 공식 기업마당 설명상 조회수이므로 지원정보 필드로 잘못 매핑하지 않습니다.

## 안전장치

- `lib/sources/bizinfo.ts`는 `server-only` 모듈입니다.
- 키는 루트 `.env.local`의 `BIZINFO_API_KEY`에서만 읽습니다.
- 요청 URL이나 키를 로그 또는 반환 객체에 포함하지 않습니다.
- Phase 3 실제 검증은 한 번에 최대 10건으로 제한합니다.
- 응답 한 건의 필수 필드가 잘못되어도 다른 공고는 변환합니다.
- 원본 item 객체는 `rawRecords[].rawPayload`에 그대로 보존합니다.
- DB 저장은 수행하지 않습니다.

## 명령어

```powershell
npm.cmd run test:bizinfo
npm.cmd run bizinfo:verify
```

두 번째 명령은 `.env.local`에 유효한 `BIZINFO_API_KEY`가 있어야 실제 5건을 요청합니다.
