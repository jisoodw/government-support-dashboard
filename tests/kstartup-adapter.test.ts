import assert from "node:assert/strict";
import test from "node:test";
import {
  KSTARTUP_API_BASE_URL,
  KstartupAdapter,
  KstartupAdapterError,
  htmlToPlainText,
  parseKstartupApplicationPeriod,
  type KstartupRawItem,
} from "../lib/sources/kstartup.ts";

const officialItem: KstartupRawItem = {
  aply_excl_trgt_ctnt: null,
  aply_mthd_eml_rcpt_istc: "apply@example.test",
  aply_mthd_etc_istc: null,
  aply_mthd_fax_rcpt_istc: null,
  aply_mthd_onli_rcpt_istc: "https://apply.example.test/form",
  aply_mthd_pssr_rcpt_istc: null,
  aply_mthd_vst_rcpt_istc: null,
  aply_trgt: "대학생,일반인",
  aply_trgt_ctnt: "<p>예비창업자 &amp; 7년 이내 기업</p>",
  biz_aply_url: null,
  biz_enyy: "예비창업자,7년미만",
  biz_gdnc_url: "www.example.test/guide",
  biz_pbanc_nm: "K-Startup 실제 필드 공고",
  biz_prch_dprt_nm: "창업지원부",
  biz_trgt_age: "만 20세 이상",
  detl_pg_url:
    "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=178875",
  id: 1,
  intg_pbanc_biz_nm: "통합 사업명",
  intg_pbanc_yn: "Y",
  pbanc_ctnt: "<div>첫 문단</div><p>둘째 문단<br>다음 줄</p>",
  pbanc_ntrp_nm: "창업진흥원장",
  pbanc_rcpt_bgng_dt: "20260811",
  pbanc_rcpt_end_dt: "20260831",
  pbanc_sn: 178875,
  prch_cnpl_no: "1357",
  prfn_matr: null,
  rcrt_prgs_yn: "Y",
  sprv_inst: "공공기관",
  supt_biz_clsfc: "사업화",
  supt_regin: "전국",
};

function officialResponse(items: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    currentCount: items.length,
    data: items,
    matchCount: 29_740,
    page: 1,
    perPage: 5,
    totalCount: 29_740,
    ...overrides,
  };
}

test("공식 K-Startup 필드를 추측 없이 공통 모델로 매핑한다", () => {
  const adapter = new KstartupAdapter({ serviceKey: "test" });
  const program = adapter.normalize(officialItem, "2026-08-12T01:00:00.000Z");

  assert.deepEqual(program, {
    source: "kstartup",
    sourceId: "178875",
    title: "K-Startup 실제 필드 공고",
    category: "사업화",
    ministry: null,
    agency: "창업진흥원장",
    description: "첫 문단\n둘째 문단\n다음 줄",
    target: "예비창업자 & 7년 이내 기업",
    region: "전국",
    supportType: null,
    supportAmount: null,
    applicationMethod:
      "이메일: apply@example.test\n온라인: https://apply.example.test/form",
    contactInfo:
      "담당부서: 창업지원부\n연락처: 1357\n안내: https://www.example.test/guide",
    startDate: "2026-08-11T00:00:00+09:00",
    endDate: "2026-08-31T23:59:59+09:00",
    publishedDate: null,
    sourceUpdatedDate: null,
    originalUrl: officialItem.detl_pg_url,
    applicationUrl: "https://apply.example.test/form",
    originalText: officialItem.pbanc_ctnt,
    rawApplicationPeriod: "20260811 ~ 20260831",
    keywords: [],
    isOngoing: false,
    collectedAt: "2026-08-12T01:00:00.000Z",
    lastCollectedAt: "2026-08-12T01:00:00.000Z",
  });
});

test("공식 응답에 없는 등록일·수정일·부처·지원금액을 생성하지 않는다", () => {
  const program = new KstartupAdapter({ serviceKey: "test" }).normalize(
    officialItem,
    "2026-08-12T01:00:00.000Z",
  );
  assert.equal(program.publishedDate, null);
  assert.equal(program.sourceUpdatedDate, null);
  assert.equal(program.ministry, null);
  assert.equal(program.supportAmount, null);
  assert.deepEqual(program.keywords, []);
});

