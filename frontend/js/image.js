// Small helper shared by the barcode-from-photo and text-from-photo features.

/**
 * Shrinks a photo so it is quick to read, and turns it the right way up (phone photos carry a
 * rotation note). Returns a PNG Blob.
 */
export async function scaleImage(file, maxSide = 1800) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This photo could not be opened. Please use a JPG or PNG picture.');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This photo could not be processed.'))), 'image/png'),
  );
}
