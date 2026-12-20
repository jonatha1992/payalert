import { NextResponse, type NextRequest } from 'next/server';
import { getSessionProfile, scopeErrorResponse } from '@/lib/server/session';
import { requireRole } from '@/lib/server/scope';

export async function GET(request: NextRequest) {
  try {
    const { role } = requireRole(await getSessionProfile(request), ['admin', 'owner', 'employee']);
    return NextResponse.json({ role });
  } catch (error) {
    const denied = scopeErrorResponse(error);
    if (denied) return denied;
    console.error('[Session API] profile lookup failed');
    return NextResponse.json({ error: 'No pudimos cargar el perfil.' }, { status: 500 });
  }
}
