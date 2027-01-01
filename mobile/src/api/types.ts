interface Movement { id: string; type: 'income' | 'expense'; amount: number; description: string; category: string; store_id: string; created_at: string; status: string; provider: string; currency: string; connection_id: string; stores: { name: string } | null }
// GET /api/reports/movements returns transactions and pagination.
export interface MovementsResponse { transactions: Movement[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }
interface ExpectedPayment { id: string; amount: number; reference: string | null; status: string; createdAt: string; expiresAt: string }
// GET /api/expected-payments returns { expectedPayments }.
export interface ExpectedPaymentsResponse { expectedPayments: ExpectedPayment[] }
// GET /api/integrations returns { connections }.
export interface IntegrationsResponse { connections: Array<{ id: string; provider: string; status: string; label: string | null }> }
