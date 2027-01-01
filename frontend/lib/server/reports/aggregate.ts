import { asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { stores, transactions } from '@/db/schema';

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
const periodFormats = { day: ['day', 'YYYY-MM-DD'], week: ['week', 'YYYY-MM-DD'], month: ['month', 'YYYY-MM'] } as const;

/** Exact numeric sum expressed in integer cents: no floating point inside the database. */
export function sumCents(amount: PgColumn | SQL.Aliased, filter?: SQL) {
  const where = filter ? sql` filter (where ${filter})` : sql``;
  return sql<number>`(coalesce(sum(${amount})${where}, 0) * 100)::bigint`.mapWith(Number);
}

type Totals = { income: number; expenses: number; incomeCount: number; expenseCount: number };

function amounts({ income, expenses, incomeCount, expenseCount }: Totals) {
  return { income: income / 100, expenses: expenses / 100, balance: (income - expenses) / 100, count: incomeCount + expenseCount };
}

function periodLabel(key: string, groupBy: GroupBy, today: string, yesterday: string) {
  if (groupBy === 'month') return `${monthNames[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;
  const label = key === today ? 'Hoy' : key === yesterday ? 'Ayer' : dateLabel.format(new Date(key));
  return groupBy === 'week' ? `Semana del ${label}` : label;
}

export async function aggregateReport(db: NodePgDatabase, filter: SQL | undefined, groupBy: GroupBy) {
  const [unit, format] = groupBy === 'store' || groupBy === 'category' ? periodFormats.day : periodFormats[groupBy];
  // One snapshot, so totals, groups and rankings always describe the same rows.
  const { totals, categoryRanking, storeRanking, groupedData } = await db.transaction(async (tx) => {
    const rows = tx.$with('report_rows').as(tx.select({
      type: transactions.type,
      amount: transactions.amount,
      storeId: transactions.store_id,
      storeName: sql<string>`coalesce(nullif(${stores.name}, ''), 'Sin tienda')`.as('store_name'),
      category: sql<string>`coalesce(nullif(${transactions.category}, ''), 'Sin categoría')`.as('category_name'),
      period: sql<string>`to_char(date_trunc(${sql.raw(`'${unit}'`)}, ${transactions.created_at} at time zone 'UTC'), ${sql.raw(`'${format}'`)})`.as('period'),
      // Position in the newest-first listing: breaks ranking ties the same way the detail reads.
      position: sql<number>`row_number() over (order by ${transactions.created_at} desc, ${transactions.id} desc)`.as('position'),
    }).from(transactions).leftJoin(stores, eq(transactions.store_id, stores.id)).where(filter));

    const isIncome = sql`${rows.type} = 'income'`;
    const isExpense = sql`${rows.type} = 'expense'`;
    const columns = {
      income: sumCents(rows.amount, isIncome),
      expenses: sumCents(rows.amount, isExpense),
      incomeCount: sql<number>`count(*) filter (where ${isIncome})`.mapWith(Number),
      expenseCount: sql<number>`count(*) filter (where ${isExpense})`.mapWith(Number),
    };
    const newest = asc(sql`min(${rows.position})`);
    const storeGroups = () => tx.with(rows).select({ id: rows.storeId, name: rows.storeName, ...columns })
      .from(rows).groupBy(rows.storeId, rows.storeName);

    const [totals] = await tx.with(rows).select(columns).from(rows);
    const categoryRanking = await tx.with(rows)
      .select({ category: rows.category, type: sql<'income' | 'expense'>`${rows.type}`, cents: sumCents(rows.amount), count: count() })
      .from(rows).groupBy(rows.category, rows.type)
      .orderBy(desc(sql`sum(${rows.amount})`), asc(sql`min(min(${rows.position})) over (partition by ${rows.category})`), desc(rows.type))
      .limit(10);
    const storeRanking = await storeGroups().orderBy(desc(sql`sum(${rows.amount})`), newest).limit(10);

    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
    const groupedData = groupBy === 'store'
      ? (await storeGroups().orderBy(desc(columns.income), newest)).map((data) => ({ label: data.name, ...amounts(data) }))
      : groupBy === 'category'
        ? (await tx.with(rows).select({ label: rows.category, ...columns }).from(rows).groupBy(rows.category)
          .orderBy(desc(columns.expenses), newest)).map(({ label, ...data }) => ({ label, ...amounts(data) }))
        : (await tx.with(rows).select({ date: rows.period, ...columns }).from(rows).groupBy(rows.period).orderBy(asc(rows.period)))
          .map(({ date, ...data }) => ({ label: periodLabel(date, groupBy, today, yesterday), date, ...amounts(data) }));
    return { totals, categoryRanking, storeRanking, groupedData };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });

  const { count: total, ...summaryAmounts } = amounts(totals);
  const { income, expenses, incomeCount, expenseCount } = totals;

  return {
    summary: { ...summaryAmounts, incomeCount, expenseCount, totalTransactions: total },
    metrics: {
      avgTransaction: total ? Math.round((income + expenses) / total) / 100 : 0,
      avgIncome: incomeCount ? Math.round(income / incomeCount) / 100 : 0,
      avgExpense: expenseCount ? Math.round(expenses / expenseCount) / 100 : 0,
      profitMargin: income > 0 ? Math.round((income - expenses) / income * 10_000) / 100 : 0,
    },
    groupedData,
    categoriesBreakdown: categoryRanking.map(({ category, type, cents, count }) => ({ category, type, amount: cents / 100, count })),
    storesBreakdown: storeRanking.map(({ id, name, ...data }) => ({ id, name, ...amounts(data) })),
  };
}
