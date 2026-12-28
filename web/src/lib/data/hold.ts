import type { LoadedImage } from "./types";

/** Loads an image and keeps it until the returned function is called, which releases it: also
 *  when that happens before the image has arrived. Nothing is reported after it is let go. */
export function holdImage(load: () => Promise<LoadedImage>, onReady: (url: string) => void, onError?: (err: unknown) => void): () => void {
  let gone = false;
  let image: LoadedImage | null = null;
  load().then(
    (i) => {
      if (gone) return i.release();
      image = i;
      onReady(i.url);
    },
    (err) => {
      if (!gone) onError?.(err);
    },
  );
  return () => {
    if (gone) return;
    gone = true;
    image?.release();
  };
}
