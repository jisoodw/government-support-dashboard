import "server-only";

import type { NormalizedGovernmentProgram } from "../types/government-program.ts";
import type {
  GovernmentProgramSourceAdapter,
  SourceItemIssue,
  SourcePageResult,
  SourceQuery,
} from "./types.ts";

export const KSTARTUP_API_BASE_URL =
  "https://apis.data.go.kr/B552735/kisedKstartupService01/getAnnouncementInformation01";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_SAFE_PAGE_SIZE = 20;

export type KstartupQuery = SourceQuery & {
  integratedAnnouncement?: "Y" | "N";
  integratedBusinessName?: string;
  announcementName?: string;
  category?: string;
  targetContent?: string;
  region?: string;
  receptionStartFrom?: string;
  receptionEndTo?: string;
  target?: string;
  businessAge?: string;
  targetAge?: string;
  preference?: string;
  recruiting?: "Y" | "N";
};

/** 공식 서비스설계서와 실제 getAnnouncementInformation01 응답 필드입니다. */
export type KstartupRawItem = Record<string, unknown> & {
  aply_excl_trgt_ctnt?: unknown;
  aply_mthd_eml_rcpt_istc?: unknown;
  aply_mthd_etc_istc?: unknown;
  aply_mthd_fax_rcpt_istc?: unknown;
  aply_mthd_onli_rcpt_istc?: unknown;
  aply_mthd_pssr_rcpt_istc?: unknown;
  aply_mthd_vst_rcpt_istc?: unknown;
  aply_trgt?: unknown;
  aply_trgt_ctnt?: unknown;
  biz_aply_url?: unknown;
  biz_enyy?: unknown;
  biz_gdnc_url?: unknown;
  biz_pbanc_nm?: unknown;
  biz_prch_dprt_nm?: unknown;
  biz_trgt_age?: unknown;
  detl_pg_url?: unknown;
  id?: unknown;
  intg_pbanc_biz_nm?: unknown;
  intg_pbanc_yn?: unknown;
  pbanc_ctnt?: unknown;
  pbanc_ntrp_nm?: unknown;
  pbanc_rcpt_bgng_dt?: unknown;
  pbanc_rcpt_end_dt?: unknown;
  pbanc_sn?: unknown;
  prch_cnpl_no?: unknown;
  prfn_matr?: unknown;
  rcrt_prgs_yn?: unknown;
  sprv_inst?: unknown;
  supt_biz_clsfc?: unknown;
  supt_regin?: unknown;
};

type ValidatedKstartupResponse = {
  items: KstartupRawItem[];
  page: number;
  pageSize: number;
  totalCount: number;
};

export type KstartupAdapterOptions = {
  serviceKey?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  now?: () => Date;
};

export class KstartupAdapterError extends Error {
  constructor(
    public readonly code:
      | "MISSING_API_KEY"
      | "AUTHENTICATION_FAILED"
      | "RATE_LIMITED"
      | "TIMEOUT"
      | "HTTP_ERROR"
      | "EMPTY_RESPONSE"
      | "INVALID_JSON"
      | "API_ERROR"
      | "RESPONSE_SCHEMA_CHANGED",
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "KstartupAdapterError";
  }
}

