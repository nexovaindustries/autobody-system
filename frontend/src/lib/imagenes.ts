/**
 * Compresión de fotos en el navegador (tablet) antes de subirlas.
 * Una foto de cámara de 3-6 MB queda en ~100-250 KB:
 *  - lado mayor a 1280 px (suficiente para ver el daño y para imprimir),
 *  - WebP calidad 0.6; si el navegador no sabe generar WebP (Safari antiguo), JPEG 0.7,
 *  - si aún pasa de MAX_BYTES, se reduce más (calidad y tamaño).
 */

export const MAX_LADO = 1280;
export const MAX_BYTES = 450 * 1024; // el bucket acepta hasta 600 KB
export const MAX_FOTOS = 20;

export interface FotoComprimida {
  blob: Blob;
  width: number;
  height: number;
  tipo: 'image/webp' | 'image/jpeg';
}

async function cargar(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch { /* se intenta con <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function aBlob(canvas: HTMLCanvasElement, tipo: string, calidad: number): Promise<Blob | null> {
  return new Promise(res => canvas.toBlob(b => res(b), tipo, calidad));
}

export async function comprimirImagen(file: File): Promise<FotoComprimida> {
  const img = await cargar(file);
  let lado = MAX_LADO;

  for (let intento = 0; intento < 4; intento++) {
    const escala = Math.min(1, lado / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * escala));
    const h = Math.max(1, Math.round(img.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);

    const calidad = intento === 0 ? 0.6 : 0.5;
    let blob = await aBlob(canvas, 'image/webp', calidad);
    let tipo: FotoComprimida['tipo'] = 'image/webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await aBlob(canvas, 'image/jpeg', calidad + 0.1);
      tipo = 'image/jpeg';
    }
    if (blob && (blob.size <= MAX_BYTES || intento === 3)) {
      return { blob, width: w, height: h, tipo };
    }
    lado = Math.round(lado * 0.8);
  }
  throw new Error('No se pudo comprimir la imagen');
}

export const formatoKB = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
