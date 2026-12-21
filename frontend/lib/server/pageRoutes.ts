import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { requireRole, ScopeError, type Role, type SessionProfile } from './scope';
import { getServiceClient, getSessionProfile, scopeErrorResponse } from './session';
import type { Schema } from '@/lib/validation/schemas';
import { uuid } from '@/lib/validation/rules';

export async function pageRoute(
  request: NextRequest,
  roles: Role[],
  message: string,
  run: (db: SupabaseClient, profile: SessionProfile) => Promise<unknown>,
) {
  try {
    const profile = requireRole(await getSessionProfile(request), roles);
    const result = await run(getServiceClient(), profile);
    return result instanceof Response ? result : NextResponse.json(result);
  } catch (error) {
    const denied = scopeErrorResponse(error);
    if (denied) return denied;
    console.error('[Page API]', request.method, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export function sessionBusiness(profile: SessionProfile) {
  if (!profile.businessId) throw new ScopeError('Usuario sin negocio asignado', 403);
  return profile.businessId;
}

export async function readPageBody(request: NextRequest, schema: Schema) {
  const body: unknown = await request.json().catch(() => null);
  const result = schema(body);
  if (!result.ok) throw new ScopeError('Datos inválidos', 400);
  return result.value;
}

export function resourceId(value: string) {
  const result = uuid(value);
  if (!result.ok) throw new ScopeError('Identificador inválido', 400);
  return result.value;
}

export function requireRow<T>(result: { data: T | null; error: unknown }) {
  if (result.error) throw result.error;
  if (!result.data) throw new ScopeError('Registro no encontrado', 404);
  return result.data;
}