export class KstartupAdapter
  implements GovernmentProgramSourceAdapter<KstartupRawItem, KstartupQuery>
{
  readonly source = "kstartup";

  private readonly serviceKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(options: KstartupAdapterOptions = {}) {
    this.serviceKey = options.serviceKey ?? process.env.KSTARTUP_API_KEY;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  async fetch(query: KstartupQuery): Promise<unknown> {
    if (!this.serviceKey?.trim()) {
      throw new KstartupAdapterError(
        "MISSING_API_KEY",
        "KSTARTUP_API_KEY 환경변수가 설정되지 않았습니다.",
      );
    }

    assertQuery(query);

    const url = new URL(KSTARTUP_API_BASE_URL);
    url.searchParams.set("serviceKey", decodeServiceKey(this.serviceKey));
    url.searchParams.set("page", String(query.page));
    url.searchParams.set("perPage", String(query.pageSize));
    url.searchParams.set("returnType", "json");
    setCondition(url, "intg_pbanc_yn::EQ", query.integratedAnnouncement);
    setCondition(url, "intg_pbanc_biz_nm::LIKE", query.integratedBusinessName);
    setCondition(url, "biz_pbanc_nm::LIKE", query.announcementName);
    setCondition(url, "supt_biz_clsfc::LIKE", query.category);
    setCondition(url, "aply_trgt_ctnt::LIKE", query.targetContent);
    setCondition(url, "supt_regin::LIKE", query.region);
    setCondition(url, "pbanc_rcpt_bgng_dt::GTE", query.receptionStartFrom);
    setCondition(url, "pbanc_rcpt_end_dt::LTE", query.receptionEndTo);
    setCondition(url, "aply_trgt::LIKE", query.target);
    setCondition(url, "biz_enyy::LIKE", query.businessAge);
    setCondition(url, "biz_trgt_age::LIKE", query.targetAge);
    setCondition(url, "prfn_matr::LIKE", query.preference);
    setCondition(url, "rcrt_prgs_yn::EQ", query.recruiting);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new KstartupAdapterError(
          "TIMEOUT",
          `K-Startup API가 ${this.timeoutMs}ms 안에 응답하지 않았습니다.`,
          true,
          { cause: error },
        );
      }
      throw new KstartupAdapterError(
        "HTTP_ERROR",
        "K-Startup API에 연결하지 못했습니다.",
        true,
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
    }

    const text = await response.text();
    if (!text.trim()) {
      throw new KstartupAdapterError(
        "EMPTY_RESPONSE",
        "K-Startup API가 빈 응답을 반환했습니다.",
        true,
      );
    }

    const gatewayError = parseGatewayErrorText(text);
    if (gatewayError) throw gatewayError;
    if (response.status === 401 || response.status === 403) {
      throw new KstartupAdapterError(
        "AUTHENTICATION_FAILED",
        "K-Startup API 인증에 실패했습니다. 활용신청 상태와 인증키를 확인해 주세요.",
      );
    }
    if (response.status === 429) {
      throw new KstartupAdapterError(
        "RATE_LIMITED",
        "K-Startup API 호출 한도를 초과했습니다.",
        true,
      );
    }
    if (!response.ok) {
      throw new KstartupAdapterError(
        "HTTP_ERROR",
        `K-Startup API가 HTTP ${response.status} 오류를 반환했습니다.`,
        response.status >= 500,
      );
    }

    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new KstartupAdapterError(
        "INVALID_JSON",
        "K-Startup API 응답이 유효한 JSON이 아닙니다.",
        false,
        { cause: error },
      );
    }
  }

  validate(payload: unknown): ValidatedKstartupResponse {
    if (!isRecord(payload)) {
      throw schemaChanged("응답 최상위 객체가 없습니다.");
    }

    const responseError = parseGatewayErrorObject(payload);
    if (responseError) throw responseError;

    const page = parseNonNegativeInteger(payload.page, "page", 1);
    const pageSize = parseNonNegativeInteger(payload.perPage, "perPage", 1);
    const totalCount = parseNonNegativeInteger(payload.matchCount, "matchCount", 0);
    const currentCount = parseNonNegativeInteger(
      payload.currentCount,
      "currentCount",
      0,
    );

    if (!Array.isArray(payload.data) || !payload.data.every(isRecord)) {
      throw schemaChanged("data 배열을 찾지 못했거나 객체가 아닌 값이 포함되어 있습니다.");
    }
    if (currentCount !== payload.data.length) {
      throw schemaChanged("currentCount와 data 배열 길이가 일치하지 않습니다.");
    }

    return {
      items: payload.data as KstartupRawItem[],
      page,
      pageSize,
      totalCount,
    };
  }

  normalize(
    item: KstartupRawItem,
    collectedAt: string,
  ): NormalizedGovernmentProgram {
    const sourceId = requireField(item.pbanc_sn, "pbanc_sn", "MISSING_SOURCE_ID");
    const title = requireField(item.biz_pbanc_nm, "biz_pbanc_nm", "MISSING_TITLE");
    const originalUrl = normalizeHttpUrl(
      requireField(item.detl_pg_url, "detl_pg_url", "MISSING_ORIGINAL_URL"),
    );
    if (!originalUrl) {
      throw new KstartupItemValidationError(
        "MISSING_ORIGINAL_URL",
        "필수 필드 detl_pg_url이 유효한 HTTP(S) URL이 아닙니다.",
      );
    }

    const period = parseKstartupApplicationPeriod(
      item.pbanc_rcpt_bgng_dt,
      item.pbanc_rcpt_end_dt,
    );
    const originalText = toNullableString(item.pbanc_ctnt);

    return {
      source: "kstartup",
      sourceId,
      title,
      category: toNullableString(item.supt_biz_clsfc),
      ministry: null,
      agency: toNullableString(item.pbanc_ntrp_nm),
      description: htmlToPlainText(originalText),
      target:
        htmlToPlainText(toNullableString(item.aply_trgt_ctnt)) ??
        toNullableString(item.aply_trgt),
      region: toNullableString(item.supt_regin),
      supportType: null,
      supportAmount: null,
      applicationMethod: formatApplicationMethod(item),
      contactInfo: formatContactInfo(item),
      startDate: period.startDate,
      endDate: period.endDate,
      publishedDate: null,
      sourceUpdatedDate: null,
      originalUrl,
      applicationUrl:
        normalizeHttpUrl(toNullableString(item.biz_aply_url)) ??
        normalizeHttpUrl(toNullableString(item.aply_mthd_onli_rcpt_istc)),
      originalText,
      rawApplicationPeriod: period.rawValue,
      keywords: [],
      isOngoing: period.isOngoing,
      collectedAt,
      lastCollectedAt: collectedAt,
    };
  }

  async fetchPrograms(
    query: KstartupQuery,
  ): Promise<SourcePageResult<KstartupRawItem>> {
    const payload = await this.fetch(query);
    const validated = this.validate(payload);
    const collectedAt = this.now().toISOString();
    const programs: NormalizedGovernmentProgram[] = [];
    const rawRecords: SourcePageResult<KstartupRawItem>["rawRecords"] = [];
    const issues: SourceItemIssue[] = [];

    validated.items.forEach((item, index) => {
      try {
        const program = this.normalize(item, collectedAt);
        programs.push(program);
        rawRecords.push({
          sourceId: program.sourceId,
          rawPayload: item,
          fetchedAt: collectedAt,
        });
      } catch (error) {
        if (!(error instanceof KstartupItemValidationError)) throw error;
        issues.push({
          index,
          sourceId: toNullableString(item.pbanc_sn),
          code: error.code,
          message: error.message,
        });
      }
    });

    return {
      programs,
      rawRecords,
      issues,
      pagination: {
        page: validated.page,
        pageSize: validated.pageSize,
        totalCount: validated.totalCount,
        hasNextPage:
          validated.page * validated.pageSize < validated.totalCount,
      },
    };
  }
}

