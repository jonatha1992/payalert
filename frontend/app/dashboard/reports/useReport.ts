import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { pageApi } from '@/lib/ui/pageApi';
import type { ReportData, ReportFilters, ReportListing, Store } from './reportData';

export type ListOptions = { page: number; search: string; sort: 'asc' | 'desc' };
const firstPage: ListOptions = { page: 1, search: '', sort: 'desc' };

function reportParams(filters: ReportFilters) {
  return new URLSearchParams({
    startDate: filters.startDate,
    endDate: filters.endDate,
    groupBy: filters.groupBy,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.type !== 'all' && { type: filters.type }),
  });
}

function listParams(params: URLSearchParams, options: ListOptions) {
  const result = new URLSearchParams(params);
  if (options.page > 1) result.set('page', String(options.page));
  if (options.search) result.set('search', options.search);
  if (options.sort === 'asc') result.set('sort', options.sort);
  return result;
}

export function useReport(businessId: string | undefined) {
  const [stores, setStores] = useState<Store[]>([]);
  const [loaded, setLoaded] = useState<{ data: ReportData; params: URLSearchParams; options: ListOptions } | null>(null);
  const [pending, setPending] = useState<'report' | 'list' | null>(null);
  const request = useRef<AbortController | null>(null);
  const [{ today, thirtyDaysAgo }] = useState(() => {
    const now = Date.now();
    return {
      today: new Date(now).toISOString().split('T')[0],
      thirtyDaysAgo: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    };
  });

  const [filters, setFilters] = useState<ReportFilters>({
    startDate: thirtyDaysAgo,
    endDate: today,
    storeId: '',
    type: 'all',
    groupBy: 'day',
  });

  useEffect(() => {
    if (!businessId) return;
    const controller = new AbortController();
    void pageApi<{ stores: Store[] }>('/api/stores', { signal: controller.signal })
      .then(({ stores }) => setStores(stores))
      .catch(() => { if (!controller.signal.aborted) toast.error('No pudimos cargar las sucursales.'); });
    return () => controller.abort();
  }, [businessId]);

  async function load(params: URLSearchParams, options: ListOptions, listOnly: boolean, remember: boolean) {
    if (!businessId || (listOnly && !loaded)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(listOnly ? 'list' : 'report');
    const query = listParams(params, options);
    const url = `/api/reports?${query}`;
    try {
      const init = { signal: controller.signal };
      const data = listOnly && loaded
        ? { ...loaded.data, ...await pageApi<ReportListing>(`${url}&view=transactions`, init) }
        : await pageApi<ReportData>(url, init);
      if (controller.signal.aborted) return;
      setLoaded({ data, params, options });
      if (remember && window.location.search !== `?${query}`) window.history.pushState(null, '', `?${query}`);
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : 'No pudimos cargar el reporte.');
    } finally {
      if (request.current === controller) setPending(null);
    }
  }

  useEffect(() => {
    if (!businessId) return;
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const type = params.get('type');
      const groupBy = params.get('groupBy');
      const restored: ReportFilters = {
        startDate: params.get('startDate') || thirtyDaysAgo,
        endDate: params.get('endDate') || today,
        storeId: params.get('storeId') || '',
        type: type === 'income' || type === 'expense' ? type : 'all',
        groupBy: groupBy === 'week' || groupBy === 'month' || groupBy === 'store' || groupBy === 'category' ? groupBy : 'day',
      };
      const page = Number(params.get('page'));
      setFilters(restored);
      void load(reportParams(restored), {
        page: Number.isSafeInteger(page) && page > 0 ? page : 1,
        search: params.get('search') || '', sort: params.get('sort') === 'asc' ? 'asc' : 'desc',
      }, false, false);
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => {
      request.current?.abort();
      window.removeEventListener('popstate', restore);
    };
    // Draft and list changes are applied by their controls; only the scope reinitializes this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  return {
    stores, filters, setFilters, reportData: loaded?.data, loading: pending === 'report', listingLoading: pending === 'list',
    listOptions: loaded?.options ?? firstPage,
    fetchReport: () => load(reportParams(filters), firstPage, false, true),
    fetchTransactions: (options: ListOptions) => loaded && load(loaded.params, options, true, true),
    csvUrl: loaded && `/api/reports?${loaded.params}&format=csv`,
  };
}
