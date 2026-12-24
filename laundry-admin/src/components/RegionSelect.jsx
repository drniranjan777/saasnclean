import { country } from '../i18n';

/** Emirates by the names they are saved with; shown in the panel's language */
const NAMES = {
  'Abu Dhabi': 'Abu Dhabi', Dubai: 'Dubai', Sharjah: 'Sharjah', Ajman: 'Ajman', 'Umm Al Quwain': 'Umm Al Quwain', 'Ras Al Khaimah': 'Ras Al Khaimah', Fujairah: 'Fujairah',
};
export const regionName = (region) => NAMES[region] || region;

/** In a country without pincodes (the UAE): the emirate, in place of the city and state */
export default function RegionSelect({ value, onChange, className = '' }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${className} bg-white`} aria-label="Emirate">
      <option value="">Choose the emirate…</option>
      {!country.regions.includes(value) && value && <option value={value}>{value}</option>}
      {country.regions.map((r) => <option key={r} value={r}>{regionName(r)}</option>)}
    </select>
  );
}
