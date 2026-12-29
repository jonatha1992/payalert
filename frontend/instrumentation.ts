import type { Instrumentation } from 'next';
import { installFailureReporting, reportRequestError } from '@/lib/failure-reporting';

export const onRequestError: Instrumentation.onRequestError = (error, request, context) =>
  reportRequestError(error, request.method, context.routePath);

export function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') installFailureReporting();
}
