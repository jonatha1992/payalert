export const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
};

export interface Store {
  id: string;
  name: string;
}

export interface ReportFilters {
  startDate: string;
  endDate: string;
  storeId: string;
  type: 'all' | 'income' | 'expense';
  groupBy: 'day' | 'week' | 'month' | 'store' | 'category';
}

export interface ReportData extends ReportListing {
  filters: ReportFilters;
  summary: {
    income: number;
    expenses: number;
    balance: number;
    incomeCount: number;
    expenseCount: number;
    totalTransactions: number;
  };
  metrics: {
    avgTransaction: number;
    avgIncome: number;
    avgExpense: number;
    profitMargin: number;
  };
  groupedData: Array<{
    label: string;
    income: number;
    expenses: number;
    balance: number;
    count: number;
    date?: string;
  }>;
  categoriesBreakdown: Array<{
    category: string;
    type: 'income' | 'expense';
    amount: number;
    count: number;
  }>;
  storesBreakdown: Array<{
    id: string;
    name: string;
    income: number;
    expenses: number;
    balance: number;
    count: number;
  }>;
}

export interface ReportListing {
  pagination: { page: number; pageSize: number; total: number };
  transactions: Array<{
    id: string;
    type: 'income' | 'expense';
    amount: number;
    description: string | null;
    category: string | null;
    store_id: string | null;
    created_at: string;
    stores: { name: string } | null;
  }>;
}
