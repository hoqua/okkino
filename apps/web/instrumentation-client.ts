import * as Sentry from '@sentry/nextjs'
import { beforeSend, denyUrls, ignoreErrors, sentryDsn } from './sentry.filters'

Sentry.init({
  dsn: sentryDsn,
  // Replay may only be enabled for the client-side
  integrations: [Sentry.replayIntegration()],

  // Environment noise (Instagram in-app browser, Deno scrapers, dropped connections): see
  // sentry.filters.ts for what is dropped and why.
  denyUrls,
  ignoreErrors,
  beforeSend,

  // Set tracesSampleRate to 1.0 to capture 100%
  // of transactions for performance monitoring.
  // We recommend adjusting this value in production
  tracesSampleRate: 1,

  // Capture Replay for 10% of all sessions,
  // plus for 100% of sessions with an error
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1

  // ...

  // Note: if you want to override the automatic release value, do not set a
  // `release` value here - use the environment variable `SENTRY_RELEASE`, so
  // that it will also get attached to your source maps
})

// Lets the SDK measure client-side navigations (App Router)
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
