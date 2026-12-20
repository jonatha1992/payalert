import type { NextRequest } from 'next/server';
import { pageRoute, resourceId, sessionBusiness } from '@/lib/server/pageRoutes';
import { deleteExpense } from '@/lib/server/expenses';


export function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner'], 'No pudimos eliminar el gasto.', async (db, profile) => deleteExpense(db, sessionBusiness(profile), resourceId((await params).id)));
}
