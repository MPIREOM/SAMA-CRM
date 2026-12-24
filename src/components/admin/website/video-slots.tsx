"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Upload, Video as VideoIcon } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import type { Strings } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { VIDEO_TYPE, videoProblem, type VideoProblem } from "@/lib/bk/hero-video";
import { SITE_VIDEO_SLOTS, siteVideo, type SiteSettings } from "@/lib/bk/site-content";
import { finishSiteVideoUpload, removeSiteVideo, startSiteVideoUpload } from "@/app/(crm)/(app)/website/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const STR = {
  upload: { en: "Upload video", ar: "رفع فيديو" },
  uploading: { en: "Uploading…", ar: "جارٍ الرفع…" },
  remove: { en: "Remove", ar: "إزالة" },
  none: { en: "The photo shows", ar: "تظهر الصورة" },
  rules: { en: "MP4, up to 10 MB and 60 seconds. It plays without sound, in a loop. Around 3 MB loads fastest.", ar: "MP4، حتى 10 ميغابايت و60 ثانية. يُعرض بلا صوت وبشكل متكرر. الأسرع تحميلاً نحو 3 ميغابايت." },
  failed: { en: "The video could not be uploaded. Please try again.", ar: "تعذّر رفع الفيديو. حاولوا مرة أخرى." },
} satisfies Strings;

const PROBLEM: Record<VideoProblem, { en: string; ar: string }> = {
  type: { en: "Only MP4 videos can be used. Save or export the clip as MP4 first.", ar: "تُقبل مقاطع MP4 فقط. احفظوا المقطع بصيغة MP4 أولاً." },
  size: { en: "The video is larger than 10 MB. Export a shorter or smaller copy.", ar: "حجم الفيديو أكبر من 10 ميغابايت. صدّروا نسخة أقصر أو أصغر." },
  length: { en: "The video is longer than 60 seconds.", ar: "مدة الفيديو أطول من 60 ثانية." },
  upright: { en: "This clip is upright, so a computer would cut most of it off. Use it under phones instead.", ar: "هذا المقطع طولي، وشاشة الكمبيوتر ستقص معظمه. استخدموه في خانة الهواتف." },
  unreadable: { en: "This browser cannot play the video, so guests may not see it either. Export it as MP4 (H.264).", ar: "لا يستطيع هذا المتصفح تشغيل الفيديو، وقد لا يراه النزلاء أيضاً. صدّروه بصيغة MP4 (H.264)." },
};

/** Size and length as the browser sees them; null when it cannot play the file. */
function readClip(file: File): Promise<{ width: number; height: number; seconds: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (clip: { width: number; height: number; seconds: number } | null) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(clip);
    };
    const timer = window.setTimeout(() => done(null), 10_000);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => done({ width: video.videoWidth, height: video.videoHeight, seconds: video.duration });
    video.onerror = () => done(null);
    video.src = url;
  });
}

export function VideoSlots({ site, onError }: { site: SiteSettings; onError: (m: string | null) => void }) {
  return (
    <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {SITE_VIDEO_SLOTS.map((slot) => (
        <VideoSlotCard key={slot.key} slot={slot} src={siteVideo(site, slot.key)} onError={onError} />
      ))}
    </div>
  );
}

function VideoSlotCard({ slot, src, onError }: { slot: (typeof SITE_VIDEO_SLOTS)[number]; src: string; onError: (m: string | null) => void }) {
  const { lang } = useLang();
  const router = useRouter();
  const [removing, startRemoving] = useTransition();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function send(file: File): Promise<string | null> {
    const readable = file.type === VIDEO_TYPE ? await readClip(file) : null;
    const problem = videoProblem(file, readable, slot.key);
    if (problem) return PROBLEM[problem][lang];
    const started = await startSiteVideoUpload({ key: slot.key });
    if (!started.ok) return started.error;
    const { path, token } = started.data;
    const { error } = await createClient()
      .storage.from("bk-room-images")
      .uploadToSignedUrl(path, token, file, { contentType: VIDEO_TYPE, cacheControl: "31536000" });
    if (error) return STR.failed[lang];
    const finished = await finishSiteVideoUpload({ key: slot.key, path });
    return finished.ok ? null : finished.error;
  }

  async function upload(file: File) {
    onError(null);
    setUploading(true);
    const problem = await send(file).catch(() => STR.failed[lang]);
    setUploading(false);
    if (problem) onError(problem);
    else router.refresh();
  }

  function remove() {
    onError(null);
    startRemoving(async () => {
      const r = await removeSiteVideo({ key: slot.key });
      if (!r.ok) onError(r.error);
      else router.refresh();
    });
  }

  return (
    <Card className="overflow-hidden">
      <div className={cn("relative flex aspect-video items-center justify-center bg-maroon-50", src && "bg-maroon-950")}>
        {src ? (
          <video key={src} src={src} controls muted playsInline preload="metadata" className="h-full w-full object-contain" aria-label={slot.label[lang]} />
        ) : (
          <div className="flex flex-col items-center gap-1 text-maroon-300">
            <VideoIcon className="h-6 w-6" aria-hidden="true" />
            <span className="text-xs">{STR.none[lang]}</span>
          </div>
        )}
      </div>
      <CardContent className="space-y-2 py-3">
        <p className="text-sm font-bold text-maroon-900">{slot.label[lang]}</p>
        <p className="text-xs leading-relaxed text-maroon-500">{slot.hint[lang]}</p>
        <p className="text-[11px] text-maroon-400">{STR.rules[lang]}</p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4"
            className="hidden"
            aria-label={`${STR.upload[lang]}: ${slot.label[lang]}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = "";
            }}
          />
          <Button type="button" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            {uploading ? STR.uploading[lang] : STR.upload[lang]}
          </Button>
          {src && (
            <Button type="button" size="sm" variant="ghost" onClick={remove} loading={removing} disabled={uploading}>
              <Trash2 className="h-3.5 w-3.5" />
              {STR.remove[lang]}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
