/** What a good icon is; beside every icon upload */
export default function IconSizeHelp({ className = '' }) {
  return (
    <ul className={`text-xs text-gray-500 list-disc pl-4 space-y-0.5 ${className}`}>
      <li>Best size: square, 512 × 512 pixels. At least 128 × 128.</li>
      <li>PNG with a clear background looks best. JPG and WebP also work.</li>
      <li>Up to 10 MB. It is made smaller for you.</li>
      <li>A picture that is not square is kept whole, with empty space at its sides.</li>
    </ul>
  );
}
