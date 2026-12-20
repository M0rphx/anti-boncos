// Kompres foto struk di memori browser. Hasil tidak pernah ditulis ke storage mana pun.
export const MAX_WIDTH = 1280;
const MAX_BASE64 = 3_800_000; // di bawah batas 4 MB milik edge function

export interface CompressedImage {
  blob: Blob;
  mimeType: 'image/jpeg';
  base64: string;
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode_failed'))), 'image/jpeg', quality));

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* jatuh ke <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function compress_image(file: File): Promise<CompressedImage> {
  if (!file.type.startsWith('image/')) throw new Error('not_image');
  const img = await decode(file);
  try {
    const scale = Math.min(1, MAX_WIDTH / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no_canvas');
    ctx.fillStyle = '#fff'; // PNG transparan -> latar putih, bukan hitam
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const blob = await toBlob(canvas, quality);
      const base64 = await toBase64(blob);
      if (base64.length <= MAX_BASE64) return { blob, mimeType: 'image/jpeg', base64 };
    }
    throw new Error('too_large');
  } finally {
    img.close();
  }
}
