import { useCallback, useEffect, useState } from 'react';
import { PipelineStage } from '../../shared/types';

export interface GlobalFilters {
  year: number;
  bidang: string[];
  area: string[];
  equipmentTypeId: string[];
  stage: PipelineStage[];
  search: string;
  onlyAttention: boolean;
}

function readFiltersFromUrl(): GlobalFilters {
  const params = new URLSearchParams(window.location.search);
  const yearParam = Number(params.get('year'));
  return {
    year: yearParam === 2024 || yearParam === 2025 || yearParam === 2026 ? yearParam : 2026,
    bidang: params.get('bidang')?.split(',').filter(Boolean) || [],
    area: params.get('area')?.split(',').filter(Boolean) || [],
    equipmentTypeId: params.get('equipmentTypeId')?.split(',').filter(Boolean) || [],
    stage: (params.get('stage')?.split(',').filter(Boolean) as PipelineStage[]) || [],
    search: params.get('search') || '',
    onlyAttention: params.get('onlyAttention') === 'true',
  };
}

export function buildFilterQueryString(filters: Partial<GlobalFilters>): string {
  const params = new URLSearchParams();
  if (filters.year) params.set('year', String(filters.year));
  if (filters.bidang && filters.bidang.length > 0) params.set('bidang', filters.bidang.join(','));
  if (filters.area && filters.area.length > 0) params.set('area', filters.area.join(','));
  if (filters.equipmentTypeId && filters.equipmentTypeId.length > 0) {
    params.set('equipmentTypeId', filters.equipmentTypeId.join(','));
  }
  if (filters.stage && filters.stage.length > 0) params.set('stage', filters.stage.join(','));
  if (filters.search && filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.onlyAttention) params.set('onlyAttention', 'true');
  return params.toString();
}

export function useGlobalFilters() {
  const [filters, setFiltersState] = useState<GlobalFilters>(readFiltersFromUrl);

  useEffect(() => {
    const onPopState = () => {
      setFiltersState(readFiltersFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const updateFilters = useCallback((patch: Partial<GlobalFilters>) => {
    setFiltersState((prev) => {
      const next = { ...prev, ...patch };
      const qs = buildFilterQueryString(next);
      const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
      window.history.replaceState(null, '', url);
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => {
    const next: GlobalFilters = {
      year: 2026,
      bidang: [],
      area: [],
      equipmentTypeId: [],
      stage: [],
      search: '',
      onlyAttention: false,
    };
    setFiltersState(next);
    const qs = buildFilterQueryString({ year: 2026 });
    window.history.replaceState(null, '', `${window.location.pathname}?${qs}`);
  }, []);

  return { filters, updateFilters, resetFilters };
}