class KstartupItemValidationError extends Error {
  constructor(
    public readonly code: SourceItemIssue["code"],
    message: string,
  ) {
    super(message);
    this.name = "KstartupItemValidationError";
  }
}

export type ParsedKstartupApplicationPeriod = {
  startDate: string | null;
  endDate: string | null;
  isOngoing: boolean;
  rawValue: string | null;
};

export function parseKstartupApplicationPeriod(
  startValue: unknown,
  endValue: unknown,
): ParsedKstartupApplicationPeriod {
  const rawStart = toNullableString(startValue);
  const rawEnd = toNullableString(endValue);
  const rawValue = [rawStart, rawEnd].filter(Boolean).join(" ~ ") || null;
  const isOngoing = [rawStart, rawEnd].some((value) =>
    value ? /상시\s*(접수|모집|신청)?/u.test(value) : false,
  );

  if (isOngoing) {
    return { startDate: null, endDate: null, isOngoing: true, rawValue };
  }

  return {
    startDate: parseKstartupDate(rawStart, false),
    endDate: parseKstartupDate(rawEnd, true),
    isOngoing: false,
    rawValue,
  };
}

export function htmlToPlainText(value: string | null): string | null {
  if (!value) return null;
  const withStructure = value
    .replace(/<\s*br\s*\/?>/giu, "\n")
    .replace(/<\s*\/\s*(p|div|li|tr|h[1-6])\s*>/giu, "\n")
    .replace(/<\s*li(?:\s[^>]*)?>/giu, "• ")
    .replace(/<\s*[^>]+>/gu, "");
  const decoded = decodeHtmlEntities(withStructure);
  const normalized = decoded
    .replace(/\r\n?/gu, "\n")
    .replace(/[\t\f\v ]+/gu, " ")
    .replace(/ *\n */gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return normalized || null;
}

function assertQuery(query: KstartupQuery) {
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError("page는 1 이상의 정수여야 합니다.");
  }
  if (
    !Number.isInteger(query.pageSize) ||
    query.pageSize < 1 ||
    query.pageSize > MAX_SAFE_PAGE_SIZE
  ) {
    throw new RangeError(
      `안전한 검증을 위해 pageSize는 1~${MAX_SAFE_PAGE_SIZE}건만 허용합니다.`,
    );
  }
  for (const value of [query.integratedAnnouncement, query.recruiting]) {
    if (value !== undefined && value !== "Y" && value !== "N") {
      throw new RangeError("Y/N 조건은 Y 또는 N이어야 합니다.");
    }
  }
  for (const value of [query.receptionStartFrom, query.receptionEndTo]) {
    if (value !== undefined && !/^\d{8}$/u.test(value)) {
      throw new RangeError("날짜 검색 조건은 YYYYMMDD 형식이어야 합니다.");
    }
  }
}

