'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ReportQuery } from '@/lib/reports/query';

export interface Movement {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  description: string | null;
  category: string | null;
  store_id: string;
  created_at: string;
  status: string | null;
  provider: string | null;
  currency: string | null;
  connection_id: string | null;
  stores?: { name: string };
}

interface MovementResult {
  transactions: Movement[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

interface MovementFilters extends Omit<ReportQuery, 'page' | 'pageSize'> {
  startDate: string;
  endDate: string;
  storeId: string;
  type: 'all' | 'income' | 'expense';
  category: string;
}

const INITIAL_FILTERS: MovementFilters = {
  startDate: '', endDate: '', storeId: '', type: 'all', category: '',
};

export function useReportMovements(businessId?: string) {
  const [filters, setFilters] = useState<MovementFilters>(INITIAL_FILTERS);
  const [searchDraft, setSearchDraft] = useState('');
  const params = new URLSearchParams({ businessId: businessId ?? '', pageSize: '50' });
  for (const [key, value] of Object.entries({ ...filters, search: searchDraft })) {
    if (value !== '' && value !== 'all' && value !== undefined) params.set(key, String(value));
  }
  const query = businessId ? params.toString() : '';
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ query: string; businessId: string; data: MovementResult | null } | null>(null);
  const loading = Boolean(query && (pending || result?.query !== query));
  const data = businessId && result?.businessId === businessId ? result.data : null;
  const scope = useRef<{ query: string; request: AbortController } | null>(null);

  const requestMovements = useCallback((page: number, signal: AbortSignal) => {
    if (!businessId) return Promise.resolve();
    return fetch(`/api/reports/movements?${query}&page=${page}`, { signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Error al cargar movimientos');
        const data: MovementResult = await response.json();
        if (!signal.aborted) setResult({ query, businessId, data });
      })
      .catch(() => {
        if (signal.aborted) return;
        toast.error('No pudimos cargar los movimientos.');
        setResult((prior) => ({ query, businessId, data: prior?.businessId === businessId ? prior.data : null }));
      })
      .finally(() => { if (!signal.aborted) setPending(false); });
  }, [businessId, query]);

  useEffect(() => {
    if (!query) return;
    const request = new AbortController();
    scope.current = { query, request };
    void requestMovements(1, request.signal);
    return () => {
      scope.current?.request.abort();
      scope.current = null;
    };
  }, [query, requestMovements]);

  async function load(page: number) {
    if (scope.current?.query !== query) return;
    scope.current.request.abort();
    const request = new AbortController();
    scope.current = { query, request };
    setPending(true);
    await requestMovements(page, request.signal);
  }

  const exportCsv = useCallback(() => {
    if (!businessId) return;
    const params = new URLSearchParams({ businessId, format: 'csv' });
    for (const [key, value] of Object.entries({ ...filters, search: searchDraft })) {
      if (value !== '' && value !== 'all' && value !== undefined) params.set(key, String(value));
    }
    window.location.assign(`/api/reports/movements?${params}`);
  }, [businessId, filters, searchDraft]);

  const exportExcel = useCallback(() => {
    if (!businessId) return;
    const params = new URLSearchParams({ businessId, format: 'xlsx' });
    for (const [key, value] of Object.entries({ ...filters, search: searchDraft })) {
      if (value !== '' && value !== 'all' && value !== undefined) params.set(key, String(value));
    }
    window.location.assign(`/api/reports/movements?${params}`);
  }, [businessId, filters, searchDraft]);

  return { filters, setFilters, searchDraft, setSearchDraft, data, loading, load, exportCsv, exportExcel };
}
