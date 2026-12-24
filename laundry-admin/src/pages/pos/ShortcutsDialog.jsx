import { hasUpi } from '../../i18n';
import { Dialog } from '../../components/OrderWorkflow';
import { Kbd } from './billParts';

// [keys, what they do]; keys that are pressed together are one entry, alternatives are separate ones
const GROUPS = [
  ['Garments', [
    [['F2', '/'], 'Search garments or scan a tag'],
    [['Enter'], 'Add the first search result'],
    [['1 – 9'], 'Add the numbered garment'],
    [['↑ ↓ ← →'], 'Move between garments, Enter adds'],
    [['[', ']'], 'Previous / next category'],
    [['{', '}'], 'Previous / next service (Shift + [ ])'],
  ]],
  ['Bill', [
    [['Alt + ↑', 'Alt + ↓'], 'Select another garment on the bill'],
    [['+'], 'Same garment again'],
    [['−', 'Delete'], 'Remove the selected garment'],
    [['E'], 'Change its price'],
    [['F4'], 'Find the customer'],
    [['F6'], 'Hold the bill'],
    [['F8'], 'Print the tags'],
  ]],
  ['Payment', [
    [[hasUpi ? 'Alt + 1 – 4' : 'Alt + 1 – 3'], hasUpi ? 'Cash, UPI, Card, Pay later' : 'Cash, Card, Pay later'],
    [['F9', 'Ctrl + Enter'], 'Pay & print'],
  ]],
  ['After saving', [
    [['P'], 'Print the invoice'],
    [['T'], 'Print the tags'],
    [['Enter', 'N', 'F9'], 'New bill'],
  ]],
  ['Anywhere', [
    [['Esc'], 'Clear the search or close'],
    [['?'], 'Show these shortcuts'],
  ]],
];

export default function ShortcutsDialog({ onClose }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
        {GROUPS.map(([title, rows]) => (
          <section key={title}>
            <h4 className="text-xs font-semibold text-slate-500 mb-1">{title}</h4>
            <dl className="divide-y divide-slate-100">
              {rows.map(([keys, action]) => (
                <div key={action} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                  <dt className="text-slate-700">{action}</dt>
                  <dd className="flex flex-shrink-0 gap-1">{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
