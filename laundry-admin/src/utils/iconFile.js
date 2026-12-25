export const ICON_TYPES = 'image/png,image/jpeg,image/webp';
const SIZE = 512; const LEAST = 128;

/**
 * A picture file as an icon: 512 × 512, whole and in the middle; what is missing to a square stays clear.
 * Throws an Error with a message to show.
 */
export const readIcon = async (file) => {
  if (!ICON_TYPES.split(',').includes(file.type)) throw new Error('Use a PNG, JPG or WebP picture.');
  if (file.size > 10 * 1024 * 1024) throw new Error('This picture is over 10 MB. Choose a smaller one.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('This picture could not be opened. Try another one.')); img.src = url; });
    const w = img.naturalWidth; const h = img.naturalHeight;
    if (Math.max(w, h) < LEAST) throw new Error('This picture is too small and would look blurred. Use at least 128 × 128 pixels.');
    const k = SIZE / Math.max(w, h);
    const c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE;
    const pen = c.getContext('2d'); pen.imageSmoothingQuality = 'high';
    pen.drawImage(img, (SIZE - w * k) / 2, (SIZE - h * k) / 2, w * k, h * k);
    return c.toDataURL('image/webp', 0.9); // a browser without WebP gives PNG
  } finally { URL.revokeObjectURL(url); }
};
