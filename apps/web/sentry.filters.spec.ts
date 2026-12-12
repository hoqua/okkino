/**
 * @jest-environment node
 */
import { beforeSend, denyUrls, ignoreErrors, isNoiseEvent } from './sentry.filters'

const eventWithFrames = (frames: { filename?: string; function?: string }[]) => ({
  exception: { values: [{ type: 'TypeError', value: 'x', stacktrace: { frames } }] }
})

const matches = (message: string) =>
  ignoreErrors.some((p) => (typeof p === 'string' ? message.includes(p) : p.test(message)))

describe('sentry noise filters', () => {
  it('drops Deno runtime frames (OKKINO-WEB-8S, scraper posing as Chrome)', () => {
    const event = eventWithFrames([
      { filename: 'ext:core/01_core.js', function: 'eventLoopTick' },
      { filename: 'https://www.studiookkino.com/shop/knitwear', function: 'N' }
    ])
    expect(isNoiseEvent(event)).toBe(true)
    expect(beforeSend(event)).toBeNull()
  })

  it("drops Instagram's injected bridge (OKKINO-WEB-74, 8J, 90)", () => {
    const frames = [
      { filename: 'app://navigation_performance_logger_ios', function: 'sendDataToNative' }
    ]
    expect(isNoiseEvent(eventWithFrames(frames))).toBe(true)
    expect(denyUrls.some((url) => url.test('app://navigation_performance_logger_android'))).toBe(
      true
    )
    expect(matches('Error invoking postMessage: Java object is gone')).toBe(true)
    expect(matches("undefined is not an object (evaluating 'window.webkit.messageHandlers')")).toBe(
      true
    )
  })

  it('drops the stackless client NetworkError (OKKINO-WEB-91)', () => {
    expect(matches('NetworkError: A network error occurred.')).toBe(true)
    expect(matches('Error: NetworkError: A network error occurred.')).toBe(true)
  })

  it('keeps errors from the app itself', () => {
    const event = eventWithFrames([
      { filename: 'https://www.studiookkino.com/_next/static/chunks/app/cart/page.js' },
      { filename: 'app:///_next/static/chunks/172.js', function: 'handleCheckout' }
    ])
    expect(isNoiseEvent(event)).toBe(false)
    expect(beforeSend(event)).toBe(event)
    expect(matches("Cannot read properties of null (reading 'address')")).toBe(false)
    expect(matches('Failed to load Stripe.js')).toBe(false)
    expect(matches('NetworkError when attempting to fetch resource /api/checkout')).toBe(false)
    expect(matches("Cannot read properties of undefined (reading 'getReader')")).toBe(false)
  })
})

/**
 * The same events through the real SDK pipeline (InboundFilters + beforeSend) instead of a
 * re-implementation of its matching: the payloads are the ones Sentry stored for the issues.
 */
describe('sentry noise filters in the SDK pipeline', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Sentry = require('@sentry/nextjs')
  const sent: string[] = []

  beforeAll(() => {
    Sentry.init({
      dsn: 'https://key@o1.ingest.sentry.io/1',
      denyUrls,
      ignoreErrors,
      beforeSend,
      transport: () => ({
        send: async (envelope: [unknown, [{ type: string }, { event_id: string }][]]) => {
          for (const [header, item] of envelope[1]) {
            if (header.type === 'event') sent.push(item.event_id)
          }
          return {}
        },
        flush: async () => true
      })
    })
  })

  const capture = async (
    type: string,
    value: string,
    frames: { filename?: string; function?: string }[]
  ) => {
    const id = Sentry.captureEvent({
      exception: {
        values: [{ type, value, stacktrace: frames.length > 0 ? { frames } : undefined }]
      }
    })
    await Sentry.flush(2000)
    return sent.includes(id)
  }

  it.each([
    [
      'OKKINO-WEB-74 / 8J (Instagram Android)',
      'Error',
      'Error invoking postMessage: Java object is gone',
      [
        {
          filename: 'app://navigation_performance_logger_android',
          function: 'sendJsBlockingTimeMessage'
        },
        { filename: 'app://navigation_performance_logger_android', function: 'sendDataToNative' }
      ]
    ],
    [
      'OKKINO-WEB-90 (Instagram iOS)',
      'TypeError',
      "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
      [{ filename: 'app://navigation_performance_logger_ios', function: 'sendDataToNative' }]
    ],
    [
      'OKKINO-WEB-8S (Deno scraper)',
      'TypeError',
      "Cannot read properties of undefined (reading 'getReader')",
      [
        { filename: 'ext:core/01_core.js', function: 'eventLoopTick' },
        { filename: 'https://www.studiookkino.com/shop/knitwear', function: 'xm' },
        { filename: 'https://www.studiookkino.com/shop/knitwear', function: 'N' }
      ]
    ],
    [
      'OKKINO-WEB-91 (stackless network error)',
      'Error',
      'NetworkError: A network error occurred.',
      []
    ]
  ])('%s is not sent', async (_issue, type, value, frames) => {
    expect(await capture(type, value, frames)).toBe(false)
  })

  it.each([
    [
      'the Stripe.js load failure (OKKINO-WEB-92)',
      'Error',
      'Failed to load Stripe.js',
      [{ filename: 'app:///_next/static/chunks/172.js', function: 'HTMLScriptElement.<anonymous>' }]
    ],
    [
      'a getReader failure inside the app (no Deno frame)',
      'TypeError',
      "Cannot read properties of undefined (reading 'getReader')",
      [{ filename: 'app:///_next/static/chunks/main-app.js', function: 'N' }]
    ],
    [
      'a failed checkout fetch',
      'TypeError',
      'NetworkError when attempting to fetch resource.',
      [{ filename: 'app:///_next/static/chunks/app/cart/page.js', function: 'handleCheckout' }]
    ]
  ])('%s is still sent', async (_issue, type, value, frames) => {
    expect(await capture(type, value, frames)).toBe(true)
  })
})
