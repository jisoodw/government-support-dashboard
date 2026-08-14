import { connection } from "next/server";
import { ProgramListShell } from "@/components/program-list-shell";
import { PROGRAM_CATEGORIES, type ProgramCategory } from "@/lib/classification/rules";
import {
  getProgramsPage,
  type ProgramListQuery,
  type ProgramSort,
  type ProgramStatus,
} from "@/lib/programs/get-programs-page";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ProgramsPage({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const query = parseQuery(params);
  let loadError = false;
  let data = null;
  try {
    data = await getProgramsPage(query);
  } catch (error) {
    console.error("지원사업 목록 조회 실패", error);
    loadError = true;
  }
  return <ProgramListShell data={data} query={query} loadError={loadError} />;
}

function parseQuery(params: Record<string, string | string[] | undefined>): ProgramListQuery {
  const value = (key: string) => {
    const current = params[key];
    return Array.isArray(current) ? current[0] : current;
  };
  const page = positiveInteger(value("page"), 1);
  const pageSize = value("size") === "50" ? 50 : 20;
  const sourceValue = value("source");
  const source = sourceValue === "bizinfo" || sourceValue === "kstartup"
    ? sourceValue : undefined;
  const categoryValue = value("category");
  const category = PROGRAM_CATEGORIES.includes(categoryValue as ProgramCategory)
    ? categoryValue as ProgramCategory : undefined;
  const statusValue = value("status");
  const status: ProgramStatus = ["active", "closing-soon", "closed"].includes(statusValue ?? "")
    ? statusValue as ProgramStatus : "all";
  const sort: ProgramSort = value("sort") === "deadline" ? "deadline" : "latest";
  return {
    page,
    pageSize,
    source,
    category,
    status,
    sort,
    search: value("q")?.trim().slice(0, 100) || undefined,
  };
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
