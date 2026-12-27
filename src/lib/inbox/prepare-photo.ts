import { CHAT_PHOTO_MAX_BYTES } from "./chat-photo";

// Any picture the browser can open → a JPEG WhatsApp takes. Browser only.
// Redrawing also leaves behind what a phone writes into the file, such as the
// place where the photo was taken.

const MAX_SIDE = 2048;
const QUALITIES = [0.86, 0.7, 0.5];

/** Width and height scaled down to fit MAX_SIDE; never scaled up. */
export function fitSize(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Rejects when the file is not a picture this browser can open. */
export async function preparePhoto(file: File): Promise<Blob> {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("not_a_picture"));
      img.src = src;
    });
    const { width, height } = fitSize(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no_canvas");
    // JPEG has no transparency: without this a logo's clear parts turn black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= CHAT_PHOTO_MAX_BYTES) return blob;
    }
    throw new Error("too_large");
  } finally {
    URL.revokeObjectURL(src);
  }
}
