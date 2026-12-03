import React from 'react';
import { Check } from 'lucide-react';

export interface MultiFilterChipOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

interface MultiFilterChipGroupProps<T extends string = string> {
  title: string;
  selected: readonly T[];
  options: ReadonlyArray<MultiFilterChipOption<T>>;
  onToggle: (id: T) => void;
  onClear: () => void;
  activeClassName?: string;
  columnsClassName?: string;
}

export function MultiFilterChipGroup<T extends string = string>({
  title,
  selected,
  options,
  onToggle,
  onClear,
  activeClassName = 'bg-indigo-500/20 text-indigo-100 border-indigo-500/60 font-semibold',
  columnsClassName = 'flex flex-wrap gap-1.5',
}: MultiFilterChipGroupProps<T>) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">{title}</span>
          {selected.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-indigo-500/25 text-indigo-200 border border-indigo-500/35 text-[10px] font-semibold">
              已选 {selected.length}
            </span>
          )}
        </div>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10.5px] text-slate-400 hover:text-slate-200 transition"
          >
            不限
          </button>
        )}
      </div>

      <div className={columnsClassName}>
        {options.map((opt) => {
          const active = selected.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onToggle(opt.id)}
              className={`inline-flex items-center justify-between gap-1 px-2 py-1 rounded-lg border text-[11px] transition text-left ${
                active
                  ? activeClassName
                  : 'bg-slate-950/75 text-slate-300 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-1 truncate">
                {active && <Check className="w-3 h-3 shrink-0" />}
                <span className="truncate">{opt.label}</span>
              </span>
              {opt.count !== undefined && (
                <span className="font-mono text-[10px] opacity-75 tabular-nums shrink-0">
                  {opt.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
