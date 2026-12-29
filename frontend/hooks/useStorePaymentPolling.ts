import { useEffect, useEffectEvent } from 'react';
import { pageApi } from '@/lib/ui/pageApi';

interface PaymentMovement {
    id: string;
    amount: number;
    created_at: string;
    status: string;
    provider: string;
}

const POLL_MS = 30_000;

export function useStorePaymentPolling(
    scope: { businessId: string; storeId: string } | null,
    onSnapshot: (rows: PaymentMovement[], previous: PaymentMovement[] | null) => void,
) {
    const businessId = scope?.businessId;
    const storeId = scope?.storeId;
    const publish = useEffectEvent(onSnapshot);

    useEffect(() => {
        if (!businessId || !storeId) return;
        const controller = new AbortController();
        const params = new URLSearchParams({ businessId, storeId, direction: 'inbound', category: 'Ventas', pageSize: '50' });
        let previous: PaymentMovement[] | null = null;
        let timer: number | undefined;
        let inFlight = false;
        let nextPoll = 0;

        async function poll() {
            if (controller.signal.aborted || document.hidden || inFlight) return;
            inFlight = true;
            try {
                const { transactions } = await pageApi<{ transactions: PaymentMovement[] }>(
                    `/api/reports/movements?${params}`,
                    { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) },
                );
                if (controller.signal.aborted || document.hidden) return;
                publish(transactions, previous);
                previous = transactions;
            } catch (error) {
                if (!controller.signal.aborted) console.error('[StorePaymentPolling] No se pudieron actualizar los movimientos:', error);
            } finally {
                inFlight = false;
                nextPoll = Date.now() + POLL_MS;
                schedule();
            }
        }

        function schedule() {
            window.clearTimeout(timer);
            if (!controller.signal.aborted && !document.hidden && !inFlight) {
                timer = window.setTimeout(() => void poll(), Math.max(0, nextPoll - Date.now()));
            }
        }

        document.addEventListener('visibilitychange', schedule);
        schedule();
        return () => {
            controller.abort();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', schedule);
        };
    }, [businessId, storeId]);
}