test("신청 시작·종료일과 예외값을 Asia/Seoul 시각으로 안전하게 처리한다", () => {
  assert.deepEqual(parseKstartupApplicationPeriod("20260811", "2026-08-31"), {
    startDate: "2026-08-11T00:00:00+09:00",
    endDate: "2026-08-31T23:59:59+09:00",
    isOngoing: false,
    rawValue: "20260811 ~ 2026-08-31",
  });
  assert.deepEqual(
    parseKstartupApplicationPeriod("2026-08-11 09:30:00", "2026-08-31 18:00:00"),
    {
      startDate: "2026-08-11T09:30:00+09:00",
      endDate: "2026-08-31T18:00:00+09:00",
      isOngoing: false,
      rawValue: "2026-08-11 09:30:00 ~ 2026-08-31 18:00:00",
    },
  );
  assert.deepEqual(parseKstartupApplicationPeriod("상시모집", null), {
    startDate: null,
    endDate: null,
    isOngoing: true,
    rawValue: "상시모집",
  });
  for (const [start, end] of [
    ["접수기간 미정", "별도공지"],
    ["20261340", "20260230"],
    [null, null],
  ]) {
    const period = parseKstartupApplicationPeriod(start, end);
    assert.equal(period.startDate, null);
    assert.equal(period.endDate, null);
    assert.equal(period.isOngoing, false);
  }
});

test("HTML 본문의 구조와 엔티티를 안전한 텍스트로 보존한다", () => {
  assert.equal(
    htmlToPlainText("<div>지원 내용&nbsp;A</div><ul><li>항목 1</li><li>항목 2</li></ul>"),
    "지원 내용 A\n• 항목 1\n• 항목 2",
  );
  assert.equal(htmlToPlainText(null), null);
});

test("실제 top-level pagination 구조와 빈 data 배열을 검증한다", () => {
  const adapter = new KstartupAdapter({ serviceKey: "test" });
  const result = adapter.validate(officialResponse([officialItem]));
  assert.equal(result.items.length, 1);
  assert.equal(result.totalCount, 29_740);
  assert.equal(
    adapter.validate(
      officialResponse([], { currentCount: 0, matchCount: 0, totalCount: 29_740 }),
    ).items.length,
    0,
  );
});

test("잘못된 한 공고는 건너뛰고 나머지 batch와 raw payload를 보존한다", async () => {
  const invalidItem = { ...officialItem, pbanc_sn: null };
  const adapter = new KstartupAdapter({
    serviceKey: "test",
    now: () => new Date("2026-08-12T00:00:00.000Z"),
    fetcher: async () =>
      Response.json(
        officialResponse([officialItem, invalidItem], {
          currentCount: 2,
          perPage: 2,
        }),
      ),
  });
  const result = await adapter.fetchPrograms({ page: 1, pageSize: 2 });

  assert.equal(result.programs.length, 1);
  assert.equal(result.rawRecords.length, 1);
  assert.deepEqual(result.rawRecords[0].rawPayload, officialItem);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].code, "MISSING_SOURCE_ID");
  assert.equal(result.pagination.hasNextPage, true);
});

test("공식 요청 파라미터만 보내고 API Key를 header나 결과에 반환하지 않는다", async () => {
  let requestedUrl: URL | undefined;
  let requestedInit: RequestInit | undefined;
  const adapter = new KstartupAdapter({
    serviceKey: "encoded%2Bkey%3D",
    fetcher: async (input, init) => {
      requestedUrl = new URL(String(input));
      requestedInit = init;
      return Response.json(officialResponse([officialItem]));
    },
  });

  const result = await adapter.fetchPrograms({
    page: 1,
    pageSize: 5,
    category: "사업화",
    recruiting: "Y",
  });
  assert.ok(requestedUrl);
  assert.equal(requestedUrl.origin + requestedUrl.pathname, KSTARTUP_API_BASE_URL);
  assert.equal(requestedUrl.searchParams.get("serviceKey"), "encoded+key=");
  assert.equal(requestedUrl.searchParams.get("page"), "1");
  assert.equal(requestedUrl.searchParams.get("perPage"), "5");
  assert.equal(requestedUrl.searchParams.get("returnType"), "json");
  assert.equal(requestedUrl.searchParams.get("cond[supt_biz_clsfc::LIKE]"), "사업화");
  assert.equal(requestedUrl.searchParams.get("cond[rcrt_prgs_yn::EQ]"), "Y");
  assert.equal((requestedInit?.headers as Record<string, string>).Accept, "application/json");
  assert.doesNotMatch(JSON.stringify(result), /encoded\+key|encoded%2Bkey/u);
});

