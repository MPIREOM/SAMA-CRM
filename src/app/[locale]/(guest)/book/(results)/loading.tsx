// Skeleton for the /book results page. Scoped to this route group so
// /book/[slug] can redirect / 404 with real status codes.
export default function BookLoading() {
  return (
    <div className="g-page pb-24 sm:pb-32" aria-busy="true">
      <div className="g-container">
        <div className="g-skeleton h-3 w-24" />
        <div className="g-skeleton mt-6 h-12 w-1/2 max-w-sm sm:h-16" />
        <div className="g-card mt-8 grid grid-cols-2 overflow-hidden sm:mt-10 lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:divide-x lg:divide-ink-line">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-2.5 px-5 py-4 sm:px-6">
              <div className="g-skeleton h-3 w-14" />
              <div className="g-skeleton h-6 w-4/5" />
            </div>
          ))}
          {[0, 1].map((i) => (
            <div key={i} className="col-span-2 flex items-center justify-between border-t border-ink-line px-5 py-2.5 sm:col-span-1 sm:px-6 lg:border-t-0">
              <div className="g-skeleton h-4 w-16 lg:hidden" />
              <div className="g-skeleton h-14 w-36 rounded-full" />
            </div>
          ))}
          <div className="col-span-2 flex min-h-11 items-center border-t border-ink-line px-5 py-2 sm:px-6 lg:col-span-1 lg:min-w-[8rem] lg:border-t-0">
            <div className="g-skeleton h-3 w-14" />
          </div>
        </div>
        <div className="mt-14 border-t border-ink-line pt-10 sm:mt-16">
          <div className="g-skeleton h-10 w-2/3 max-w-md" />
          <div className="g-skeleton mt-4 h-4 w-1/2 max-w-sm" />
        </div>
        <div className="mt-8 space-y-12 lg:space-y-14">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="grid gap-x-8 gap-y-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-cols-[minmax(0,4.4fr)_minmax(0,4.6fr)_minmax(0,3.4fr)] lg:gap-x-10">
              <div className="g-skeleton g-arch aspect-[5/4] md:min-h-[260px]" />
              <div className="space-y-4 md:py-4">
                <div className="g-skeleton h-7 w-2/3" />
                <div className="g-skeleton h-4 w-full" />
                <div className="g-skeleton h-4 w-1/3" />
              </div>
              <div className="space-y-3 md:col-span-2 lg:col-span-1 lg:border-s lg:border-ink-line lg:py-4 lg:ps-10">
                <div className="g-skeleton h-10 w-1/2" />
                <div className="g-skeleton h-4 w-1/4" />
                <div className="g-skeleton h-6 w-full" />
                <div className="g-skeleton h-[62px] w-full rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
