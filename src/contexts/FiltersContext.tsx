import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { TransactionType } from '@/types';

// ═══════════════════════════════════════════════════════════════
// 🔎 Filters — estado de filtros de movimientos compartido con el
//    modal de filtros (ruta nativa).
// ═══════════════════════════════════════════════════════════════

export type TypeFilter = 'all' | TransactionType;

const defaultFilters = {
  typeFilter: 'all' as TypeFilter,
  selectedCategories: [] as string[],
  selectedPaymentMethods: [] as string[],
  onlyPending: false,
  hideMsi: false,
};

export type FiltersState = typeof defaultFilters;

interface FiltersContextValue {
  typeFilter: TypeFilter;
  setTypeFilter: (f: TypeFilter) => void;
  selectedCategories: string[];
  toggleCategory: (id: string) => void;
  /** IDs de métodos de pago seleccionados (vacío = todos) */
  selectedPaymentMethods: string[];
  togglePaymentMethod: (id: string) => void;
  /** Solo movimientos pendientes de desglosar */
  onlyPending: boolean;
  setOnlyPending: (v: boolean) => void;
  hideMsi: boolean;
  setHideMsi: (v: boolean) => void;
  /** Limpia todos los filtros (la búsqueda vive en la pantalla). */
  clearFilters: () => void;
}

const FiltersContext = createContext<FiltersContextValue | null>(null);

export function FiltersProvider({ children, persistence }: {
  children: ReactNode;
  persistence?: {
    read: () => FiltersState | undefined;
    write: (filters: FiltersState) => void;
  };
}) {
  const [filters, setFilters] = useState(() => persistence?.read() ?? defaultFilters);

  useEffect(() => {
    persistence?.write(filters);
  }, [filters, persistence]);

  const value = useMemo<FiltersContextValue>(
    () => ({
      ...filters,
      setTypeFilter: (typeFilter) => setFilters((prev) => ({ ...prev, typeFilter })),
      toggleCategory: (id) => setFilters((prev) => ({
        ...prev,
        selectedCategories: toggleSelection(prev.selectedCategories, id),
      })),
      togglePaymentMethod: (id) => setFilters((prev) => ({
        ...prev,
        selectedPaymentMethods: toggleSelection(prev.selectedPaymentMethods, id),
      })),
      setOnlyPending: (onlyPending) => setFilters((prev) => ({ ...prev, onlyPending })),
      setHideMsi: (hideMsi) => setFilters((prev) => ({ ...prev, hideMsi })),
      clearFilters: () => setFilters(defaultFilters),
    }),
    [filters]
  );

  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>;
}

function toggleSelection(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}

export function useFilters(): FiltersContextValue {
  const ctx = useContext(FiltersContext);
  if (!ctx) throw new Error('useFilters must be used within FiltersProvider');
  return ctx;
}
