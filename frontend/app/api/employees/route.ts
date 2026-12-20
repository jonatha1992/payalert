import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { createEmployee, listEmployees } from '@/lib/server/employees';


export function GET(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos cargar los empleados.', async (db, profile) => ({ employees: await listEmployees(db, sessionBusiness(profile)) }));
}

export function POST(request: NextRequest) {
  return pageRoute(request, ['owner'], 'No pudimos crear el empleado.', async (db, profile) => createEmployee(db, sessionBusiness(profile), await readPageBody(request, validationSchemas.employee)));
}
