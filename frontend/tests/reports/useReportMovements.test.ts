// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useReportMovements } from '@/hooks/useReportMovements';

it('recarga la página actual y descarta su respuesta si cambiaron los filtros', async () => {
  const requests: { url: string; signal?: AbortSignal | null; resolve: (response: Response) => void }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
    requests.push({ url, signal: init?.signal, resolve });
  }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  let reload: () => Promise<void>;
  let changeSearch: (value: string) => void;
  function Report() {
    const { load, setSearchDraft, loading, data } = useReportMovements('negocio');
    reload = () => load(1);
    changeSearch = setSearchDraft;
    return createElement('output', null, `${loading}/${data?.pagination.total ?? '-'}`);
  }
  const response = (total: number) => Response.json({ transactions: [], pagination: { total } });
  try {
    await act(() => root.render(createElement(Report)));
    expect(container.textContent).toBe('true/-');
    await act(() => requests[0].resolve(response(10)));
    expect(container.textContent).toBe('false/10');

    await act(() => { void reload(); });
    expect(requests[1].url).toBe(requests[0].url);
    expect(container.textContent).toBe('true/10');

    await act(() => changeSearch('venta'));
    expect(requests[1].signal?.aborted).toBe(true);
    const url = new URL(requests[2].url, 'https://example.test');
    expect(url.searchParams.get('search')).toBe('venta');
    expect(url.searchParams.get('page')).toBe('1');
    await act(() => requests[2].resolve(response(5)));
    await act(() => requests[1].resolve(response(99)));
    expect(container.textContent).toBe('false/5');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
