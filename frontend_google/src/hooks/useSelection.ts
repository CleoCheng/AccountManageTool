import { useState, useRef, useCallback } from 'react';
import { AccountDto } from '../types';

export function useSelection(filteredAccounts: AccountDto[]) {
  // Selection & Batch Edit Workbench
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const lastClickedIdRef = useRef<number | null>(null);

  const toggleSelectAllVisible = useCallback(() => {
    const allSelected =
      filteredAccounts.length > 0 && filteredAccounts.every((a) => selectedIds.has(a.id));
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredAccounts.map((a) => a.id)));
  }, [filteredAccounts, selectedIds]);

  const toggleSelectOne = useCallback(
    (id: number, shiftKey?: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const willSelect = !next.has(id);

        if (shiftKey && lastClickedIdRef.current !== null && lastClickedIdRef.current !== id) {
          const startIdx = filteredAccounts.findIndex((a) => a.id === lastClickedIdRef.current);
          const endIdx = filteredAccounts.findIndex((a) => a.id === id);
          if (startIdx >= 0 && endIdx >= 0) {
            const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            for (let i = lo; i <= hi; i++) {
              if (willSelect) next.add(filteredAccounts[i].id);
              else next.delete(filteredAccounts[i].id);
            }
            lastClickedIdRef.current = id;
            return next;
          }
        }

        if (willSelect) next.add(id);
        else next.delete(id);
        lastClickedIdRef.current = id;
        return next;
      });
    },
    [filteredAccounts]
  );

  const selectFirstNVisible = useCallback(
    (n: number) => {
      const slice = filteredAccounts.slice(0, n).map((a) => a.id);
      setSelectedIds(new Set(slice));
    },
    [filteredAccounts]
  );

  const invertVisibleSelection = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set<number>();
      for (const a of filteredAccounts) {
        if (!prev.has(a.id)) next.add(a.id);
      }
      return next;
    });
  }, [filteredAccounts]);

  return {
    selectedIds,
    setSelectedIds,
    lastClickedIdRef,
    toggleSelectOne,
    toggleSelectAllVisible,
    invertVisibleSelection,
    selectFirstNVisible,
  };
}
