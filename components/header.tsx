import { Icon } from "@/components/icons";

type HeaderProps = {
  onOpenMenu: () => void;
  hasConnectedData: boolean;
  currentLabel?: string;
};

export function Header({ onOpenMenu, hasConnectedData, currentLabel = "대시보드" }: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex h-20 items-center border-b border-[#dfe7e3] bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <button
        type="button"
        aria-label="메뉴 열기"
        onClick={onOpenMenu}
        className="mr-3 grid size-10 place-items-center rounded-xl border border-[#dfe7e3] text-[#4d625b] transition hover:bg-[#f4f7f6] lg:hidden"
      >
        <Icon name="menu" className="size-5" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs font-medium text-[#8a9b95]">
          <span>워크스페이스</span>
          <Icon name="chevron" className="size-3" />
          <span className="text-[#496159]">{currentLabel}</span>
        </div>
        <p className="mt-1 truncate text-[15px] font-bold tracking-[-0.02em] text-[#18332b] sm:hidden">정부지원사업</p>
      </div>

      <form action="/programs" method="get" className="hidden w-full max-w-sm items-center sm:flex">
        <label className="relative w-full">
          <span className="sr-only">지원사업 통합 검색</span>
          <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-[#92a19c]" />
          <input
            name="q"
            type="search"
            placeholder="사업명, 기관, 키워드 검색"
            className="h-11 w-full rounded-xl border border-[#dfe7e3] bg-[#f7f9f8] pl-11 pr-4 text-sm text-[#18332b] outline-none transition placeholder:text-[#9aa8a3] focus:border-[#70ad98] focus:bg-white focus:ring-4 focus:ring-[#dff4eb]"
          />
        </label>
      </form>

      <div className="ml-3 flex items-center gap-2 sm:ml-5">
        <div className="hidden items-center gap-2 rounded-full bg-[#f2f7f5] px-3 py-2 text-xs font-semibold text-[#597068] md:flex">
          <span className={`size-2 rounded-full ${hasConnectedData ? "bg-emerald-500" : "bg-rose-400"}`} />
          {hasConnectedData ? "데이터 연결됨" : "데이터 조회 실패"}
        </div>
        <button
          type="button"
          aria-label="알림"
          className="relative grid size-10 place-items-center rounded-xl text-[#597068] transition hover:bg-[#f2f7f5]"
        >
          <Icon name="bell" className="size-5" />
          <span className="absolute right-2.5 top-2.5 size-1.5 rounded-full border border-white bg-emerald-500" />
        </button>
      </div>
    </header>
  );
}
