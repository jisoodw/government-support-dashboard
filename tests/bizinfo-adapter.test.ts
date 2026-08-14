import assert from "node:assert/strict";
import test from "node:test";
import {
  BIZINFO_API_BASE_URL,
  BizinfoAdapter,
  BizinfoAdapterError,
  htmlToPlainText,
  parseBizinfoApplicationPeriod,
  type BizinfoRawItem,
} from "../lib/sources/bizinfo.ts";

const officialItem: BizinfoRawItem = {
  pblancNm: "지원사업 공고",
  pblancUrl: "https://www.bizinfo.go.kr/example",
  pblancId: "PBLN_TEST_1",
  jrsdInsttNm: "중소벤처기업부",
  excInsttNm: "수행기관",
  bsnsSumryCn: "<div>첫 문단 &amp; 내용</div><p>둘째 문단<br>다음 줄</p>",
  pldirSportRealmLclasCodeNm: "기술",
  creatPnttm: "2026-08-12 09:30:15",
  reqstBeginEndDe: "20260801 ~ 20260831",
  updtPnttm: "2026-08-12 10:30:00",
  trgetNm: "중소기업",
  hashtags: "AI, 기술,AI",
  reqstMthPapersCn: "<p>온라인 신청</p>",
  refrncNm: "담당부서 000-0000",
  rceptEngnHmpgUrl: "https://apply.example.test",
};

function officialResponse(items: unknown, overrides: Record<string, unknown> = {}) {
  return {
    header: { resultCode: "00", resultMsg: "NORMAL SERVICE" },
    body: {
      items: { item: items },
      numOfRows: "10",
      pageNo: "1",
      totalCount: "11",
      ...overrides,
    },
  };
}

test("공식 필드를 공통 GovernmentProgram으로만 매핑한다", () => {
  const adapter = new BizinfoAdapter({ serviceKey: "test" });
  const program = adapter.normalize(officialItem, "2026-08-12T01:00:00.000Z");

  assert.deepEqual(program, {
    source: "bizinfo",
    sourceId: "PBLN_TEST_1",
    title: "지원사업 공고",
    category: "기술",
    ministry: "중소벤처기업부",
    agency: "수행기관",
    description: "첫 문단 & 내용\n둘째 문단\n다음 줄",
    target: "중소기업",
    region: null,
    supportType: null,
    supportAmount: null,
    applicationMethod: "온라인 신청",
    contactInfo: "담당부서 000-0000",
    startDate: "2026-08-01T00:00:00+09:00",
    endDate: "2026-08-31T23:59:59+09:00",
    publishedDate: "2026-08-12",
    sourceUpdatedDate: "2026-08-12T10:30:00+09:00",
    originalUrl: "https://www.bizinfo.go.kr/example",
    applicationUrl: "https://apply.example.test",
    originalText: officialItem.bsnsSumryCn,
    rawApplicationPeriod: "20260801 ~ 20260831",
    keywords: ["AI", "기술"],
    isOngoing: false,
    collectedAt: "2026-08-12T01:00:00.000Z",
    lastCollectedAt: "2026-08-12T01:00:00.000Z",
  });
});

test("신청기간을 안전하게 파싱하고 예외값은 원본만 보존한다", () => {
  assert.deepEqual(parseBizinfoApplicationPeriod("2026.8.1 ~ 2026-08-31"), {
    startDate: "2026-08-01T00:00:00+09:00",
    endDate: "2026-08-31T23:59:59+09:00",
    isOngoing: false,
    rawValue: "2026.8.1 ~ 2026-08-31",
  });
  assert.deepEqual(parseBizinfoApplicationPeriod("상시접수"), {
    startDate: null,
    endDate: null,
    isOngoing: true,
    rawValue: "상시접수",
  });
  for (const value of ["예산소진시까지", "별도공지", "20261340 ~ 20261450", null]) {
    const result = parseBizinfoApplicationPeriod(value);
    assert.equal(result.startDate, null);
    assert.equal(result.endDate, null);
    assert.equal(result.isOngoing, false);
    assert.equal(result.rawValue, value);
  }
});

test("HTML을 의미 있는 줄바꿈과 엔티티를 보존해 텍스트로 변환한다", () => {
  assert.equal(
    htmlToPlainText("<div>지원 내용&nbsp;A</div><ul><li>항목 1</li><li>항목 2</li></ul>"),
    "지원 내용 A\n• 항목 1\n• 항목 2",
  );
  assert.equal(htmlToPlainText(null), null);
});

test("item 한 건과 여러 건, 빈 응답을 공식 구조로 검증한다", () => {
  const adapter = new BizinfoAdapter({ serviceKey: "test" });
  assert.equal(adapter.validate(officialResponse(officialItem)).items.length, 1);
  assert.equal(
    adapter.validate({ response: officialResponse(officialItem) }).items.length,
    1,
  );
  assert.equal(adapter.validate(officialResponse([officialItem, officialItem])).items.length, 2);
  assert.equal(
    adapter.validate({
      header: { resultCode: "00", resultMsg: "OK" },
      body: { items: "", numOfRows: "10", pageNo: "1", totalCount: "0" },
    }).items.length,
    0,
  );
});

