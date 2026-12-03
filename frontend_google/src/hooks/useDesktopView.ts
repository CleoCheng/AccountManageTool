import { useState, useCallback } from 'react';

export type TableDensity = 'comfortable' | 'compact';

export function useDesktopView() {
  // Desktop View Mode ('table' = 密集表格, 'cards' = 紧凑卡片)
  const [desktopViewMode, setDesktopViewMode] = useState<'table' | 'cards'>(() => {
    try {
      return localStorage.getItem('ag_desktop_view_mode') === 'cards' ? 'cards' : 'table';
    } catch {
      return 'table';
    }
  });

  // Table Row Density ('comfortable' = 舒适留白, 'compact' = 高密紧凑)
  const [tableDensity, setTableDensity] = useState<TableDensity>(() => {
    try {
      return localStorage.getItem('ag_table_density') === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  const switchDesktopView = useCallback((mode: 'table' | 'cards') => {
    setDesktopViewMode(mode);
    try {
      localStorage.setItem('ag_desktop_view_mode', mode);
    } catch {
      // ignore
    }
  }, []);

  const toggleTableDensity = useCallback(() => {
    setTableDensity((prev) => {
      const next: TableDensity = prev === 'comfortable' ? 'compact' : 'comfortable';
      try {
        localStorage.setItem('ag_table_density', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return { desktopViewMode, switchDesktopView, tableDensity, toggleTableDensity };
}
