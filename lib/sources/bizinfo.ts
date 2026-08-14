import "server-only";

import type { NormalizedGovernmentProgram } from "../types/government-program.ts";
import type {
  GovernmentProgramSourceAdapter,
  SourceItemIssue,
  SourcePageResult,
  SourceQuery,
} from "./types.ts";

export const BIZINFO_API_BASE_URL =
  "https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TEST_PAGE_SIZE = 10;

export type BizinfoQuery = SourceQuery & {
  categoryId?: string;
  hashtags?: string;
  announcementId?: string;
  registeredDate?: string;
  updatedAt?: string;
};

/** 공공데이터포털 Swagger에 명시된 기업마당 공고 item 필드입니다. */
export type BizinfoRawItem = Record<string, unknown> & {
  pblancNm?: unknown;
  pblancUrl?: unknown;
  pblancId?: unknown;
  jrsdInsttNm?: unknown;
  excInsttNm?: unknown;
  bsnsSumryCn?: unknown;
  pldirSportRealmLclasCodeNm?: unknown;
  creatPnttm?: unknown;
  reqstBeginEndDe?: unknown;
  updtPnttm?: unknown;
  trgetNm?: unknown;
  inqireCo?: unknown;
  flpthNm?: unknown;
  fileNm?: unknown;
  printFlpthNm?: unknown;
  printFileNm?: unknown;
  hashtags?: unknown;
  reqstMthPapersCn?: unknown;
  refrncNm?: unknown;
  rceptEngnHmpgUrl?: unknown;
};

type ValidatedBizinfoResponse = {
  items: BizinfoRawItem[];
  page: number;
  pageSize: number;
  totalCount: number;
};

export type BizinfoAdapterOptions = {
  serviceKey?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  now?: () => Date;
};

export class BizinfoAdapterError extends Error {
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
    this.name = "BizinfoAdapterError";
  }
}

