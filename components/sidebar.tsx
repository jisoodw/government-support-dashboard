import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";

const primaryMenu: Array<{
  label: string;
  icon: IconName;
  href?: string;
  count?: string;
}> = [
  { label: "대시보드", icon: "dashboard", href: "/" },
  { label: "전체 지원사업", icon: "programs", href: "/programs" },
  { label: "마감임박", icon: "deadline", href: "/programs?status=closing-soon&sort=deadline" },
  { label: "신규공고", icon: "new" },
  { label: "즐겨찾기", icon: "bookmark" },
];

type SidebarProps = {
  onNavigate?: () => void;
  activePath?: "/" | "/programs";
};

export function Sidebar({ onNavigate, activePath = "/" }: SidebarProps) {
  return (
    <div className="flex h-full flex-col bg-[#10251f] text-white">
      <div className="flex h-20 items-center gap-3 border-b border-white/8 px-6">
        <div className="grid size-10 place-items-center rounded-xl bg-emerald-400 text-[#0d3b30] shadow-[0_10px_30px_rgba(52,211,153,0.18)]">
          <Icon name="sparkles" className="size-5" />
        </div>
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-emerald-300/70">GOVERNMENT</p>
          <p className="text-[15px] font-bold tracking-[-0.02em]">지원사업 인사이트</p>
        </div>
      </div>

      <nav aria-label="주 메뉴" className="flex-1 overflow-y-auto px-4 py-6">
        <p className="px-3 pb-3 text-[10px] font-bold tracking-[0.16em] text-white/35">WORKSPACE</p>
        <ul className="space-y-1">
          {primaryMenu.map((item) => (
            <li key={item.label}>
              {item.href ? <Link
                href={item.href}
                onClick={onNavigate}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[14px] font-semibold transition-colors ${
                  activePath === (item.href.split("?")[0] as "/" | "/programs")
                    ? "bg-white text-[#17372e] shadow-sm"
                    : "text-white/57 hover:bg-white/6 hover:text-white/85"
                }`}
                aria-current={activePath === item.href.split("?")[0] ? "page" : undefined}
              >
                <Icon
                  name={item.icon}
                  className={`size-[19px] ${activePath === item.href.split("?")[0] ? "text-emerald-700" : "text-white/42 group-hover:text-white/70"}`}
                />
                <span className="flex-1">{item.label}</span>
              </Link> : <button
                type="button"
                disabled
                className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[14px] font-semibold text-white/35"
              >
                <Icon name={item.icon} className="size-[19px] text-white/25" />
                <span className="flex-1">{item.label}</span>
              </button>}
            </li>
          ))}
        </ul>

        <p className="mt-8 px-3 pb-3 text-[10px] font-bold tracking-[0.16em] text-white/35">ADMIN</p>
        <button
          type="button"
          onClick={onNavigate}
          className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[14px] font-semibold text-white/57 transition-colors hover:bg-white/6 hover:text-white/85"
          title="데이터 연결 단계에서 활성화됩니다"
        >
          <Icon name="database" className="size-[19px] text-white/42 group-hover:text-white/70" />
          <span className="flex-1">데이터 관리</span>
          <span className="rounded-full bg-white/7 px-2 py-0.5 text-[9px] font-bold tracking-wide text-white/35">SOON</span>
        </button>
      </nav>

      <div className="m-4 rounded-2xl border border-white/8 bg-white/[0.035] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-white/70">MVP 구축 현황</span>
          <span className="text-xs font-bold text-emerald-300">MVP 1.0</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-full rounded-full bg-emerald-400" />
        </div>
        <p className="mt-3 text-[11px] leading-5 text-white/38">기업마당 · K-Startup 통합</p>
      </div>

      <div className="border-t border-white/8 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-full bg-[#dff4eb] text-sm font-extrabold text-[#176b55]">관</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white/75">관리자</p>
            <p className="truncate text-[10px] text-white/35">로컬 개발 환경</p>
          </div>
          <Icon name="chevron" className="size-4 text-white/25" />
        </div>
      </div>
    </div>
  );
}
