import { logoArt } from "@/lib/store-games";

export type LogoArt = { url: string; aspect: number };

/** Steam's `logo.png` is a 640×360 canvas: often mostly transparent padding,
    and half of them are near-black art that vanishes on a dark UI. So each
    logo is loaded once, trimmed to its ink, and flattened to white when its
    average luminance is dark. The result is a data URL cached per appid; the
    trimmed aspect rides along so the caller can size it optically. */
const cache = new Map<number, Promise<LogoArt | null>>();

export function storeLogo(appid: number): Promise<LogoArt | null> {
  const hit = cache.get(appid);
  if (hit) return hit;

  const task = new Promise<LogoArt | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx || canvas.width === 0) return resolve(null);
        ctx.drawImage(img, 0, 0);

        const { data, width, height } = ctx.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );

        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;
        let sum = 0;
        let count = 0;

        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const i = (y * width + x) * 4;
            const alpha = data[i + 3];
            // Faint glow is not ink: an alpha floor keeps it out of the box,
            // otherwise a soft halo becomes a visible slab once whitened.
            if (alpha < 96) continue;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            // Luminance weighted by alpha, so a dark glow can't drag the read
            // below the threshold and trigger a whitening the art never needed.
            if (alpha < 160) continue;
            sum +=
              (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) *
              alpha;
            count += alpha;
          }
        }

        if (maxX < 0 || count === 0) return resolve(null);

        const w = maxX - minX + 1;
        const h = maxY - minY + 1;
        const trim = document.createElement("canvas");
        trim.width = w;
        trim.height = h;
        const tctx = trim.getContext("2d");
        if (!tctx) return resolve(null);
        tctx.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);

        // Dark ink becomes a white silhouette; alpha is the stencil.
        if (sum / count < 110) {
          tctx.globalCompositeOperation = "source-in";
          tctx.fillStyle = "#ffffff";
          tctx.fillRect(0, 0, w, h);
        }

        resolve({ url: trim.toDataURL("image/png"), aspect: w / h });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = logoArt(appid);
  });

  cache.set(appid, task);
  return task;
}
