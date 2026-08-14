"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Header } from "@/components/header";
import { Icon } from "@/components/icons";
import { Sidebar } from "@/components/sidebar";
import { PROGRAM_CATEGORIES } from "@/lib/classification/rules";
import type {
  ProgramListPage,
  ProgramListQuery,
  ProgramListItem,
} from "@/lib/programs/get-programs-page";

export function ProgramListShell({
  data,
  query,
  loadError,
}: {
  data: ProgramListPage | null;
  query: ProgramListQuery;
  loadError: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menuOpen]);

  return (
    <div className="min-h-screen bg-[#f4f7f6]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[268px] lg:block">
        <Sidebar activePath="/programs" />
      </aside>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="메뉴 닫기" onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-[#081b16]/50 backdrop-blur-sm" />
          <aside className="relative h-full w-[min(84vw,320px)] shadow-2xl">
            <Sidebar activePath="/programs" onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-[268px]">
        <Header onOpenMenu={() => setMenuOpen(true)} hasConnectedData currentLabel="전체 지원사업" />
        <main className="mx-auto w-full max-w-[1500px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          <div className="mb-6">
            <h1 className="text-2xl font-extrabold tracking-[-0.04em] text-[#142c25] sm:text-[30px]">전체 지원사업</h1>
            <p className="mt-2 text-sm text-[#72837d]">기업마당과 K-Startup의 실제 공고를 검색하고 비교하세요.</p>
          </div>

          <form action="/programs" method="get" className="rounded-[22px] border border-[#e0e8e5] bg-white p-4 shadow-sm sm:p-5">
            <div className="grid gap-3 lg:grid-cols-[minmax(240px,1fr)_repeat(4,minmax(130px,auto))_auto]">
              <label className="relative">
                <span className="sr-only">검색어</span>
                <Icon name="search" className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#8b9a95]" />
                <input name="q" type="search" defaultValue={query.search}
                  placeholder="사업명, 개요, 기관, 대상, 키워드"
                  className="h-11 w-full rounded-xl border border-[#dbe5e1] bg-[#f8faf9] pl-10 pr-3 text-sm outline-none focus:border-[#70ad98]" />
              </label>
              <Select name="source" defaultValue={query.source ?? ""} label="출처">
                <option value="">전체 출처</option><option value="bizinfo">기업마당</option><option value="kstartup">K-Startup</option>
              </Select>
              <Select name="category" defaultValue={query.category ?? ""} label="카테고리">
                <option value="">전체 카테고리</option>
                {PROGRAM_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
              </Select>
              <Select name="status" defaultValue={query.status ?? "all"} label="상태">
                <option value="all">전체 상태</option><option value="active">접수중</option>
                <option value="closing-soon">마감임박</option><option value="closed">마감</option>
              </Select>
              <Select name="sort" defaultValue={query.sort ?? "latest"} label="정렬">
                <option value="latest">최신순</option><option value="deadline">마감임박순</option>
              </Select>
              <button type="submit" className="h-11 rounded-xl bg-[#176b55] px-5 text-sm font-extrabold text-white hover:bg-[#0d5543]">검색</button>
            </div>
            <input type="hidden" name="size" value={query.pageSize} />
          </form>

          <section className="mt-5 overflow-hidden rounded-[22px] border border-[#e0e8e5] bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8efec] px-5 py-4">
              <p className="text-sm font-bold text-[#40584f]">총 {formatCount(data?.totalCount ?? 0)}건</p>
              <div className="flex items-center gap-2 text-xs text-[#667a72]">
                <span>페이지당</span>
                {[20, 50].map((size) => (
                  <Link key={size} href={queryHref(query, { page: 1, pageSize: size as 20 | 50 })}
                    className={`rounded-lg px-2.5 py-1.5 font-bold ${query.pageSize === size ? "bg-[#176b55] text-white" : "bg-[#f1f5f3]"}`}>{size}</Link>
                ))}
              </div>
            </div>
            {loadError ? <Message text="지원사업을 불러오지 못했습니다." /> : !data?.items.length
              ? <Message text="조건에 맞는 지원사업이 없습니다." />
              : <div className="divide-y divide-[#e8efec]">{data.items.map((item) => <ProgramRow key={item.id} item={item} />)}</div>}
          </section>

          {data && data.totalPages > 1 && (
            <nav aria-label="페이지 이동" className="mt-6 flex items-center justify-center gap-2">
              <PageLink disabled={data.page <= 1} href={queryHref(query, { page: data.page - 1 })}>이전</PageLink>
              <span className="px-3 text-sm font-bold text-[#40584f]">{data.page} / {data.totalPages}</span>
              <PageLink disabled={data.page >= data.totalPages} href={queryHref(query, { page: data.page + 1 })}>다음</PageLink>
            </nav>
          )}
        </main>
      </div>
    </div>
  );
}

function ProgramRow({ item }: { item: ProgramListItem }) {
  const deadline = deadlineLabel(item);
  return (
    <article className="p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5">
            <span className={`rounded-lg px-2 py-1 text-[10px] font-extrabold ${item.source === "kstartup" ? "bg-orange-50 text-orange-700" : "bg-blue-50 text-blue-700"}`}>{item.sourceName}</span>
            {item.categories.map((category) => <span key={category} className="rounded-lg bg-[#eff7f4] px-2 py-1 text-[10px] font-bold text-[#477467]">{category}</span>)}
          </div>
          <h2 className="mt-2.5 break-words text-[15px] font-extrabold leading-6 text-[#1c3a31] sm:text-base">{item.title}</h2>
        </div>
        <span className="shrink-0 self-start rounded-xl bg-[#f0f6f3] px-3 py-2 text-xs font-extrabold text-[#176b55]">{deadline}</span>
      </div>
      <dl className="mt-4 grid gap-2 rounded-2xl bg-[#f7f9f8] p-4 text-xs sm:grid-cols-3">
        <Pair label="기관" value={item.agency ?? "정보 없음"} />
        <Pair label="지원대상" value={item.target ?? "정보 없음"} />
        <Pair label="신청기간" value={item.applicationPeriod ?? "기간확인"} />
      </dl>
      <div className="mt-4 flex justify-end">
        <a href={item.originalUrl} target="_blank" rel="noopener noreferrer"
          className="text-xs font-extrabold text-[#176b55] hover:text-[#0d493a]">원문보기 ↗</a>
      </div>
    </article>
  );
}

function Select({ name, defaultValue, label, children }: { name: string; defaultValue: string; label: string; children: React.ReactNode }) {
  return <label><span className="sr-only">{label}</span><select name={name} defaultValue={defaultValue}
    className="h-11 w-full rounded-xl border border-[#dbe5e1] bg-[#f8faf9] px-3 text-sm font-semibold text-[#40584f] outline-none focus:border-[#70ad98]">{children}</select></label>;
}

function Pair({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="font-semibold text-[#899891]">{label}</dt><dd className="mt-1 break-words font-bold leading-5 text-[#40584f]">{value}</dd></div>;
}

function Message({ text }: { text: string }) { return <div className="grid min-h-64 place-items-center p-8 text-sm font-semibold text-[#71837c]">{text}</div>; }

function PageLink({ href, disabled, children }: { href: string; disabled: boolean; children: React.ReactNode }) {
  return disabled ? <span className="rounded-xl bg-[#edf1ef] px-4 py-2 text-sm font-bold text-[#abb5b1]">{children}</span>
    : <Link href={href} className="rounded-xl border border-[#d8e3df] bg-white px-4 py-2 text-sm font-bold text-[#40584f] hover:bg-[#edf7f3]">{children}</Link>;
}

function deadlineLabel(item: ProgramListItem): string {
  if (item.isOngoing) return "상시접수";
  if (item.deadlineDays === null) return "기간확인";
  if (item.deadlineDays < 0) return "마감";
  if (item.deadlineDays === 0) return "오늘마감";
  return `D-${item.deadlineDays}`;
}

function queryHref(query: ProgramListQuery, changes: Partial<ProgramListQuery>): string {
  const next = { ...query, ...changes };
  const params = new URLSearchParams();
  if (next.search) params.set("q", next.search);
  if (next.source) params.set("source", next.source);
  if (next.category) params.set("category", next.category);
  if (next.status && next.status !== "all") params.set("status", next.status);
  if (next.sort && next.sort !== "latest") params.set("sort", next.sort);
  if (next.pageSize !== 20) params.set("size", String(next.pageSize));
  if (next.page > 1) params.set("page", String(next.page));
  const suffix = params.toString();
  return suffix ? `/programs?${suffix}` : "/programs";
}

function formatCount(value: number): string { return new Intl.NumberFormat("ko-KR").format(value); }
