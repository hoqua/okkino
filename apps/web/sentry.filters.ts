import type { Event } from '@sentry/nextjs'

/** Production DSN. Override with NEXT_PUBLIC_SENTRY_DSN (tests point it at a local sink). */
const PRODUCTION_DSN =
  'https://01f8c52ebd9b45fd8f645b61599970fd@o4505696827932672.ingest.sentry.io/4505696829964288'

export const sentryDsn =
  process.env.NEXT_PUBLIC_SENTRY_DSN ||
  (process.env.NODE_ENV === 'production' ? PRODUCTION_DSN : undefined)

/**
 * Errors that are thrown by the visitor's environment, never by this app:
 * - "Java object is gone" (OKKINO-WEB-74, OKKINO-WEB-8J) and `window.webkit.messageHandlers`
 *   (OKKINO-WEB-90): the bridge script Instagram injects into its in-app browser
 *   (Android / iOS) calls into a native object that is already torn down.
 * - "NetworkError: A network error occurred." (OKKINO-WEB-91): the visitor's connection
 *   dropped during a fetch; no stack, nothing to act on.
 */
export const ignoreErrors: (string | RegExp)[] = [
  'Java object is gone',
  /window\.webkit\.messageHandlers/,
  /^(Error: )?NetworkError: A network error occurred\.?$/
]

/** Instagram's injected script (`app://navigation_performance_logger_android`, `..._ios`). */
export const denyUrls: RegExp[] = [/^app:\/\/navigation_performance_logger/]

/**
 * Frames that only exist outside a real browser or inside an injected bridge:
 * - `ext:core/...` is the Deno runtime (OKKINO-WEB-8S: a scraper posing as Chrome that
 *   fails to stream the RSC payload, "reading 'getReader'"),
 * - `sendDataToNative` in an `app://` file is Instagram's bridge (same issues as above).
 */
function isForeignFrame(frame: { filename?: string; function?: string }) {
  const filename = frame.filename ?? ''
  if (filename.startsWith('ext:core/') || filename.startsWith('ext:deno')) return true
  return filename.startsWith('app://') && frame.function === 'sendDataToNative'
}

export function isNoiseEvent(event: Event) {
  const frames = (event.exception?.values ?? []).flatMap((value) => value.stacktrace?.frames ?? [])
  return frames.some((frame) => isForeignFrame(frame))
}

export function beforeSend<T extends Event>(event: T): T | null {
  return isNoiseEvent(event) ? null : event
}
