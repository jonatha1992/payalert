const TIMEOUT_MS = 5000;
const REPEAT_AFTER_MS = 300_000;
const MAX_REMEMBERED = 500;

type Env = Record<string, string | undefined>;
type Reporter = (error: Error, place: string) => Promise<void>;

// Los identificadores y tokens largos (con algún número) no hacen falta para entender el fallo.
const redact = (text: string) => text
  .replace(/\S+@\S+/g, '[correo]')
  .replace(/(?=[\w-]*\d)[\w-]{20,}/g, '[id]')
  .replace(/\d{6,}/g, '[número]');

// Los errores de Prisma y de validación incluyen los valores de la consulta, que pueden ser datos personales.
function safeMessage(error: Error): string {
  const code = (error as { code?: unknown }).code;
  if (/^(Prisma|Zod)/.test(error.name)) return [error.name, typeof code === 'string' ? code : ''].join(' ').trim();
  return redact(`${error.name}: ${error.message.split('\n')[0]}`).slice(0, 300);
}

function safeStack(error: Error): string {
  return (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).join('\n').slice(0, 3000);
}

// Las redirecciones y los 404 de Next viajan como errores, pero no son fallos.
const isControlFlow = (error: Error) => /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_)/.test(String((error as { digest?: unknown }).digest ?? ''));

export function createFailureReporter(env: Env, fetchImpl: typeof fetch = fetch): Reporter | null {
  const key = env.CONTROL_APPS_INGEST_KEY;
  if (!key) return null;
  const endpoint = `${(env.CONTROL_APPS_URL || 'https://control.tecnofusion.dev').replace(/\/+$/, '')}/api/ingest/errors`;
  const reported = new WeakSet<Error>();
  const sent = new Map<string, number>();

  return async (error, place) => {
    if (reported.has(error) || isControlFlow(error)) return;
    reported.add(error);
    const message = safeMessage(error);
    const url = redact(place).slice(0, 200);
    const fingerprint = `${url} ${message}`;
    const now = Date.now();
    if (now - (sent.get(fingerprint) ?? -Infinity) < REPEAT_AFTER_MS) return;
    if (sent.size >= MAX_REMEMBERED) sent.clear();
    sent.set(fingerprint, now);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message, stack: safeStack(error), url, level: 'error' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) console.warn(`Control Apps no registró el fallo (status ${response.status})`);
    } catch (failure) {
      console.warn(`Control Apps no registró el fallo (${failure instanceof Error ? failure.name : 'error'})`);
    }
  };
}

let reporter: Reporter | null = null;

// La app atrapa casi todos sus errores y escribe solo su texto con console.error: engancharse ahí los cubre a todos.
export function installFailureReporting(env: Env = process.env, fetchImpl: typeof fetch = fetch): void {
  if (reporter) return;
  reporter = createFailureReporter(env, fetchImpl);
  if (!reporter) return;
  const report = reporter;
  const original = console.error;
  console.error = (...args: unknown[]) => {
    original(...args);
    const error = args.find((arg) => arg instanceof Error);
    const label = typeof args[0] === 'string' && /[a-z]{3}/i.test(args[0]) ? args[0] : 'servidor';
    if (error) return void report(error, label);
    const text = args.filter((arg) => typeof arg === 'string').join(' ').trim();
    if (text) void report(Object.assign(new Error(text), { name: 'Registro' }), label);
  };
}

export async function reportRequestError(error: unknown, method: string, routePath: string): Promise<void> {
  if (reporter && error instanceof Error) await reporter(error, `${method} ${routePath}`);
}
