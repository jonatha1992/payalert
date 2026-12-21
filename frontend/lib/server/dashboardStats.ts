import type { SupabaseClient } from '@supabase/supabase-js';
import { reportBatches, type FetchPage } from './reports/batches';
import { ScopeError } from './scope';

const CURRENT_COLUMNS = 'type,amount,store_id';
const PREVIOUS_COLUMNS = 'type,amount';
const RECENT_COLUMNS = 'id,type,amount,description,category,store_id,created_at';

type Measure = { type: string; amount: number | null; store_id?: string | null };
const emptyTotals = () => ({ income: 0, expenses: 0, incomeCount: 0, expenseCount: 0, totalTransactions: 0 });
type Totals = ReturnType<typeof emptyTotals>;

function add(totals: Totals, type: string, cents: number) {
  totals.totalTransactions++;
  if (type === 'income') {
    totals.income += cents;
    totals.incomeCount++;
  } else if (type === 'expense') {
    totals.expenses += cents;
    totals.expenseCount++;
  }
}

async function aggregate(fetchPage: FetchPage<Measure>) {
  const totals = emptyTotals();
  const byStore = new Map<string, Totals>();
  for await (const rows of reportBatches(fetchPage)) {
    for (const row of rows) {
      const cents = Math.round((row.amount ?? 0) * 100);
      add(totals, row.type, cents);
      if (row.store_id == null) continue;
      const store = byStore.get(row.store_id) ?? emptyTotals();
      add(store, row.type, cents);
      byStore.set(row.store_id, store);
    }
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
  db: SupabaseClient,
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

  function query<Columns extends string>(columns: Columns, from: string, until: string, exact = false) {
    const scoped = db.from('transactions').select(columns, exact ? { count: 'exact' } : undefined)
      .eq('business_id', businessId).neq('status', 'pending')
      .gte('created_at', from).lt('created_at', until)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).abortSignal(signal);
    return storeId ? scoped.eq('store_id', storeId) : scoped;
  }

  function fetchBatches(columns: string, start: string, end: string): FetchPage<Measure> {
    return async (from, to) => {
      const { data, error, count } = await query(columns, start, end, from === 0).range(from, to)
        .overrideTypes<Measure[], { merge: false }>();
      if (error) throw error;
      return { rows: data ?? [], total: count };
    };
  }

  const from = midnight(firstDay, 0);
  const until = midnight(lastDay, 1);
  const [current, previous, recent, stores] = await Promise.all([
    aggregate(fetchBatches(CURRENT_COLUMNS, from, until)),
    aggregate(fetchBatches(PREVIOUS_COLUMNS, midnight(firstDay, -1), midnight(lastDay, 0))),
    query(RECENT_COLUMNS, from, until).limit(10),
    db.from('stores').select('id,name').eq('business_id', businessId).abortSignal(signal),
  ]);
  if (recent.error) throw recent.error;
  if (stores.error) throw stores.error;
  const storeList = stores.data ?? [];

  const { totals, byStore } = current;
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
