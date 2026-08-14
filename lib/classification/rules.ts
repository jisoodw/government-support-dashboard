import type { NormalizedGovernmentProgram } from "../types/government-program";

export const CLASSIFICATION_RULE_VERSION = "mvp-1.0";

export const PROGRAM_CATEGORIES = [
  "AX",
  "AI",
  "R&D",
  "바우처",
  "수출",
  "창업",
  "판로",
  "고용",
  "시설",
  "정책자금",
  "디지털전환",
  "사업화",
  "기타",
] as const;

export type ProgramCategory = (typeof PROGRAM_CATEGORIES)[number];

type Rule = {
  category: Exclude<ProgramCategory, "기타">;
  patterns: RegExp[];
};

const RULES: Rule[] = [
  { category: "AX", patterns: [/(^|[^a-z])ax([^a-z]|$)/iu, /ai\s*전환/iu, /인공지능\s*전환/iu] },
  { category: "AI", patterns: [/(^|[^a-z])ai([^a-z]|$)/iu, /인공지능/iu, /생성형\s*ai/iu, /머신러닝/iu] },
  { category: "R&D", patterns: [/(^|[^a-z])r\s*[&·]?\s*d([^a-z]|$)/iu, /연구\s*개발/iu, /기술\s*개발/iu] },
  { category: "바우처", patterns: [/바우처/iu] },
  { category: "수출", patterns: [/수출/iu, /해외\s*진출/iu, /글로벌/iu] },
  { category: "창업", patterns: [/창업/iu, /예비\s*창업/iu, /초기\s*창업/iu, /창업\s*기업/iu] },
  { category: "판로", patterns: [/판로/iu, /유통/iu, /구매\s*상담/iu] },
  { category: "고용", patterns: [/고용/iu, /채용/iu, /인건비/iu, /일자리/iu] },
  { category: "시설", patterns: [/시설/iu, /설비/iu, /장비/iu] },
  { category: "정책자금", patterns: [/정책\s*자금/iu, /융자/iu, /대출/iu] },
  { category: "디지털전환", patterns: [/디지털\s*전환/iu, /(^|[^a-z])dx([^a-z]|$)/iu, /스마트화/iu] },
  { category: "사업화", patterns: [/사업화/iu, /상용화/iu, /실증/iu] },
];

export function classifyProgram(
  program: Pick<NormalizedGovernmentProgram, "title" | "category" | "description" | "keywords">,
): ProgramCategory[] {
  const haystack = [
    program.title,
    program.category,
    program.description,
    ...program.keywords,
  ].filter(Boolean).join(" \n ");
  const categories = RULES.flatMap((rule) =>
    rule.patterns.some((pattern) => pattern.test(haystack)) ? [rule.category] : [],
  );
  return categories.length > 0 ? categories : ["기타"];
}
