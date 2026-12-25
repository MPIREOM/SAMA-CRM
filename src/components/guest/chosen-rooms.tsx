import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { X } from "lucide-react";
import { Link } from "@/i18n/routing";
import type { Party, RoomPick } from "@/lib/booking-engine/groups";
import { n, type LocalizedRoom } from "./lib";
import { searchParamsFor, type SearchQuery } from "./schemas";

// The rooms picked so far, while the next one is being chosen (results page).
// Each has a way out; one that is no longer free on the dates says so.

export interface ChosenRoom extends RoomPick {
  room: LocalizedRoom;
  /** Still free for these dates. */
  free: boolean;
}

export async function ChosenRooms({ rooms, query, next, children }: { rooms: ChosenRoom[]; query: SearchQuery; next: Party[]; children?: React.ReactNode }) {
  const [t, tb] = await Promise.all([getTranslations("search"), getTranslations("booking")]);
  const picks: RoomPick[] = rooms.map(({ slug, adults, children }) => ({ slug, adults, children }));
  return (
    <section className="g-card p-5 sm:p-6" aria-labelledby="chosen-rooms" data-testid="chosen-rooms">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="chosen-rooms" className="g-h4">
          {t("chosenTitle")}
        </h2>
        {children}
      </div>
      <ul className="mt-4 grid gap-x-10 md:grid-cols-2">
        {rooms.map(({ room, adults, children: kids, free }, i) => (
          <li key={i} className="flex items-center gap-4 border-t border-ink-line py-3.5">
            <div className="g-frame h-14 w-16 shrink-0 rounded-[14px]">
              <Image src={room.images[0]} alt="" fill sizes="64px" className="object-cover" />
            </div>
            <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink-soft">
              <h3 className="text-base font-semibold leading-snug text-ink">{room.name}</h3>
              <p>
                {tb("roomNo", { n: n(i + 1) })} · {t("guestsSummary", { adults, a: n(adults), children: kids, c: n(kids) })}
              </p>
              {!free && <p className="font-semibold text-crimson-900">{t("pickNotFree")}</p>}
            </div>
            <Link
              href={{
                pathname: "/book",
                query: searchParamsFor(
                  query,
                  picks.filter((_, at) => at !== i),
                  next,
                ),
              }}
              scroll={false}
              aria-label={tb("removeRoom", { n: n(i + 1), name: room.name })}
              className="g-icon g-icon-quiet"
            >
              <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
