export const DEFAULT_MAX_IMAGE_BYTES = 1048576; // 1 MB

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export type ImageCompressionErrorCode =
  | 'UNSUPPORTED_TYPE'
  | 'LOAD_FAILED'
  | 'COMPRESSION_FAILED';

export class ImageCompressionError extends Error {
  readonly code: ImageCompressionErrorCode;

  constructor(code: ImageCompressionErrorCode, message: string) {
    super(message);
    this.name = 'ImageCompressionError';
    this.code = code;
  }
}

export function isSupportedImageMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType);
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new ImageCompressionError(
          'LOAD_FAILED',
          'Could not decode the selected image file.',
        ),
      );
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function buildOutputFilename(originalName: string, outputMime: string): string {
  const ext = MIME_TO_EXT[outputMime] ?? 'png';
  const dotIdx = originalName.lastIndexOf('.');
  const stem = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${stem || 'report-photo'}.${ext}`;
}

export async function compressImageToLimit(
  file: File,
  maxBytes = DEFAULT_MAX_IMAGE_BYTES,
): Promise<File> {
  if (!isSupportedImageMimeType(file.type)) {
    throw new ImageCompressionError(
      'UNSUPPORTED_TYPE',
      'Unsupported image format. Please upload a JPEG, PNG, or WebP image.',
    );
  }

  if (file.size <= maxBytes) {
    return file;
  }

  const img = await loadImage(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new ImageCompressionError(
      'LOAD_FAILED',
      'Image dimensions could not be determined.',
    );
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new ImageCompressionError(
      'COMPRESSION_FAILED',
      'Canvas 2D context is unavailable for image compression.',
    );
  }

  // PNG ignores quality in canvas.toBlob, so encode oversized PNGs as JPEG.
  const outputMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const qualitySteps = [0.85, 0.72, 0.58, 0.45, 0.32];
  const maxInitialDim = 1920;

  let scale = Math.min(1, maxInitialDim / Math.max(srcWidth, srcHeight));

  for (let round = 0; round < 6; round++) {
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    for (const quality of qualitySteps) {
      const blob = await canvasToBlob(canvas, outputMime, quality);
      if (blob && blob.size <= maxBytes) {
        const actualMime = blob.type || 'image/png';
        return new File([blob], buildOutputFilename(file.name, actualMime), {
          type: actualMime,
          lastModified: Date.now(),
        });
      }
    }

    if (Math.max(targetWidth, targetHeight) <= 160) {
      break;
    }
    scale *= 0.72;
  }

  throw new ImageCompressionError(
    'COMPRESSION_FAILED',
    'Unable to compress image below the 1 MB size limit. Please choose a smaller image.',
  );
}
