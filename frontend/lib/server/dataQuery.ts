import { and, asc, desc, eq, getTableColumns, gt, gte, ilike, inArray, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn, PgTable, SelectedFields } from 'drizzle-orm/pg-core'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as schema from '@/db/schema'

type TableName = keyof typeof schema
type Row<K extends TableName> = (typeof schema)[K]['$inferSelect']
type Joined = { [K in 'users' | 'stores' | 'businesses' | 'client_apps' | 'payment_connections']: Row<K> } & { store: Row<'stores'> }
type Values = Record<string, unknown>
type DbError = Error & { code: string }
type Result<T> = { data: T; error: null; count: number | null } | { data: null; error: DbError; count: null }

export function databaseError(error: unknown): DbError {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error
  const failure = cause instanceof Error ? cause : new Error('Database operation failed')
  return Object.assign(failure, { code: 'code' in failure ? String(failure.code) : 'DB_ERROR' })
}

function column(table: PgTable, key: string): AnyPgColumn {
  const columns = getTableColumns(table)
  if (!Object.hasOwn(columns, key)) throw new Error('Unknown database column: ' + key)
  return columns[key]
}

function fields(table: PgTable, names: string) {
  if (names === '*') return getTableColumns(table)
  return Object.fromEntries(names.split(',').map(key => [key, column(table, key)]))
}

type Join = { table: PgTable; condition: SQL; inner: boolean }
const links = {
  users: 'user_id', stores: 'store_id', businesses: 'business_id',
  payment_connections: 'connection_id', client_apps: 'client_app_id',
}

// Only fixed projections declared by the server may request a relationship.
function projection(name: TableName, names: string) {
  const table = schema[name]
  const selected: SelectedFields = {}
  const joins: Join[] = []
  for (const item of names.replace(/\s/g, '').split(/,(?![^()]*\))/)) {
    const relation = item.match(/^(?:(\w+):)?(\w+)(!inner)?\((.*)\)$/)
    if (!relation) {
      Object.assign(selected, fields(table, item))
      continue
    }
    const [, alias, target, inner, keys] = relation
    if (!Object.hasOwn(links, target)) throw new Error('Unknown database relationship')
    const key = target as keyof typeof links
    const foreign = schema[key]
    const local = name === 'web_sso_identities' ? 'payalert_user_id'
      : name === 'users' && key === 'stores' ? 'assigned_store_id' : links[key]
    const condition = eq(column(table, local), foreign.id)
    joins.push({ table: foreign, condition, inner: Boolean(inner) })
    selected[alias || key] = fields(foreign, keys)
  }
  return { selected, joins }
}

export class DataQuery<K extends TableName> {
  private readonly table: PgTable
  private readonly predicates: SQL[] = []
  private readonly ordering: SQL[] = []
  private selection?: string
  private exact = false
  private head = false
  private offset = 0
  private size = 1000
  private signal?: AbortSignal
  private operation: 'insert' | 'update' | 'delete' | 'read' = 'read'
  private values: Values = {}
  private conflict?: { onConflict: string; ignoreDuplicates?: boolean }

  constructor(private db: NodePgDatabase, private name: K) { this.table = schema[name] }

  select(names = '*', options?: { count?: 'exact'; head?: boolean }) {
    this.selection = names
    this.exact = options?.count === 'exact'
    this.head = Boolean(options?.head)
    return this
  }
  private col(key: string) {
    if (key === 'client_apps.business_id') return schema.client_apps.business_id
    if (key === 'payment_connections.business_id') return schema.payment_connections.business_id
    return column(this.table, key)
  }
  where(condition: SQL | undefined) {
    if (!condition) throw new Error('Empty database predicate')
    this.predicates.push(condition)
    return this
  }
  eq(key: string, value: unknown) {
    if (key === 'metadata->>source') return this.where(sql`${schema.transactions.metadata}->>'source' = ${value}`)
    return this.where(eq(this.col(key), value))
  }
  neq(key: string, value: unknown) { return this.where(ne(this.col(key), value)) }
  gt(key: string, value: unknown) { return this.where(gt(this.col(key), value)) }
  gte(key: string, value: unknown) { return this.where(gte(this.col(key), value)) }
  lt(key: string, value: unknown) { return this.where(lt(this.col(key), value)) }
  lte(key: string, value: unknown) { return this.where(lte(this.col(key), value)) }
  in(key: string, values: readonly unknown[]) { return this.where(inArray(this.col(key), [...values])) }
  is(key: string, value: null) { return this.where(value === null ? isNull(this.col(key)) : undefined) }
  contains(key: string, value: unknown) { return this.where(sql`${this.col(key)} @> ${JSON.stringify(value)}::jsonb`) }
  searchText(pattern: string) {
    return this.where(or(ilike(schema.transactions.description, pattern), ilike(schema.transactions.category, pattern)))
  }
  order(key: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    const expression = (options?.ascending === false ? desc : asc)(this.col(key))
    this.ordering.push(options?.nullsFirst ? sql`${expression} nulls first` : expression)
    return this
  }
  limit(size: number) { this.size = Math.min(size, 1000); return this }
  range(start: number, end: number) { this.offset = start; return this.limit(end - start + 1) }
  abortSignal(signal: AbortSignal) { this.signal = signal; return this }
  insert(value: object) { this.operation = 'insert'; this.values = { ...value }; return this }
  upsert(value: object, options: { onConflict: string; ignoreDuplicates?: boolean }) {
    this.conflict = options
    return this.insert(value)
  }
  update(value: object) { this.operation = 'update'; this.values = { ...value }; return this }
  delete() { this.operation = 'delete'; return this }