function setCondition(url: URL, field: string, value: string | undefined) {
  if (value?.trim()) url.searchParams.set(`cond[${field}]`, value.trim());
}

function decodeServiceKey(key: string): string {
  const trimmed = key.trim();
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNullableString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = String(value).trim();
  return normalized || null;
}

function parseNonNegativeInteger(
  value: unknown,
  field: string,
  minimum: 0 | 1,
): number {
  const parsed = Number(toNullableString(value));
  if (!Number.isInteger(parsed) || parsed < minimum) {
    throw schemaChanged(`${field}가 ${minimum} 이상의 정수가 아닙니다.`);
  }
  return parsed;
}

function parseGatewayErrorObject(
  payload: Record<string, unknown>,
): KstartupAdapterError | null {
  const serviceResponse = payload.OpenAPI_ServiceResponse;
  if (!isRecord(serviceResponse) || !isRecord(serviceResponse.cmmMsgHeader)) {
    return null;
  }
  const header = serviceResponse.cmmMsgHeader;
  const code = toNullableString(header.returnReasonCode);
  const message =
    toNullableString(header.returnAuthMsg) ??
    toNullableString(header.errMsg) ??
    "공공데이터포털 오류";
  return code ? mapGatewayCode(code, message) : null;
}

function parseGatewayErrorText(text: string): KstartupAdapterError | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (isRecord(parsed)) {
      const error = parseGatewayErrorObject(parsed);
      if (error) return error;
    }
  } catch {
    // JSON이 아닌 gateway XML도 아래에서 처리합니다.
  }

  const code = text.match(
    /<returnReasonCode>\s*([^<]+)\s*<\/returnReasonCode>/iu,
  )?.[1];
  const message =
    text.match(/<returnAuthMsg>\s*([^<]+)\s*<\/returnAuthMsg>/iu)?.[1] ??
    text.match(/<errMsg>\s*([^<]+)\s*<\/errMsg>/iu)?.[1];
  return code
    ? mapGatewayCode(code.trim(), message?.trim() ?? "공공데이터포털 오류")
    : null;
}

