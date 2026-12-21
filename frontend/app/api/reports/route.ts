import type { NextRequest } from 'next/server';
import { pageRoute, sessionBusiness } from '@/lib/server/pageRoutes';
import { readTransactionsReport } from '@/lib/server/reports/transactions';

export async function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'Error interno del servidor', async (db, profile) => {
    const { searchParams } = request.nextUrl;
    const businessId = sessionBusiness(profile);
    return readTransactionsReport(db, businessId, searchParams, request.signal);
  });
}
