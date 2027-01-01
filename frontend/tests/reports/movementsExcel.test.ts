import { inflateRawSync } from 'node:zlib';
import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { businesses, stores, transactions } from '@/db/schema';
import { testDatabase, uuid } from '../database';

const session = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }));
vi.mock('@/lib/server/session', () => ({
  assertStoreInBusiness: async () => undefined,
  getSessionProfile: session.profile,
  getServiceClient: session.client,
  scopeErrorResponse: () => null,
}));

import { GET } from '@/app/api/reports/movements/route';

const movements = [
  { id: uuid(10), business_id: uuid(1), store_id: uuid(3), type: 'income' as const, amount: 1234.56, category: 'Venta', description: '=SUM(1,2) <Ñandú> & "té"', created_at: '2026-12-15T13:00:00.000Z' },
  { id: uuid(11), business_id: uuid(1), store_id: uuid(3), type: 'expense' as const, amount: 0.3, category: 'Insumos', description: 'con\u0001control', created_at: '2026-12-14T13:00:00.000Z' },
  { id: uuid(12), business_id: uuid(2), store_id: uuid(4), type: 'income' as const, amount: 999, category: 'Ajeno', description: 'otro negocio', created_at: '2026-12-15T13:00:00.000Z' },
];

function unzip(file: Buffer): Record<string, string> {
  const entries: Record<string, string> = {};
  let at = file.readUInt32LE(file.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16);
  while (file.readUInt32LE(at) === 0x02014b50) {
    const nameLength = file.readUInt16LE(at + 28);
    const local = file.readUInt32LE(at + 42);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const content = file.subarray(start, start + file.readUInt32LE(at + 20));
    entries[file.toString('utf8', at + 46, at + 46 + nameLength)] =
      (file.readUInt16LE(at + 10) === 8 ? inflateRawSync(content) : content).toString('utf8');
    at += 46 + nameLength + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  return entries;
}

async function exportExcel(params = '') {
  const response = await GET(new NextRequest(`https://payalert.test/api/reports/movements?format=xlsx${params}`));
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  expect(response.headers.get('Content-Disposition')).toBe('attachment; filename=movimientos.xlsx');
  const files = unzip(Buffer.from(await response.arrayBuffer()));
  const sheetName = Object.keys(files).find((name) => /worksheets\/sheet\d*\.xml$/.test(name));
  return { workbook: files['xl/workbook.xml'], sheet: files[sheetName!], all: Object.values(files).join('\n') };
}

describe('Excel de movimientos', () => {
  beforeAll(async () => {
    const { db, store } = await testDatabase();
    await db.insert(businesses).values([uuid(1), uuid(2)].map((id) => ({ id, name: id })));
    await db.insert(stores).values([{ id: uuid(3), name: 'Centro', business_id: uuid(1) }, { id: uuid(4), name: 'Ajena', business_id: uuid(2) }]);
    await db.insert(transactions).values(movements);
    session.client.mockReturnValue(store);
    session.profile.mockResolvedValue({ userId: 'owner', role: 'owner', businessId: uuid(1), assignedStoreId: null });
  }, 60000);

  it('exporta la hoja Movimientos con encabezados, montos numéricos y solo el negocio propio', async () => {
    const { workbook, sheet, all } = await exportExcel();
    expect(workbook).toContain('name="Movimientos"');
    expect(sheet.match(/<row /g)).toHaveLength(3);
    for (const column of ['id', 'created_at', 'connection_id', 'store_id']) expect(all).toContain(`>${column}<`);
    expect(sheet).toContain('<v>1234.56</v>');
    expect(sheet).toContain('<v>0.3</v>');
    expect(all).not.toContain('otro negocio');
  });

  it('trata el texto como texto: sin fórmulas ni caracteres que dañen el archivo', async () => {
    const { sheet, all } = await exportExcel();
    expect(sheet).not.toContain('<f>');
    expect(all).toContain('=SUM(1,2) &lt;Ñandú&gt; &amp; ');
    expect(all).toContain('concontrol');
  });

  it('respeta los filtros y deja solo los encabezados si no hay movimientos', async () => {
    expect((await exportExcel('&direction=outbound')).sheet.match(/<row /g)).toHaveLength(2);
    expect((await exportExcel('&search=inexistente')).sheet.match(/<row /g)).toHaveLength(1);
  });
});