function mapGatewayCode(code: string, message: string): KstartupAdapterError {
  if (["20", "30", "31", "32"].includes(code)) {
    return new KstartupAdapterError("AUTHENTICATION_FAILED", message);
  }
  if (["22", "23"].includes(code)) {
    return new KstartupAdapterError("RATE_LIMITED", message, true);
  }
  if (code === "05") {
    return new KstartupAdapterError("TIMEOUT", message, true);
  }
  return new KstartupAdapterError("API_ERROR", message, code === "01");
}

function schemaChanged(detail: string): KstartupAdapterError {
  return new KstartupAdapterError(
    "RESPONSE_SCHEMA_CHANGED",
    `K-Startup API 응답 구조가 공식 명세와 다릅니다: ${detail}`,
  );
}

function requireField(
  value: unknown,
  field: string,
  code: SourceItemIssue["code"],
): string {
  const normalized = toNullableString(value);
  if (!normalized) {
    throw new KstartupItemValidationError(code, `필수 필드 ${field}가 없습니다.`);
  }
  return normalized;
}

function parseKstartupDate(value: string | null, endOfDay: boolean): string | null {
  if (!value || /미정|별도\s*공지|예산\s*소진/u.test(value)) return null;
  const match = value.match(
    /^(\d{4})[-./]?(\d{2})[-./]?(\d{2})(?:[ T](\d{2}):?(\d{2})(?::?(\d{2}))?)?/u,
  );
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const hour = Number(match[4] ?? (endOfDay ? "23" : "0"));
  const minute = Number(match[5] ?? (endOfDay ? "59" : "0"));
  const second = Number(match[6] ?? (endOfDay ? "59" : "0"));
  if (hour > 23 || minute > 59 || second > 59) return null;

  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+09:00`;
}

function formatApplicationMethod(item: KstartupRawItem): string | null {
  const methods = [
    ["방문", item.aply_mthd_vst_rcpt_istc],
    ["우편", item.aply_mthd_pssr_rcpt_istc],
    ["팩스", item.aply_mthd_fax_rcpt_istc],
    ["이메일", item.aply_mthd_eml_rcpt_istc],
    ["온라인", item.aply_mthd_onli_rcpt_istc],
    ["기타", item.aply_mthd_etc_istc],
  ] as const;
  const lines = methods.flatMap(([label, value]) => {
    const text = htmlToPlainText(toNullableString(value));
    return text ? [`${label}: ${text}`] : [];
  });
  return lines.length > 0 ? lines.join("\n") : null;
}

function formatContactInfo(item: KstartupRawItem): string | null {
  const department = toNullableString(item.biz_prch_dprt_nm);
  const phone = toNullableString(item.prch_cnpl_no);
  const guideUrl = normalizeHttpUrl(toNullableString(item.biz_gdnc_url));
  const lines = [
    department ? `담당부서: ${department}` : null,
    phone ? `연락처: ${phone}` : null,
    guideUrl ? `안내: ${guideUrl}` : null,
  ].filter((value): value is string => value !== null);
  return lines.length > 0 ? lines.join("\n") : null;
}

function normalizeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  const candidate = /^https?:\/\//iu.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return value.replace(/&(#\d+|#x[\da-f]+|\w+);/giu, (entity, token: string) => {
    if (token.startsWith("#x")) {
      const point = Number.parseInt(token.slice(2), 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    if (token.startsWith("#")) {
      const point = Number.parseInt(token.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    return named[token.toLowerCase()] ?? entity;
  });
}
