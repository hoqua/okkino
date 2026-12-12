import * as Sentry from '@sentry/nextjs'

// Next.js calls register() once per server instance, before any request is handled: this is
// where the server and edge SDKs are initialised (sentry.server.config.ts / sentry.edge.config.ts).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config')
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config')
  }
}

// Errors thrown while rendering server components or in route handlers and middleware
export const onRequestError = Sentry.captureRequestError
