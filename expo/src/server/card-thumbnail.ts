import { decode, encode } from 'jpeg-js';

// Resizing is best effort. Never duplicate an unchanged original in the saved document.
export function generatedCard(mediaType: string | undefined, data: string) {
  if (mediaType !== 'image/jpeg' || data.length > 3000000) return {};
  try {
    const original = Buffer.from(data,'base64');
    const small = cardThumbnail(original);
    if (small === original || small.length > 131072) return {};
    return { card_jpeg_v1: 'data:image/jpeg;base64,' + small.toString('base64') };
  } catch {
    return {};
  }
}

export function cardThumbnail(source: Buffer): Buffer {
  if (source.length < 48000 || source.length > 2200000) return source;
  try {
    const image = decode(source, {
      useTArray: true, maxResolutionInMP: 2, maxMemoryUsageInMB: 40,
      tolerantDecoding: false,
    });
    const scale = Math.max(image.width, image.height) / 480;
    if (scale <= 1) return source;
    const width = Math.max(1, Math.round(image.width / scale));
    const height = Math.max(1, Math.round(image.height / scale));
    const data = new Uint8Array(width * height * 4);
    // Average the source pixels in each destination cell to preserve thin strokes.
    for (let y = 0; y < height; y++) {
      const top = Math.floor(y * image.height / height);
      const bottom = Math.floor((y + 1) * image.height / height);
      for (let x = 0; x < width; x++) {
        const left = Math.floor(x * image.width / width);
        const right = Math.floor((x + 1) * image.width / width);
        let r = 0, g = 0, b = 0;
        for (let j = top; j < bottom; j++) {
          for (let i = left; i < right; i++) {
            const index = (j * image.width + i) * 4;
            r += image.data[index];
            g += image.data[index + 1];
            b += image.data[index + 2];
          }
        }
        const pixels = (right - left) * (bottom - top);
        const offset = (y * width + x) * 4;
        data[offset] = Math.round(r / pixels);
        data[offset+1] = Math.round(g / pixels);
        data[offset+2] = Math.round(b / pixels);
        data[offset+3] = 255;
      }
    }
    const result = encode({width,height,data},78).data;
    return result.length < source.length ? result : source;
  } catch {
    return source;
  }
}
