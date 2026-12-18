export interface ResizedDimensions {
  width: number;
  height: number;
}

export function computeResizedDimensions(
  width: number,
  height: number,
  maxLongSide = 1600
): ResizedDimensions {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid image dimensions');
  }
  const longSide = Math.max(width, height);
  if (longSide <= maxLongSide) {
    return {
      width: Math.round(width),
      height: Math.round(height),
    };
  }
  const scale = maxLongSide / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function extractBase64FromDataUrl(dataUrl: string): {
  mimeType: string;
  data: string;
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  const commaIdx = dataUrl.indexOf(',');
  return {
    mimeType: 'image/jpeg',
    data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
  };
}

export function classifyClientHttpFailure(status: number, bodyText = ''): string {
  const lower = bodyText.toLowerCase();
  if (status === 413 || lower.includes('too large') || lower.includes('entity.too.large')) {
    return 'Your screenshots are too large to upload (over 10 MB). Try fewer or smaller screenshots.';
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many requests right now (rate limit). Wait a few seconds and try again.';
  }
  if (status === 400) {
    return 'Could not read that image. Try a clearer PNG or JPG screenshot.';
  }
  if (status >= 500) {
    return `Server error (${status}) while reading that post. Please try again.`;
  }
  return 'Network error while reading that post. Please try again.';
}

async function loadImageDimensionsAndDraw(
  file: File,
  maxLongSide: number
): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const target = computeResizedDimensions(bitmap.width, bitmap.height, maxLongSide);
        const canvas = document.createElement('canvas');
        canvas.width = target.width;
        canvas.height = target.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not prepare image canvas.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(bitmap, 0, 0, target.width, target.height);
        return canvas;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement + object URL below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const target = computeResizedDimensions(srcW, srcH, maxLongSide);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare image canvas.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(img, 0, 0, target.width, target.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface CompressedImageResult {
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

export async function compressImageFileToJpeg(
  file: File,
  options: { maxLongSide?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  const maxLongSide = options.maxLongSide ?? 1600;
  const quality = options.quality ?? 0.8;

  const canvas = await loadImageDimensionsAndDraw(file, maxLongSide);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const { mimeType, data } = extractBase64FromDataUrl(dataUrl);
  if (!data) {
    throw new Error('Could not compress that image.');
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'screenshot';
  return {
    name: `${baseName}.jpg`,
    mimeType,
    data,
    previewUrl: dataUrl,
  };
}
