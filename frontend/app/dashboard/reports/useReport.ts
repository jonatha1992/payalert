import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { pageApi } from '@/lib/ui/pageApi';
import type { ReportData, ReportFilters, Store } from './reportData';

export function useReport(businessId: string | undefined) {
  const [stores, setStores] = useState<Store[]>([]);
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const today = new Date().toISOString().split('T')[0];
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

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

  const fetchReport = async () => {
    if (!businessId) return;

    setLoading(true);
    try {
      const params = new URLSearchParams({
        startDate: filters.startDate,
        endDate: filters.endDate,
        groupBy: filters.groupBy,
        ...(filters.storeId && { storeId: filters.storeId }),
        ...(filters.type !== 'all' && { type: filters.type }),
      });

      setReportData(await pageApi<ReportData>(`/api/reports?${params}`));
    } catch {
      toast.error('Error al cargar el reporte');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (businessId) void fetchReport();
    // The filter draft is applied only by the report buttons.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  return { stores, reportData, loading, filters, setFilters, fetchReport };
}
