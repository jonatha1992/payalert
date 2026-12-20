import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { createExpense, listExpenses } from '@/lib/server/expenses';


export function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos cargar los gastos.', async (db, profile) => ({ expenses: await listExpenses(db, sessionBusiness(profile)) }));
}

export function POST(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos crear el gasto.', async (db, profile) => createExpense(db, sessionBusiness(profile), await readPageBody(request, validationSchemas.expense)));
}
