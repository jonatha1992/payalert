'use client';

import { useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { ChartsTab } from './ChartsTab';
import { OverviewTab } from './OverviewTab';
import { ReportFiltersPanel } from './ReportFiltersPanel';
import { TransactionsTab } from './TransactionsTab';
import { useReport } from './useReport';

const exportClass = 'flex items-center space-x-2 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white px-4 py-2 rounded-lg transition-colors';

export default function ReportsPage() {
  const { profile } = useAuth();
  const { stores, loading, listingLoading, reportData, filters, setFilters, fetchReport, fetchTransactions, listOptions, csvUrl } = useReport(profile?.business_id);
  const [activeTab, setActiveTab] = useState<'overview' | 'transactions' | 'charts'>('overview');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-3">
            <FileText className="text-blue-600" size={32} />
            Reportes Financieros
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2">
            Analiza el rendimiento de tu negocio con reportes detallados.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={fetchReport}
            disabled={loading}
            className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg transition-colors"
          >
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Actualizando…' : 'Actualizar'}</span>
          </button>
          {csvUrl && !loading ? (
            <a href={csvUrl} download className={`${exportClass} hover:bg-gray-50 dark:hover:bg-gray-600`}>
              <Download size={18} aria-hidden="true" />
              <span>Exportar CSV</span>
            </a>
          ) : (
            <button type="button" disabled className={`${exportClass} opacity-50`}>
              <Download size={18} aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
          )}
        </div>
      </div>

      <ReportFiltersPanel {...{ filters, setFilters, stores, loading, fetchReport }} />

      {/* Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700">
        <nav className="flex space-x-8">
          {[
            { id: 'overview', label: 'Resumen', icon: FileText },
            { id: 'charts', label: 'Gráficos', icon: BarChart3 },
            { id: 'transactions', label: 'Transacciones', icon: FileSpreadsheet },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`flex items-center space-x-2 py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
              }`}
            >
              <tab.icon size={18} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* Contenido según tab */}
      {loading ? (
        <div className="flex justify-center items-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
        </div>
      ) : !reportData ? (
        <div className="text-center py-12">
          <p className="text-gray-500">No hay datos disponibles</p>
        </div>
      ) : (
        <>
          {activeTab === 'overview' && (
            <OverviewTab data={reportData} />
          )}

          {activeTab === 'charts' && (
            <ChartsTab data={reportData} />
          )}

          {activeTab === 'transactions' && (
            <TransactionsTab key={listOptions.search} data={reportData} options={listOptions} loading={listingLoading} onChange={fetchTransactions} />
          )}
        </>
      )}
    </div>
  );
}
