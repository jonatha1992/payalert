import { reportBatches, type FetchPage } from './batches';

export type GroupBy = 'day' | 'week' | 'month' | 'store' | 'category';
export type ReportMeasure = {
  type: 'income' | 'expense';
  amount: number;
  category: string | null;
  store_id: string | null;
  created_at: string;
  stores: { name: string } | null;
};

const dateLabel = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const empty = () => ({ income: 0, expenses: 0, incomeCount: 0, expenseCount: 0 });
type Totals = ReturnType<typeof empty>;

function bucket<K, V>(map: Map<K, V>, key: K, init: () => V) {
  let value = map.get(key);
  if (!value) {
    value = init();
    map.set(key, value);
  }
  return value;
}

function add(totals: Totals, type: ReportMeasure['type'], cents: number) {
  if (type === 'income') {
    totals.income += cents;
    totals.incomeCount++;
  } else {
    totals.expenses += cents;
    totals.expenseCount++;
  }
}

function amounts({ income, expenses, incomeCount, expenseCount }: Totals) {
  return { income: income / 100, expenses: expenses / 100, balance: (income - expenses) / 100, count: incomeCount + expenseCount };
}

function periodKey(timestamp: string, groupBy: GroupBy) {
  if (groupBy === 'month') return timestamp.slice(0, 7);
  if (groupBy !== 'week') return timestamp.slice(0, 10);
  const date = new Date(timestamp);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function periodLabel(key: string, groupBy: GroupBy, today: string, yesterday: string) {
  if (groupBy === 'month') return `${monthNames[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
  const label = key === today ? 'Hoy' : key === yesterday ? 'Ayer' : dateLabel.format(new Date(key));
  return groupBy === 'week' ? `Semana del ${label}` : label;
}

export async function aggregateReport(fetchPage: FetchPage<ReportMeasure>, groupBy: GroupBy) {
  const totals = empty();
  const periods = new Map<string, Totals>();
  const categories = new Map<string, Totals>();
  const stores = new Map<string | null, Totals & { name: string }>();
  for await (const rows of reportBatches(fetchPage)) {
    for (const row of rows) {
      const cents = Math.round(row.amount * 100);
      add(totals, row.type, cents);
      add(bucket(categories, row.category || 'Sin categoría', empty), row.type, cents);
      add(bucket(stores, row.store_id, () => ({ ...empty(), name: row.stores?.name || 'Sin tienda' })), row.type, cents);
      if (groupBy !== 'store' && groupBy !== 'category') {
        add(bucket(periods, periodKey(row.created_at, groupBy), empty), row.type, cents);
      }
    }
  }

  const { count, ...summaryAmounts } = amounts(totals);
  const { income, expenses, incomeCount, expenseCount } = totals;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const groupedData = groupBy === 'store'
    ? [...stores.values()].sort((a, b) => b.income - a.income).map((data) => ({ label: data.name, ...amounts(data) }))
    : groupBy === 'category'
      ? [...categories].sort(([, a], [, b]) => b.expenses - a.expenses).map(([label, data]) => ({ label, ...amounts(data) }))
      : [...periods].sort(([a], [b]) => a.localeCompare(b))
        .map(([date, data]) => ({ label: periodLabel(date, groupBy, today, yesterday), date, ...amounts(data) }));

  return {
    summary: { ...summaryAmounts, incomeCount, expenseCount, totalTransactions: count },
    metrics: {
      avgTransaction: count ? Math.round((income + expenses) / count) / 100 : 0,
      avgIncome: incomeCount ? Math.round(income / incomeCount) / 100 : 0,
      avgExpense: expenseCount ? Math.round(expenses / expenseCount) / 100 : 0,
      profitMargin: income > 0 ? Math.round((income - expenses) / income * 10_000) / 100 : 0,
    },
    groupedData,
    categoriesBreakdown: [...categories].flatMap(([category, data]) => [
      { category, type: 'income' as const, amount: data.income / 100, count: data.incomeCount },
      { category, type: 'expense' as const, amount: data.expenses / 100, count: data.expenseCount },
    ]).filter((data) => data.count > 0).sort((a, b) => b.amount - a.amount).slice(0, 10),
    storesBreakdown: [...stores].sort(([, a], [, b]) => b.income + b.expenses - a.income - a.expenses).slice(0, 10)
      .map(([id, data]) => ({ id, name: data.name, ...amounts(data) })),
  };
}
