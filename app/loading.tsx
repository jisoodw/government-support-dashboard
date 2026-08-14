export default function Loading() {
  return (
    <div className="min-h-screen animate-pulse bg-[#f4f7f6] lg:pl-[268px]">
      <div className="h-20 border-b border-[#dfe7e3] bg-white" />
      <main className="mx-auto w-full max-w-[1600px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <div className="h-8 w-64 rounded-lg bg-[#e3eae7]" />
        <div className="mt-8 grid gap-4 xl:grid-cols-[1.35fr_2fr]">
          <div className="h-[204px] rounded-[22px] bg-[#dce6e2]" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="h-[204px] rounded-[20px] bg-white" />
            ))}
          </div>
        </div>
        <div className="mt-6 h-[480px] rounded-[22px] bg-white" />
        <p className="sr-only">대시보드 데이터를 불러오는 중입니다.</p>
      </main>
    </div>
  );
}
