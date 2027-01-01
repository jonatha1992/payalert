// Server-only module: shared fast-ACK handler and queued webhook processor.
import { after, NextResponse, type NextRequest } from 'next/server';
import { getConnector } from '@/lib/payments/connectors';
import { ingestWebhook, type IngestResult } from '@/lib/payments/ingest';
import type { PaymentConnector, Provider, WebhookRequest } from '@/lib/payments/types';
import { sendPushToBusiness } from '@/lib/server/push';
import { sendPaymentEmailToBusiness } from '@/lib/server/emailNotifications';
import { PostgresPaymentsRepository } from '@/lib/server/paymentsRepository';
import { WebhookQueue } from '@/lib/server/webhookQueue';
import { processBatch } from '@/lib/server/webhookWorker';
import { getServiceClient } from '@/lib/server/session';
import { applyHubPayment } from '@/lib/server/hubWebhook';

const MAX_BODY_BYTES = 256 * 1024;
const IMMEDIATE_DRAIN_LIMIT = 5;

export type BackgroundScheduler = (task: () => Promise<void>) => void;

function scheduleAfterResponse(task: () => Promise<void>): void {
  try {
    after(task);
  } catch (error) {
    const nextCode = error && typeof error === 'object' && '__NEXT_ERROR_CODE' in error
      ? (error as { __NEXT_ERROR_CODE?: unknown }).__NEXT_ERROR_CODE
      : null;
    if (nextCode === 'E468') return;
    console.error(JSON.stringify({ event: 'webhook_immediate_drain_schedule_failed' }));
  }
}

export async function toWebhookRequest(request: NextRequest): Promise<WebhookRequest> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  const query: Record<string, string> = {};
  request.nextUrl.searchParams.forEach((value, key) => { query[key] = value; });
  return { headers, query, rawBody: await request.text() };
}

export function parseWebhookPayload(rawBody: string): unknown {
  try { return JSON.parse(rawBody); } catch { return rawBody; }
}

/** Executes the authoritative provider lookup and idempotent payment ingestion. */
export async function processWebhook(
  provider: Provider,
  webhookRequest: WebhookRequest,
  connectorFactory: (provider: Provider) => PaymentConnector = getConnector,
): Promise<IngestResult> {
  const db = getServiceClient();
  const repo = new PostgresPaymentsRepository(db);
  const result = await ingestWebhook({ provider, request: webhookRequest, repo, connectorFactory });
  if (provider === 'mercado_pago') {
    const body = parseWebhookPayload(webhookRequest.rawBody);
    const value = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    const id = value.data && typeof value.data === 'object' ? (value.data as Record<string, unknown>).id : null;
    if (id != null && value.user_id != null) {
      const connection = await repo.findConnectionByProviderAccount(provider, String(value.user_id));
      if (connection) {
        const payment = await connectorFactory(provider).fetchTransaction(connection, String(id));
        await applyHubPayment(payment, db);
      }
    }
  }
  if (result.notify && result.notification && result.transactionId) {
    const { data, error } = await db.table('transactions').select('business_id')
      .eq('id', result.transactionId).maybeSingle<{ business_id: string }>();
    if (error) throw error;
    if (data) {
      const n = result.notification;
      try {
        await sendPushToBusiness({ businessId: data.business_id, storeId: n.storeId }, {
          title: 'Nuevo pago recibido',
          body: 'Hay una novedad en tus cobros.',
          tag: `payment-${result.transactionId}`,
          data: { transactionId: result.transactionId, url: '/dashboard/terminal' },
        });
      } catch {
        console.error(JSON.stringify({ event: 'webhook_push_failed', provider }));
      }
      try {
        await sendPaymentEmailToBusiness(
          { businessId: data.business_id, storeId: n.storeId },
          {
            transactionId: result.transactionId,
            amount: n.amount,
            currency: n.currency,
            provider: n.provider,
            occurredAt: n.occurredAt,
          },
        );
      } catch {
        console.error(JSON.stringify({ event: 'webhook_email_failed', provider }));
      }
    }
  }
  return result;
}

export async function handleProviderWebhook(
  provider: Provider,
  request: NextRequest,
  schedule: BackgroundScheduler = scheduleAfterResponse,
): Promise<NextResponse> {
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return NextResponse.json({ received: false }, { status: 413 });
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  const query: Record<string, string> = {};
  request.nextUrl.searchParams.forEach((value, key) => { query[key] = value; });
  const webhookRequest: WebhookRequest = { headers, query, rawBody };
  const db = getServiceClient();
  const repo = new PostgresPaymentsRepository(db);
  const payload = parseWebhookPayload(rawBody);
  const value = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const account = provider === 'mercado_pago' && value.user_id != null ? String(value.user_id) : null;
  const order = provider === 'uala' && value.uuid != null ? String(value.uuid) : null;
  let connection = account ? await repo.findConnectionByProviderAccount(provider, account)
    : order ? await repo.findConnectionByOrder(provider, order) : null;
  if (!connection && query.connection) connection = await repo.findConnectionById(query.connection);
  if (!connection || connection.provider !== provider || (account && connection.providerAccountId !== account)) {
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const parsed = getConnector(provider).parseWebhook(webhookRequest, connection);
  if (parsed.kind === 'rejected') return NextResponse.json({ received: false }, { status: 401 });
  if (parsed.kind === 'ignored') return NextResponse.json({ received: true }, { status: 200 });
  const enqueueResult = await new WebhookQueue(db).enqueue({
    provider,
    connection_id: connection.id,
    dedupe_key: parsed.externalId,
    payload: { rawBody, headers, query },
  });
  if (enqueueResult === 'enqueued') {
    schedule(async () => {
      try {
        await processBatch({ queue: new WebhookQueue(db) }, IMMEDIATE_DRAIN_LIMIT);
      } catch {
        console.error(JSON.stringify({ event: 'webhook_immediate_drain_failed', provider }));
      }
    });
  }
  return NextResponse.json({ received: true }, { status: 200 });
}
