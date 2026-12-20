import type { NextRequest } from 'next/server';
import { pageRoute, readPageBody, resourceId, sessionBusiness } from '@/lib/server/pageRoutes';
import { validationSchemas } from '@/lib/validation/schemas';
import { deleteEmployee, updateEmployee } from '@/lib/server/employees';


export function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner'], 'No pudimos actualizar el empleado.', async (db, profile) => updateEmployee(db, sessionBusiness(profile), resourceId((await params).id), await readPageBody(request, validationSchemas.employeeUpdate)));
}

export function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pageRoute(request, ['owner'], 'No pudimos eliminar el empleado.', async (db, profile) => deleteEmployee(db, sessionBusiness(profile), resourceId((await params).id)));
}