export class BizinfoAdapter
  implements GovernmentProgramSourceAdapter<BizinfoRawItem, BizinfoQuery>
{
  readonly source = "bizinfo";

  private readonly serviceKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(options: BizinfoAdapterOptions = {}) {
    this.serviceKey = options.serviceKey ?? process.env.BIZINFO_API_KEY;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  async fetch(query: BizinfoQuery): Promise<unknown> {
    if (!this.serviceKey?.trim()) {
      throw new BizinfoAdapterError(
        "MISSING_API_KEY",
        "BIZINFO_API_KEY 환경변수가 설정되지 않았습니다.",
      );
    }

    assertQuery(query);

    const url = new URL(BIZINFO_API_BASE_URL);
    url.searchParams.set("serviceKey", decodeServiceKey(this.serviceKey));
    url.searchParams.set("dataType", "json");
    url.searchParams.set("pageNo", String(query.page));
    url.searchParams.set("numOfRows", String(query.pageSize));
    setOptionalParam(url, "searchLclasId", query.categoryId);
    setOptionalParam(url, "hashtags", query.hashtags);
    setOptionalParam(url, "pblancId", query.announcementId);
    setOptionalParam(url, "registDe", query.registeredDate);
    setOptionalParam(url, "updtPnttm", query.updatedAt);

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
        throw new BizinfoAdapterError(
          "TIMEOUT",
          `기업마당 API가 ${this.timeoutMs}ms 안에 응답하지 않았습니다.`,
          true,
          { cause: error },
        );
      }
      throw new BizinfoAdapterError(
        "HTTP_ERROR",
        "기업마당 API에 연결하지 못했습니다.",
        true,
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 401 || response.status === 403) {
      throw new BizinfoAdapterError(
        "AUTHENTICATION_FAILED",
        "기업마당 API 인증에 실패했습니다. 활용신청 상태와 인증키를 확인해 주세요.",
      );
    }
    if (response.status === 429) {
      throw new BizinfoAdapterError(
        "RATE_LIMITED",
        "기업마당 API 호출 한도를 초과했습니다.",
        true,
      );
    }
    if (!response.ok) {
      throw new BizinfoAdapterError(
        "HTTP_ERROR",
        `기업마당 API가 HTTP ${response.status} 오류를 반환했습니다.`,
        response.status >= 500,
      );
    }

    const text = await response.text();
    if (!text.trim()) {
      throw new BizinfoAdapterError(
        "EMPTY_RESPONSE",
        "기업마당 API가 빈 응답을 반환했습니다.",
        true,
      );
    }

    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      // Gateway는 일부 오류를 HTTP 200 + XML로 반환할 수 있습니다.
      const gatewayError = parseGatewayErrorText(text);
      if (gatewayError) throw gatewayError;
      throw new BizinfoAdapterError(
        "INVALID_JSON",
        "기업마당 API 응답이 유효한 JSON이 아닙니다.",
        false,
        { cause: error },
      );
    }
  }

  validate(payload: unknown): ValidatedBizinfoResponse {
    if (!isRecord(payload)) {
      throw schemaChanged("응답 최상위 객체가 없습니다.");
    }

    // 실제 공공데이터포털 응답은 Swagger 모델의 header/body를 response로 한 번 감쌉니다.
    // 포털 문서 예시 형태도 회귀 테스트할 수 있도록 두 형태를 명시적으로 허용합니다.
    const root = isRecord(payload.response) ? payload.response : payload;
    const header = root.header;
    const body = root.body;
    if (!isRecord(header) || !isRecord(body)) {
      throw schemaChanged("공식 header/body 응답 구조를 찾지 못했습니다.");
    }

    const resultCode = toNullableString(header.resultCode);
    const resultMessage = toNullableString(header.resultMsg) ?? "알 수 없는 API 오류";
    if (resultCode && !isSuccessCode(resultCode)) {
      throw mapGatewayCode(resultCode, resultMessage);
    }

    const page = parseNonNegativeInteger(body.pageNo, "body.pageNo");
    const pageSize = parseNonNegativeInteger(body.numOfRows, "body.numOfRows");
    const totalCount = parseNonNegativeInteger(body.totalCount, "body.totalCount");
    const itemsContainer = body.items;

    if (itemsContainer == null || itemsContainer === "") {
      return { items: [], page, pageSize, totalCount };
    }
    if (!isRecord(itemsContainer) || !("item" in itemsContainer)) {
      throw schemaChanged("body.items.item 필드를 찾지 못했습니다.");
    }

    const rawItems = itemsContainer.item;
    const itemArray = Array.isArray(rawItems) ? rawItems : [rawItems];
    if (!itemArray.every(isRecord)) {
      throw schemaChanged("body.items.item에 객체가 아닌 값이 포함되어 있습니다.");
    }

    return {
      items: itemArray as BizinfoRawItem[],
      page,
      pageSize,
      totalCount,
    };
  }

  normalize(
    item: BizinfoRawItem,
    collectedAt: string,
  ): NormalizedGovernmentProgram {
    const sourceId = requireField(item.pblancId, "pblancId", "MISSING_SOURCE_ID");
    const title = requireField(item.pblancNm, "pblancNm", "MISSING_TITLE");
    const originalUrl = requireField(
      item.pblancUrl,
      "pblancUrl",
      "MISSING_ORIGINAL_URL",
    );
    const applicationPeriod = toNullableString(item.reqstBeginEndDe);
    const parsedPeriod = parseBizinfoApplicationPeriod(applicationPeriod);

    return {
      source: "bizinfo",
      sourceId,
      title,
      category: toNullableString(item.pldirSportRealmLclasCodeNm),
      ministry: toNullableString(item.jrsdInsttNm),
      agency: toNullableString(item.excInsttNm),
      description: htmlToPlainText(toNullableString(item.bsnsSumryCn)),
      target: toNullableString(item.trgetNm),
      region: null,
      supportType: null,
      supportAmount: null,
      applicationMethod: htmlToPlainText(toNullableString(item.reqstMthPapersCn)),
      contactInfo: htmlToPlainText(toNullableString(item.refrncNm)),
      startDate: parsedPeriod.startDate,
      endDate: parsedPeriod.endDate,
      publishedDate: parseOfficialDate(item.creatPnttm),
      sourceUpdatedDate: parseOfficialTimestamp(item.updtPnttm),
      originalUrl,
      applicationUrl: toNullableString(item.rceptEngnHmpgUrl),
      originalText: toNullableString(item.bsnsSumryCn),
      rawApplicationPeriod: applicationPeriod,
      keywords: parseKeywords(item.hashtags),
      isOngoing: parsedPeriod.isOngoing,
      collectedAt,
      lastCollectedAt: collectedAt,
    };
  }

  async fetchPrograms(
    query: BizinfoQuery,
  ): Promise<SourcePageResult<BizinfoRawItem>> {
    const payload = await this.fetch(query);
    const validated = this.validate(payload);
    const collectedAt = this.now().toISOString();
    const programs: NormalizedGovernmentProgram[] = [];
    const rawRecords: SourcePageResult<BizinfoRawItem>["rawRecords"] = [];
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
        if (!(error instanceof BizinfoItemValidationError)) throw error;
        issues.push({
          index,
          sourceId: toNullableString(item.pblancId),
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

class BizinfoItemValidationError extends Error {
  constructor(
    public readonly code: SourceItemIssue["code"],
    message: string,
  ) {
    super(message);
    this.name = "BizinfoItemValidationError";
  }
}

export type ParsedApplicationPeriod = {
  startDate: string | null;
  endDate: string | null;
  isOngoing: boolean;
  rawValue: string | null;
};

export function parseBizinfoApplicationPeriod(
  value: string | null,
): ParsedApplicationPeriod {
  const rawValue = value?.trim() || null;
  if (!rawValue) {
    return { startDate: null, endDate: null, isOngoing: false, rawValue };
  }

  if (/상시\s*(접수|모집|신청)?/u.test(rawValue)) {
    return { startDate: null, endDate: null, isOngoing: true, rawValue };
  }

  const matches = Array.from(
    rawValue.matchAll(/(?<!\d)(\d{4})[.\-/년\s]*(\d{1,2})[.\-/월\s]*(\d{1,2})(?:일)?(?!\d)/gu),
  );
  if (matches.length < 2) {
    return { startDate: null, endDate: null, isOngoing: false, rawValue };
  }

  const start = toValidDateParts(matches[0]);
  const end = toValidDateParts(matches[1]);
  if (!start || !end) {
    return { startDate: null, endDate: null, isOngoing: false, rawValue };
  }

  return {
    startDate: `${start}T00:00:00+09:00`,
    endDate: `${end}T23:59:59+09:00`,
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
    .replace(/[\t\f\v ]+/gu, " ")
    .replace(/ *\n */gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return normalized || null;
}

function assertQuery(query: BizinfoQuery) {
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError("page는 1 이상의 정수여야 합니다.");
  }
  if (
    !Number.isInteger(query.pageSize) ||
    query.pageSize < 1 ||
    query.pageSize > MAX_TEST_PAGE_SIZE
  ) {
    throw new RangeError(
      `Phase 3 pageSize는 1~${MAX_TEST_PAGE_SIZE}건만 허용합니다.`,
    );
  }
}

function setOptionalParam(url: URL, name: string, value: string | undefined) {
  if (value?.trim()) url.searchParams.set(name, value.trim());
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

function parseNonNegativeInteger(value: unknown, field: string): number {
  const parsed = Number(toNullableString(value));
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw schemaChanged(`${field}가 0 이상의 정수가 아닙니다.`);
  }
  return parsed;
}

function isSuccessCode(code: string): boolean {
  return code === "00" || code === "0";
}

function mapGatewayCode(code: string, message: string): BizinfoAdapterError {
  if (["20", "30", "31"].includes(code)) {
    return new BizinfoAdapterError("AUTHENTICATION_FAILED", message);
  }
  if (["22", "23"].includes(code)) {
    return new BizinfoAdapterError("RATE_LIMITED", message, true);
  }
  if (code === "05") {
    return new BizinfoAdapterError("TIMEOUT", message, true);
  }
  return new BizinfoAdapterError("API_ERROR", message, code === "01");
}

function parseGatewayErrorText(text: string): BizinfoAdapterError | null {
  const code = text.match(/<returnReasonCode>\s*([^<]+)\s*<\/returnReasonCode>/iu)?.[1];
  const message =
    text.match(/<returnAuthMsg>\s*([^<]+)\s*<\/returnAuthMsg>/iu)?.[1] ??
    text.match(/<resultMsg>\s*([^<]+)\s*<\/resultMsg>/iu)?.[1];
  return code ? mapGatewayCode(code.trim(), message?.trim() ?? "공공데이터포털 오류") : null;
}

function schemaChanged(detail: string): BizinfoAdapterError {
  return new BizinfoAdapterError(
    "RESPONSE_SCHEMA_CHANGED",
    `기업마당 API 응답 구조가 공식 명세와 다릅니다: ${detail}`,
  );
}

function requireField(
  value: unknown,
  field: string,
  code: SourceItemIssue["code"],
): string {
  const normalized = toNullableString(value);
  if (!normalized) {
    throw new BizinfoItemValidationError(code, `필수 필드 ${field}가 없습니다.`);
  }
  return normalized;
}

function parseOfficialDate(value: unknown): string | null {
  const text = toNullableString(value);
  if (!text) return null;
  const match = text.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})/u);
  if (!match) return null;
  return toValidDateParts(match);
}

function parseOfficialTimestamp(value: unknown): string | null {
  const text = toNullableString(value);
  if (!text) return null;
  const match = text.match(
    /^(\d{4})[-./]?(\d{2})[-./]?(\d{2})(?:[ T](\d{2}):?(\d{2})(?::?(\d{2}))?)?/u,
  );
  if (!match) return null;
  const date = toValidDateParts(match);
  if (!date) return null;
  const hour = Number(match[4] ?? "0");
  const minute = Number(match[5] ?? "0");
  const second = Number(match[6] ?? "0");
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${date}T${pad(hour)}:${pad(minute)}:${pad(second)}+09:00`;
}

function toValidDateParts(match: ArrayLike<string>): string | null {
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
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseKeywords(value: unknown): string[] {
  const text = toNullableString(value);
  if (!text) return [];
  return Array.from(
    new Set(
      text
        .split(/[,#|]/u)
        .map((keyword) => keyword.trim())
        .filter(Boolean),
    ),
  );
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
