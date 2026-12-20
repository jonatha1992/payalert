import { BarChart3, DollarSign, PieChart as PieChartIcon, Store, TrendingDown, TrendingUp } from 'lucide-react';
import { formatCurrency, type ReportData } from './reportData';

export function OverviewTab({ data }: { data: ReportData }) {
  return (
    <div className="space-y-6">
      {/* Tarjetas de resumen */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SummaryCard
          title="Ingresos Totales"
          value={formatCurrency(data.summary.income)}
          subtitle={`${data.summary.incomeCount} transacciones`}
          icon={TrendingUp}
          color="emerald"
        />
        <SummaryCard
          title="Gastos Totales"
          value={formatCurrency(data.summary.expenses)}
          subtitle={`${data.summary.expenseCount} transacciones`}
          icon={TrendingDown}
          color="rose"
        />
        <SummaryCard
          title="Balance Neto"
          value={formatCurrency(data.summary.balance)}
          subtitle={`Margen: ${data.metrics.profitMargin.toFixed(1)}%`}
          icon={DollarSign}
          color={data.summary.balance >= 0 ? 'emerald' : 'rose'}
        />
        <SummaryCard
          title="Promedio por Transacción"
          value={formatCurrency(data.metrics.avgTransaction)}
          subtitle={`${data.summary.totalTransactions} totales`}
          icon={BarChart3}
          color="blue"
        />
      </div>

      {/* Desglose por tienda */}
      {data.storesBreakdown.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Store size={20} className="text-blue-600" />
              Desglose por Sucursal
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead className="bg-gray-50 dark:bg-gray-900">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Sucursal
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Ingresos
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Gastos
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Balance
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Transacciones
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {data.storesBreakdown.map((store) => (
                  <tr key={store.id}>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                      {store.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-emerald-600">
                      {formatCurrency(store.income)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-rose-600">
                      {formatCurrency(store.expenses)}
                    </td>
                    <td className={`px-6 py-4 whitespace-nowrap text-sm text-right font-medium ${
                      store.balance >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}>
                      {formatCurrency(store.balance)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-500">
                      {store.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Top categorías */}
      {data.categoriesBreakdown.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <PieChartIcon size={20} className="text-purple-600" />
              Top Categorías
            </h3>
          </div>
          <div className="p-4">
            <div className="space-y-3">
              {data.categoriesBreakdown.slice(0, 5).map((cat, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-3 h-3 rounded-full ${
                        cat.type === 'income' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-sm text-gray-900 dark:text-white">{cat.category}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      cat.type === 'income'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}>
                      {cat.type === 'income' ? 'Ingreso' : 'Gasto'}
                    </span>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-medium ${
                      cat.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                    }`}>
                      {formatCurrency(cat.amount)}
                    </p>
                    <p className="text-xs text-gray-500">{cat.count} trans.</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ElementType;
  color: 'emerald' | 'rose' | 'blue';
}) {
  const colorClasses = {
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400',
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400',
  };

  return (
    <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">{title}</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
          <p className="text-sm text-gray-500 mt-1">{subtitle}</p>
        </div>
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>
          <Icon size={24} />
        </div>
      </div>
    </div>
  );
}
