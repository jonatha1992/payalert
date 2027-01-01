import { count, gte, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { client_apps, hub_charges, payment_connections } from '@/db/schema';
import { getSessionProfile, getServiceClient } from '@/lib/server/session';
import { ScopeError } from '@/lib/server/scope';

async function countRows(db: ReturnType<typeof getServiceClient>, table: keyof typeof import('@/db/schema')) {
  const { count: total, error } = await db.table(table).select('*', { count: 'exact', head: true });
  if (error) throw error;
  return total ?? 0;
}

export async function GET(request: NextRequest) {
  try {
    const profile = await getSessionProfile(request);
    if (!profile) throw new ScopeError('No autenticado', 401);
    if (profile.role !== 'admin') throw new ScopeError('Permiso insuficiente', 403);

    const db = getServiceClient();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const month = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const chargesWith = (status: string, since: string) =>
      sql<number>`count(*) filter (where ${hub_charges.status} = ${status} and ${hub_charges.created_at} >= ${since})`.mapWith(Number);
    const [businesses, users, [apps], connections, [charges], auditResult] = await Promise.all([
      countRows(db, 'businesses'), countRows(db, 'users'),
      db.db.select({
        total: count(),
        unconnected: sql<number>`count(*) filter (where ${client_apps.connection_id} is null)`.mapWith(Number),
      }).from(client_apps),
      db.db.select({
        provider: payment_connections.provider,
        total: count(),
        connected: sql<number>`count(*) filter (where ${payment_connections.status} = 'CONNECTED')`.mapWith(Number),
      }).from(payment_connections).groupBy(payment_connections.provider),
      db.db.select({
        todayApproved: chargesWith('approved', today), todayPending: chargesWith('pending', today),
        monthApproved: chargesWith('approved', month), monthPending: chargesWith('pending', month),
      }).from(hub_charges).where(gte(hub_charges.created_at, month)),
      db.table('audit_logs').select('action,created_at,user_id,users(email,first_name,last_name)').order('created_at', { ascending: false }).limit(8),
    ]);
    if (auditResult.error) throw auditResult.error;
    const providerCounts = (provider: string) => {
      const { total = 0, connected = 0 } = connections.find((row) => row.provider === provider) ?? {};
      return { total, connected, disconnected: total - connected };
    };
    return NextResponse.json({
      businesses, users,
      apps,
      connections: { total: connections.reduce((sum, row) => sum + row.total, 0), mercado_pago: providerCounts('mercado_pago'), uala: providerCounts('uala') },
      charges: {
        today: { approved: charges.todayApproved, pending: charges.todayPending },
        month: { approved: charges.monthApproved, pending: charges.monthPending },
      },
      activity: (auditResult.data ?? []).map((event) => {
        const user = Array.isArray(event.users) ? event.users[0] : event.users;
        return { action: event.action, created_at: event.created_at, actor: user?.email || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Usuario eliminado' };
      }),
    });
  } catch (error) {
    if (error instanceof ScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[Admin overview] load failed');
    return NextResponse.json({ error: 'No pudimos cargar el resumen del sistema.' }, { status: 500 });
  }
}
