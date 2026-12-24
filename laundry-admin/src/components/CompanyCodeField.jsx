import { usesCompanyCode } from '../api/company';

/** The Company Code on both sign-in pages; nothing when the panel serves a single client */
export default function CompanyCodeField({ value, onChange, className }) {
  if (!usesCompanyCode) return null;
  return (
    <div className="mb-4">
      <label className="block text-sm font-medium text-gray-700 mb-2" htmlFor="company-code">Company Code</label>
      <input
        id="company-code"
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        placeholder="e.g. NCLEAN"
        maxLength={20}
        autoComplete="organization"
        autoCapitalize="characters"
        spellCheck={false}
        className={`w-full px-4 py-3 border rounded-xl uppercase placeholder:normal-case outline-none ${className}`}
      />
    </div>
  );
}
