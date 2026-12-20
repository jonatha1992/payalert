import type { NextRequest } from 'next/server';
import { listAdminUsers } from '@/lib/server/adminLists';
import { pageRoute } from '@/lib/server/pageRoutes';

export function GET(request: NextRequest) {
  return pageRoute(request, ['admin'], 'No pudimos cargar los usuarios.', (db) => listAdminUsers(db, request.nextUrl.searchParams));
}
