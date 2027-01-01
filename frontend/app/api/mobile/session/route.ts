import { handleWebSsoPost } from '@/lib/server/webSsoRoutes';

export const POST = handleWebSsoPost('login', 'mobile');
export const DELETE = handleWebSsoPost('logout', 'mobile');
