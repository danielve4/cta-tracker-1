// Turns a page's drawn tiles into bitmaps, once each. Browser-only; everything it is handed comes
// from the Angular-free modules beside it.
//
// A drawn tile is an SVG, some of it noise the browser computes. Used as a repeating background it
// is worked out again for every repeat, each time any part of the page is painted. As a bitmap it is
// worked out once and then only copied, so a page can wear more and still scroll cheaper.

/** Data URLs to their bitmaps' blob URLs, oldest first. */
const baked = new Map<string, Promise<string>>();
/** Enough for both arrivals screens and the rest of the app on both themes. */
const KEEP = 16;

const scaleOf = () => Math.min(3, Math.max(1, Math.ceil(devicePixelRatio || 1)));

async function bakeTile(url: string, scale: number): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth * scale;
  canvas.height = image.naturalHeight * scale;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done));
  if (!blob) {
    throw new Error('No bitmap');
  }
  return `image-set(url("${URL.createObjectURL(blob)}") ${scale}x)`;
}

/** A background-image list with every drawn tile replaced by its bitmap. A tile that fails stays drawn. */
export async function bakeTexture(texture: string): Promise<string> {
  const scale = scaleOf();
  const urls = [...new Set(texture.match(/url\("data:[^"]+"\)/g) ?? [])];
  const images = await Promise.all(urls.map(css => {
    let image = baked.get(css);
    baked.delete(css);
    image ??= bakeTile(css.slice(5, -2), scale).catch(() => css);
    baked.set(css, image);
    return image;
  }));
  for (const [css, image] of baked) {
    if (baked.size <= KEEP) {
      break;
    }
    baked.delete(css);
    void image.then(old => /"(blob:[^"]+)"/.exec(old)).then(match => match && URL.revokeObjectURL(match[1]));
  }
  return urls.reduce((text, css, i) => text.split(css).join(images[i]), texture);
}
