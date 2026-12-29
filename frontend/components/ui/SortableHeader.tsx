import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type TableSort<Key extends string> = { key: Key; dir: 'asc' | 'desc' };

export function SortableHeader<Key extends string>({ label, sortKey, sort, onSort, align = 'left', sticky, disabled }: {
  label: string;
  sortKey: Key;
  sort: TableSort<Key>;
  onSort: (key: Key) => void;
  align?: 'left' | 'right';
  sticky?: boolean;
  disabled?: boolean;
}) {
  const active = sort.key === sortKey;
  const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`px-4 text-xs font-medium text-gray-500 dark:text-gray-300 ${align === 'right' ? 'text-right' : 'text-left'} ${sticky ? 'sticky left-0 z-30 bg-gray-50 dark:bg-gray-900' : ''}`}>
      <button type="button" disabled={disabled} onClick={() => onSort(sortKey)}
        className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap ${align === 'right' ? 'flex-row-reverse' : ''} ${active ? 'text-gray-900 dark:text-white' : ''}`}>
        {label}<Icon size={14} aria-hidden="true" />
      </button>
    </th>
  );
}