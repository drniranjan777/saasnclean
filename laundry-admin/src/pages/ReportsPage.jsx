import { HiOutlineBuildingStorefront } from 'react-icons/hi2';
import api from '../api/axios';
import { useLocations } from '../context/LocationContext';
import ReportsWorkspace from './reports/ReportsWorkspace';

/**
 * Reports for the store panel: the owner sees all stores or the store picked in the top bar (the page reloads on a
 * switch); a branch manager always sees their own store (the API enforces it). Counter and workshop staff have no
 * access (route guard and API).
 */
export default function ReportsPage() {
  const { isManager, isOwner, selectedId, current } = useLocations();
  const storeLabel = isManager ? (current?.name || 'My store') : selectedId ? (current?.name || 'Selected store') : 'All stores';

  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 mb-5">
        <h1 className="text-[28px] sm:text-[32px] font-extrabold text-secondary tracking-tight leading-none">Reports</h1>
        <p className="flex items-center gap-1.5 text-sm text-slate-500 min-w-0">
          <HiOutlineBuildingStorefront className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          <span className="truncate">
            Figures for <span className="font-semibold text-slate-700">{storeLabel}</span>
            {isOwner ? <span className="hidden sm:inline"> · change the store in the top bar</span> : null}
          </span>
        </p>
      </div>
      <ReportsWorkspace client={api} panel="store" storeLabel={storeLabel} />
    </div>
  );
}