  private async read(db: NodePgDatabase, countOnly: boolean) {
    const { selected, joins } = projection(this.name, this.selection ?? '*')
    const query = db.select(countOnly ? { total: sql<number>`count(*)`.mapWith(Number) } : selected).from(this.table).$dynamic()
    for (const join of joins) {
      if (join.inner) query.innerJoin(join.table, join.condition)
      else query.leftJoin(join.table, join.condition)
    }
    query.where(and(...this.predicates))
    if (!countOnly) query.orderBy(...this.ordering).limit(this.size).offset(this.offset)
    return await query
  }

  private async write() {
    const where = and(...this.predicates)
    const input = Object.fromEntries(Object.entries(this.values).filter(([,value]) => value !== undefined))
    if (!where && this.operation !== 'insert') throw new Error('Refusing to ' + this.operation + ' every row of ' + this.name)
    for (const key of Object.keys(input)) column(this.table, key)
    const selected = this.selection && fields(this.table, this.selection.replace(/\s/g, ''))
    if (this.operation === 'delete') {
      const query = this.db.delete(this.table).where(where)
      if (selected) return query.returning(selected)
      await query
    } else if (this.operation === 'update') {
      const query = this.db.update(this.table).set(input).where(where)
      if (selected) return query.returning(selected)
      await query
    } else {
      const query = this.db.insert(this.table).values(input)
      if (this.conflict) {
        const target = this.conflict.onConflict.split(',').map(key => this.col(key))
        if (this.conflict.ignoreDuplicates) query.onConflictDoNothing({ target })
        else query.onConflictDoUpdate({ target, set: input })
      }
      if (selected) return query.returning(selected)
      await query
    }
    return null
  }

  private async run<T>(mode: 'many' | 'one' | 'optional'): Promise<Result<T>> {
    try {
      this.signal?.throwIfAborted()
      let count: number | null = null
      const fetch = async (db: NodePgDatabase) => {
        if (this.exact) count = Number((await this.read(db, true))[0].total)
        if (this.head) return null
        return this.read(db, false)
      }
      // A page and its exact total must observe the same snapshot, even on an empty page.
      const rows = this.operation !== 'read' ? await this.write()
        : this.exact && !this.head ? await this.db.transaction(fetch, { isolationLevel: 'repeatable read', accessMode: 'read only' })
        : await fetch(this.db)
      if (mode !== 'many' && (rows && rows.length > 1 || mode === 'one' && !rows?.length)) {
        throw Object.assign(new Error('Unexpected row count'), { code: 'PGRST116' })
      }
      return { data: (mode === 'many' ? rows : rows?.[0] ?? null) as T, error: null, count }
    } catch (error) {
      return { data: null, count: null, error: databaseError(error) }
    }
  }
  maybeSingle<T = Row<K> & Joined>() { return this.run<T | null>('optional') }
  single<T = Row<K> & Joined>() { return this.run<T>('one') }
  returns<T>() { return this.run<T>('many') }
  then<A, B>(resolve?: ((value: Result<(Row<K> & Joined)[]>) => A | PromiseLike<A>) | null, reject?: ((error: unknown) => B | PromiseLike<B>) | null) {
    return this.returns<(Row<K> & Joined)[]>().then(resolve, reject)
  }
}
