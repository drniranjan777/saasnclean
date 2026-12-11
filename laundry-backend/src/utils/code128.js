/**
 * Code 128 (subset B) barcode as an SVG string, for garment tags and invoice numbers. Scanners read it as the
 * plain text. Supports printable ASCII (space to ~).
 */
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const STOP = 106;

/** Symbol values for text: start B, data, checksum, stop */
const encode = (text) => {
  const data = [...String(text)].map((ch) => {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error(`Code 128B can't encode "${ch}"`);
    return code - 32;
  });
  const checksum = data.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103;
  return [START_B, ...data, checksum, STOP];
};

/** Module widths (bar, space, bar, …) including a 10-module quiet zone on each side */
const modules = (text) => encode(text).map(v => PATTERNS[v]).join('');

/**
 * SVG barcode. width/height are CSS sizes (e.g. '100%', '12mm'); the bars scale to fit, so print at a size
 * where one module is at least ~0.25 mm for reliable scanning.
 */
const barcodeSvg = (text, { height = '12mm', width = '100%' } = {}) => {
  const widths = modules(text).split('').map(Number);
  const quiet = 10;
  let x = quiet;
  const bars = [];
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="40"/>`);
    x += w;
  });
  const total = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 40" preserveAspectRatio="none" width="${width}" height="${height}" shape-rendering="crispEdges" role="img" aria-label="Barcode ${String(text).replace(/[<>&"]/g, '')}"><g fill="#000">${bars.join('')}</g></svg>`;
};

module.exports = { PATTERNS, encode, modules, barcodeSvg };
