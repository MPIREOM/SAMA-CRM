"use client";

import Image from "next/image";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PhotoSwiper } from "./photo-swiper";
import { n } from "./lib";

// The room page's photos: one large frame that swipes, a strip of thumbnails
// beneath it, and a full-screen viewer on a tap. The frame keeps a fixed
// aspect ratio so switching photos never moves the page.

export function RoomGallery({ images, name }: { images: string[]; name: string }) {
  const t = useTranslations("rooms");
  const [active, setActive] = useState(0);
  const total = images.length;
  const current = Math.min(active, total - 1);

  return (
    <div>
      <PhotoSwiper images={images} name={name} index={active} onChange={setActive} priority dots={false} sizes="(min-width: 1024px) 1248px, 100vw" className="g-arch g-arch-wide aspect-[4/3] sm:aspect-[16/10]">
        {/* Only a hint: the whole photo opens the viewer. */}
        <span className="g-tag-dark absolute bottom-4 end-4 gap-2 sm:bottom-5 sm:end-5" aria-hidden="true">
          <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span dir="ltr" className="tabular-nums">
            {n(current + 1)} / {n(total)}
          </span>
        </span>
      </PhotoSwiper>

      {total > 1 && (
        <ul className="-mx-1 mt-4 flex gap-3 overflow-x-auto px-1 py-1.5 scrollbar-none" aria-label={t("gallery")}>
          {images.map((src, i) => (
            <li key={src} className="shrink-0">
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-label={t("showPhoto", { n: n(i + 1) })}
                aria-pressed={i === current}
                className={cn(
                  "g-frame g-press g-focus block aspect-[4/3] w-[4.75rem] rounded-[14px] sm:w-24",
                  i === current ? "opacity-100 ring-1 ring-ink ring-offset-2 ring-offset-paper" : "opacity-55 hover:opacity-100"
                )}
              >
                <Image src={src} alt="" fill sizes="96px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
