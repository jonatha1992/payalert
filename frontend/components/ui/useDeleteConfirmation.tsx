'use client';

import { useId, useRef, useState } from 'react';

export function useDeleteConfirmation(message: string) {
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useRef<(() => Promise<void>) | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();

  function askToDelete(onConfirm: () => Promise<void>) {
    action.current = onConfirm;
    dialog.current?.showModal();
  }

  async function accept() {
    if (!action.current || busy) return;
    setBusy(true);
    try {
      await action.current();
    } finally {
      setBusy(false);
      dialog.current?.close();
    }
  }

  const deleteDialog = (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { if (busy) event.preventDefault(); }} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-gray-200 bg-white p-6 text-gray-900 backdrop:bg-black/50 dark:border-gray-700 dark:bg-gray-800 dark:text-white">
      <p id={titleId} className="font-medium">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm disabled:opacity-50 dark:border-gray-600">Cancelar</button>
        <button type="button" disabled={busy} onClick={() => void accept()} className="min-h-11 rounded-lg bg-red-700 px-3 text-sm text-white hover:bg-red-800 disabled:opacity-50">{busy ? 'Eliminando…' : 'Eliminar'}</button>
      </div>
    </dialog>
  );

  return { askToDelete, deleteDialog };
}