test("API Key, 인증, rate limit, HTTP, timeout, 빈 응답 오류를 구분한다", async () => {
  await assert.rejects(
    new KstartupAdapter({ serviceKey: "" }).fetch({ page: 1, pageSize: 5 }),
    (error: unknown) =>
      error instanceof KstartupAdapterError && error.code === "MISSING_API_KEY",
  );

  const gatewayCases: Array<[string, KstartupAdapterError["code"]]> = [
    ["30", "AUTHENTICATION_FAILED"],
    ["22", "RATE_LIMITED"],
  ];
  for (const [code, expected] of gatewayCases) {
    const adapter = new KstartupAdapter({
      serviceKey: "test",
      fetcher: async () =>
        Response.json(
          {
            OpenAPI_ServiceResponse: {
              cmmMsgHeader: {
                errMsg: "ERROR",
                returnAuthMsg: "공공데이터포털 오류",
                returnReasonCode: code,
              },
            },
          },
          { status: 500 },
        ),
    });
    await assert.rejects(
      adapter.fetch({ page: 1, pageSize: 5 }),
      (error: unknown) =>
        error instanceof KstartupAdapterError && error.code === expected,
    );
  }

  for (const [status, expected] of [
    [503, "HTTP_ERROR"],
    [429, "RATE_LIMITED"],
  ] as const) {
    const adapter = new KstartupAdapter({
      serviceKey: "test",
      fetcher: async () => new Response("error", { status }),
    });
    await assert.rejects(
      adapter.fetch({ page: 1, pageSize: 5 }),
      (error: unknown) =>
        error instanceof KstartupAdapterError && error.code === expected,
    );
  }

  const timeoutAdapter = new KstartupAdapter({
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
    (error: unknown) =>
      error instanceof KstartupAdapterError && error.code === "TIMEOUT",
  );

  await assert.rejects(
    new KstartupAdapter({
      serviceKey: "test",
      fetcher: async () => new Response("", { status: 200 }),
    }).fetch({ page: 1, pageSize: 5 }),
    (error: unknown) =>
      error instanceof KstartupAdapterError && error.code === "EMPTY_RESPONSE",
  );
});

test("비JSON과 응답 구조 변경, 필수 URL 누락을 구분한다", async () => {
  await assert.rejects(
    new KstartupAdapter({
      serviceKey: "test",
      fetcher: async () => new Response("not-json", { status: 200 }),
    }).fetch({ page: 1, pageSize: 5 }),
    (error: unknown) =>
      error instanceof KstartupAdapterError && error.code === "INVALID_JSON",
  );
  assert.throws(
    () => new KstartupAdapter({ serviceKey: "test" }).validate({ changed: true }),
    (error: unknown) =>
      error instanceof KstartupAdapterError && error.code === "RESPONSE_SCHEMA_CHANGED",
  );
  assert.throws(
    () =>
      new KstartupAdapter({ serviceKey: "test" }).normalize(
        { ...officialItem, detl_pg_url: "not a url" },
        "2026-08-12T00:00:00.000Z",
      ),
    /유효한 HTTP/u,
  );
});

test("Phase 5에서는 한 페이지 최대 20건만 허용한다", async () => {
  await assert.rejects(
    new KstartupAdapter({ serviceKey: "test" }).fetch({ page: 1, pageSize: 21 }),
    /1~20건/u,
  );
});
