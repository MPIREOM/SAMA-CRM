/** A picture the assistant sent, as staff see it in the inbox and in the "Try it" box. */
export function SentPicture({ url, caption, note }: { url: string; caption: string; note?: string }) {
  return (
    <>
      <a href={url} target="_blank" rel="noreferrer" className="block">
        {/* Plain img: the file is the guest site's own, on a host next/image is not set up for. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={caption} loading="lazy" className="mb-1.5 h-40 w-full max-w-[16rem] rounded-lg object-cover" />
      </a>
      {caption}
      {note && <span className="mt-1 block text-xs opacity-80">{note}</span>}
    </>
  );
}