test("잘못된 한 건은 건너뛰고 나머지 batch와 원본 payload를 보존한다", async () => {
  const invalidItem = { ...officialItem, pblancId: "" };
  const adapter = new BizinfoAdapter({
    serviceKey: "test",
    now: () => new Date("2026-08-12T00:00:00.000Z"),
    fetcher: async () => Response.json(officialResponse([officialItem, invalidItem])),
  });
  const result = await adapter.fetchPrograms({ page: 1, pageSize: 10 });

  assert.equal(result.programs.length, 1);
  assert.equal(result.rawRecords.length, 1);
  assert.deepEqual(result.rawRecords[0].rawPayload, officialItem);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].code, "MISSING_SOURCE_ID");
  assert.equal(result.pagination.hasNextPage, true);
});

test("공식 요청 파라미터만 사용하고 API Key를 header나 결과에 반환하지 않는다", async () => {
  let requestedUrl: URL | undefined;
  let requestedInit: RequestInit | undefined;
  const adapter = new BizinfoAdapter({
    serviceKey: "encoded%2Bkey%3D",
    fetcher: async (input, init) => {
      requestedUrl = new URL(String(input));
      requestedInit = init;
      return Response.json(officialResponse(officialItem));
    },
  });

  const result = await adapter.fetchPrograms({ page: 1, pageSize: 5, hashtags: "AI" });
  assert.ok(requestedUrl);
  assert.equal(requestedUrl.origin + requestedUrl.pathname, BIZINFO_API_BASE_URL);
  assert.equal(requestedUrl?.searchParams.get("serviceKey"), "encoded+key=");
  assert.equal(requestedUrl?.searchParams.get("dataType"), "json");
  assert.equal(requestedUrl?.searchParams.get("pageNo"), "1");
  assert.equal(requestedUrl?.searchParams.get("numOfRows"), "5");
  assert.equal(requestedUrl?.searchParams.get("hashtags"), "AI");
  assert.equal((requestedInit?.headers as Record<string, string>).Accept, "application/json");
  assert.doesNotMatch(JSON.stringify(result), /encoded\+key|encoded%2Bkey/u);
});

test("API Key 없음, 인증 실패, rate limit, HTTP 오류를 구분한다", async () => {
  await assert.rejects(
    new BizinfoAdapter({ serviceKey: "" }).fetch({ page: 1, pageSize: 5 }),
    (error: unknown) => error instanceof BizinfoAdapterError && error.code === "MISSING_API_KEY",
  );

  const cases: Array<[number, BizinfoAdapterError["code"]]> = [
    [401, "AUTHENTICATION_FAILED"],
    [429, "RATE_LIMITED"],
    [503, "HTTP_ERROR"],
  ];
  for (const [status, code] of cases) {
    const adapter = new BizinfoAdapter({
      serviceKey: "test",
      fetcher: async () => new Response("error", { status }),
    });
    await assert.rejects(
      adapter.fetch({ page: 1, pageSize: 5 }),
      (error: unknown) => error instanceof BizinfoAdapterError && error.code === code,
    );
  }
});

test("timeout, 빈 응답, 비JSON, 응답 구조 변경을 구분한다", async () => {
  const timeoutAdapter = new BizinfoAdapter({
    serviceKey: "test",
    timeoutMs: 5,
    fetcher: async (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  });
  await assert.rejects(
    timeoutAdapter.fetch({ page: 1, pageSize: 5 }),
    (error: unknown) => error instanceof BizinfoAdapterError && error.code === "TIMEOUT",
  );

  for (const [body, code] of [
    ["", "EMPTY_RESPONSE"],
    ["not-json", "INVALID_JSON"],
  ] as const) {
    const adapter = new BizinfoAdapter({
      serviceKey: "test",
      fetcher: async () => new Response(body, { status: 200 }),
    });
    await assert.rejects(
      adapter.fetch({ page: 1, pageSize: 5 }),
      (error: unknown) => error instanceof BizinfoAdapterError && error.code === code,
    );
  }

  assert.throws(
    () => new BizinfoAdapter({ serviceKey: "test" }).validate({ changed: true }),
    (error: unknown) =>
      error instanceof BizinfoAdapterError && error.code === "RESPONSE_SCHEMA_CHANGED",
  );
});

test("Gateway HTTP 200 오류코드도 인증·호출량 오류로 분류한다", () => {
  const adapter = new BizinfoAdapter({ serviceKey: "test" });
  assert.throws(
    () =>
      adapter.validate({
        header: { resultCode: "30", resultMsg: "등록되지 않은 인증키" },
        body: {},
      }),
    (error: unknown) =>
      error instanceof BizinfoAdapterError && error.code === "AUTHENTICATION_FAILED",
  );
  assert.throws(
    () =>
      adapter.validate({
        header: { resultCode: "22", resultMsg: "호출 한도 초과" },
        body: {},
      }),
    (error: unknown) => error instanceof BizinfoAdapterError && error.code === "RATE_LIMITED",
  );
});

test("Phase 3에서는 한 페이지 최대 10건만 요청한다", async () => {
  const adapter = new BizinfoAdapter({ serviceKey: "test" });
  await assert.rejects(
    adapter.fetch({ page: 1, pageSize: 11 }),
    /1~10건/u,
  );
});
