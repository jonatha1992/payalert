import { and, count, eq, gte, lt, ne } from 'drizzle-orm';
import { transactions } from '@/db/schema';
import type { DataStore } from '@/lib/server/dataStore';
import { sumCents } from './reports/aggregate';
import { ScopeError } from './scope';

const RECENT_COLUMNS = 'id,type,amount,description,category,store_id,created_at';

type Group = { storeId: string | null; type: string; count: number; cents: number };
const emptyTotals = () => ({ income: 0, expenses: 0, incomeCount: 0, expenseCount: 0, totalTransactions: 0 });
type Totals = ReturnType<typeof emptyTotals>;

function add(totals: Totals, { type, count, cents }: Group) {
  totals.totalTransactions += count;
  if (type === 'income') {
    totals.income += cents;
    totals.incomeCount += count;
  } else if (type === 'expense') {
    totals.expenses += cents;
    totals.expenseCount += count;
  }
}

function aggregate(groups: Group[]) {
  const totals = emptyTotals();
  const byStore = new Map<string, Totals>();
  for (const group of groups) {
    add(totals, group);
    if (group.storeId == null) continue;
    const store = byStore.get(group.storeId) ?? emptyTotals();
    add(store, group);
    byStore.set(group.storeId, store);
  }
  return { totals, byStore };
}

function parseDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ScopeError('Fecha inválida', 400);
  }
  return date;
}

function midnight(date: Date, days: number) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString();
}

function percentChange(current: number, previous: number) {
  return previous > 0 ? Math.round(((current - previous) / previous) * 10_000) / 100 : current > 0 ? 100 : 0;
}

function amounts({ income, expenses }: Totals) {
  return { income: income / 100, expenses: expenses / 100, balance: (income - expenses) / 100 };
}

export async function readDashboardStats(
  db: DataStore,
  businessId: string,
  storeId: string | null,
  params: URLSearchParams,
  signal: AbortSignal,
) {
  const today = new Date().toISOString().slice(0, 10);
  const start = params.get('startDate') || today;
  const end = params.get('endDate') || today;
  const firstDay = parseDate(start);
  const lastDay = parseDate(end);
  if (start > end) throw new ScopeError('Rango de fechas inválido', 400);

  function recentQuery(from: string, until: string) {
    const scoped = db.table('transactions').select(RECENT_COLUMNS)
      .eq('business_id', businessId).neq('status', 'pending')
      .gte('created_at', from).lt('created_at', until)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).abortSignal(signal);
    return storeId ? scoped.eq('store_id', storeId) : scoped;
  }

  // One row per store and type, so the transfer does not grow with the number of movements.
  function groupedQuery(from: string, until: string) {
    return db.db.select({ storeId: transactions.store_id, type: transactions.type, count: count(), cents: sumCents(transactions.amount) })
      .from(transactions)
      .where(and(
        eq(transactions.business_id, businessId), ne(transactions.status, 'pending'),
        gte(transactions.created_at, from), lt(transactions.created_at, until),
        storeId ? eq(transactions.store_id, storeId) : undefined,
      ))
      .groupBy(transactions.store_id, transactions.type);
  }

  const from = midnight(firstDay, 0);
  const until = midnight(lastDay, 1);
  signal.throwIfAborted();
  const [currentGroups, previousGroups, recent, stores] = await Promise.all([
    groupedQuery(from, until),
    groupedQuery(midnight(firstDay, -1), midnight(lastDay, 0)),
    recentQuery(from, until).limit(10),
    db.table('stores').select('id,name').eq('business_id', businessId).abortSignal(signal),
  ]);
  if (recent.error) throw recent.error;
  if (stores.error) throw stores.error;
  const storeList = stores.data ?? [];

  const { totals, byStore } = aggregate(currentGroups);
  const previous = aggregate(previousGroups);
  const { incomeCount, expenseCount, totalTransactions } = totals;
  return {
    summary: { ...amounts(totals), incomeCount, expenseCount, totalTransactions, activeStores: storeList.length },
    trends: {
      incomeChange: percentChange(totals.income, previous.totals.income),
      expensesChange: percentChange(totals.expenses, previous.totals.expenses),
      period: { start, end },
    },
    recentTransactions: (recent.data ?? []).map((row) => ({
      id: row.id,
      type: row.type,
      amount: row.amount,
      description: row.description,
      category: row.category,
      storeId: row.store_id,
      createdAt: row.created_at,
    })),
    storeBreakdown: storeList.map(({ id, name }) => {
      const store = byStore.get(id) ?? emptyTotals();
      return { id, name, ...amounts(store), transactionCount: store.totalTransactions };
    }).sort((a, b) => b.income - a.income),
  };
}
