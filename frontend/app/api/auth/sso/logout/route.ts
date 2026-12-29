import { handleWebSsoPost } from '@/lib/server/webSsoRoutes';

export const runtime = 'nodejs';
export const POST = handleWebSsoPost('logout');