import { APIRequestContext, expect, test } from '@playwright/test'
import {
  cartItemFor,
  chargeRefundedEvent,
  checkoutSessionCompletedEvent,
  db,
  SEED,
  signWebhook,
  STRIPE_MOCK_LIST_SESSION_ID
} from './helpers'

/**
 * POST /api/fulfilled (apps/web/app/api/fulfilled/route.ts) is the Stripe webhook.
 * Payloads are signed with STRIPE_ENDPOINT_SECRET from .local.env via
 * stripe.webhooks.generateTestHeaderString, so no Stripe account is involved.
 * Emails go to nodemailer's jsonTransport (EMAIL_TRANSPORT=json in .local.env).
 */
const orderId = () => 'cs_test_e2e_' + Date.now().toString(36)

async function createInitialOrder(id: string) {
  return db().order.create({
    data: {
      id,
      language: 'en',
      address: {},
      products: [await cartItemFor(SEED.dress, 2)] as object[]
    }
  })
}

const post = async (request: APIRequestContext, payload: string) =>
  request.post('/api/fulfilled', {
    data: payload,
    headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
  })

test.describe('POST /api/fulfilled (Stripe webhook)', () => {
  test('signed checkout.session.completed for an existing order marks it fulfilled', async ({
    request
  }) => {
    const id = orderId()
    await createInitialOrder(id)
    const payload = JSON.stringify(checkoutSessionCompletedEvent(id))

    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
    })
    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual({ success: true })

    const order = await db().order.findUnique({ where: { id } })
    expect(order).toMatchObject({
      fulfilled: true,
      customerName: 'E2E Buyer',
      customerEmail: 'e2e-buyer@example.com',
      customerPhone: '+37360622211',
      total: 418,
      orderSubtotal: 398,
      deliveryPrice: 20,
      paymentIntent: 'pi_e2e_' + id.slice(-6),
      address: {
        line1: 'Alexandru cel Bun 38',
        city: 'Chisinau',
        country: 'MD',
        postal_code: '2000'
      }
    })
    await db().order.delete({ where: { id } })
  })

  test('bad signature is rejected', async ({ request }) => {
    const id = orderId()
    await createInitialOrder(id)
    const payload = JSON.stringify(checkoutSessionCompletedEvent(id))

    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' }
    })
    // OKKINO-WEB-03 (fixed): 400 so Stripe does not count the delivery as successful
    expect(response.status()).toBe(400)
    expect(await response.json()).toEqual({
      message: 'Webhook signature verification failed',
      success: false
    })

    expect(await db().order.findUnique({ where: { id } })).toMatchObject({ fulfilled: false })
    await db().order.delete({ where: { id } })
  })

  test('missing signature header is rejected the same way', async ({ request }) => {
    const payload = JSON.stringify(checkoutSessionCompletedEvent(orderId()))
    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json' }
    })
    // OKKINO-WEB-03 (fixed)
    expect(response.status()).toBe(400)
    expect(await response.json()).toMatchObject({ success: false })
  })

  test('signed event for an order id that does not exist', async ({ request }) => {
    const id = 'cs_test_does_not_exist_' + Date.now().toString(36)
    const payload = JSON.stringify(checkoutSessionCompletedEvent(id))
    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
    })
    // OKKINO-WEB-04 / Sentry OKKINO-WEB-8Z (fixed): a session with no Order row ("ghost payload")
    // is acknowledged with 200 (a Stripe retry cannot create the missing row) and a clear body;
    // nothing is fulfilled and no email is sent.
    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual({ success: false, reason: 'order_not_found' })
    expect(await db().order.findUnique({ where: { id } })).toBeNull()
  })

  test('replaying checkout.session.completed is idempotent', async ({ request }) => {
    const id = orderId()
    await createInitialOrder(id)
    const first = JSON.stringify(checkoutSessionCompletedEvent(id))
    const firstResponse = await request.post('/api/fulfilled', {
      data: first,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(first) }
    })
    expect(firstResponse.status()).toBe(200)
    expect(await firstResponse.json()).toEqual({ success: true })

    // OKKINO-WEB-05 (fixed): the retry is acknowledged but the handler stops before fulfillOrder
    // and the emails. A different name in the replay proves the order was not re-written.
    const replay = JSON.stringify(
      checkoutSessionCompletedEvent(id, {
        shipping_details: { name: 'Replayed Buyer', address: { line1: 'x', country: 'MD' } }
      })
    )
    const replayResponse = await request.post('/api/fulfilled', {
      data: replay,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(replay) }
    })
    expect(replayResponse.status()).toBe(200)
    expect(await replayResponse.json()).toEqual({ success: true, skipped: 'already_fulfilled' })
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({
      fulfilled: true,
      customerName: 'E2E Buyer'
    })
    await db().order.delete({ where: { id } })
  })

  test('a processing error answers 500 with a body so Stripe retries', async ({ request }) => {
    const id = orderId()
    await createInitialOrder(id)
    // an amount that does not fit the INT4 column makes the DB write throw inside the try
    // (existing order, so the ghost-payload guard does not apply)
    const payload = JSON.stringify(checkoutSessionCompletedEvent(id, { amount_total: 9e15 }))
    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
    })
    // Before the fix this was 200 { success: true } (Stripe never retried real failures).
    expect(response.status()).toBe(500)
    expect(await response.json()).toEqual({ success: false, message: 'Webhook processing failed' })
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({ fulfilled: false })
    await db().order.delete({ where: { id } })
  })

  test.describe('session without session.shipping_details (Sentry OKKINO-WEB-5P)', () => {
    const address = { line1: 'Str. 31 August 1989 78', city: 'Chisinau', country: 'MD' }
    test('API 2025-03-31+: address is read from collected_information', async ({ request }) => {
      const id = orderId()
      await createInitialOrder(id)
      const response = await post(
        request,
        JSON.stringify(
          checkoutSessionCompletedEvent(id, {
            shipping_details: undefined,
            collected_information: { shipping_details: { name: 'Basil Buyer', address } }
          })
        )
      )
      // before the fix: TypeError "Cannot read properties of null (reading 'address')", the
      // paid order stayed unfulfilled and no email went out
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: true })
      expect(await db().order.findUnique({ where: { id } })).toMatchObject({
        fulfilled: true,
        customerName: 'Basil Buyer',
        address,
        customerEmail: 'e2e-buyer@example.com'
      })
      await db().order.delete({ where: { id } })
    })

    test('no shipping details anywhere: falls back to customer_details', async ({ request }) => {
      const id = orderId()
      await createInitialOrder(id)
      const response = await post(
        request,
        JSON.stringify(
          checkoutSessionCompletedEvent(id, {
            shipping_details: null,
            customer_details: { email: 'only@example.com', phone: null, name: 'Only Name', address }
          })
        )
      )
      expect(response.status()).toBe(200)
      expect(await db().order.findUnique({ where: { id } })).toMatchObject({
        fulfilled: true,
        customerName: 'Only Name',
        address,
        customerEmail: 'only@example.com'
      })
      await db().order.delete({ where: { id } })
    })

    test('no address and no customer at all: the paid order is still fulfilled', async ({
      request
    }) => {
      const id = orderId()
      await createInitialOrder(id)
      const response = await post(
        request,
        JSON.stringify(
          checkoutSessionCompletedEvent(id, { shipping_details: null, customer_details: null })
        )
      )
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: true })
      expect(await db().order.findUnique({ where: { id } })).toMatchObject({
        fulfilled: true,
        customerName: null,
        customerEmail: null,
        address: {},
        total: 418
      })
      await db().order.delete({ where: { id } })
    })

    test('a foreign session (no order row, no shipping details) is acknowledged, not a 500', async ({
      request
    }) => {
      const response = await post(
        request,
        JSON.stringify(
          checkoutSessionCompletedEvent('cs_test_payment_link_' + Date.now().toString(36), {
            shipping_details: null,
            customer_details: null,
            total_details: null
          })
        )
      )
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: false, reason: 'order_not_found' })
    })
  })

  test('an event without a session id never touches other open orders', async ({ request }) => {
    const [first, second] = [orderId() + '_a', orderId() + '_b']
    await createInitialOrder(first)
    await createInitialOrder(second)
    // Prisma treats `where: { id: undefined }` as "no filter": without a guard this one event
    // marked EVERY unfulfilled order as paid with this customer's data
    const payload = JSON.stringify(
      checkoutSessionCompletedEvent('cs_test_placeholder', { id: undefined })
    )
    const response = await request.post('/api/fulfilled', {
      data: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
    })
    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual({ success: false, reason: 'order_not_found' })
    for (const id of [first, second]) {
      expect(await db().order.findUnique({ where: { id } })).toMatchObject({
        fulfilled: false,
        customerEmail: null
      })
      await db().order.delete({ where: { id } })
    }
  })

  test('an unpaid session (delayed payment method) is fulfilled only when the payment succeeds', async ({
    request
  }) => {
    const id = orderId()
    await createInitialOrder(id)
    const send = async (event: object) => {
      const payload = JSON.stringify(event)
      return request.post('/api/fulfilled', {
        data: payload,
        headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
      })
    }

    // checkout finished, but the money has not arrived yet (bank debit, voucher, ...)
    const pending = await send(checkoutSessionCompletedEvent(id, { payment_status: 'unpaid' }))
    expect(pending.status()).toBe(200)
    expect(await pending.json()).toEqual({ success: true, skipped: 'payment_pending' })
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({ fulfilled: false })

    // Stripe reports the money later with its own event type
    const paid = await send({
      ...checkoutSessionCompletedEvent(id, { payment_status: 'paid' }),
      type: 'checkout.session.async_payment_succeeded'
    })
    expect(paid.status()).toBe(200)
    expect(await paid.json()).toEqual({ success: true })
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({
      fulfilled: true,
      customerEmail: 'e2e-buyer@example.com'
    })
    await db().order.delete({ where: { id } })
  })

  test('a mailer failure answers 500 and the Stripe retry still fulfils and emails', async ({
    request
  }) => {
    const id = orderId()
    await createInitialOrder(id)
    const failing = JSON.stringify(
      checkoutSessionCompletedEvent(id, {
        customer_details: { email: 'buyer@fail.e2e', phone: '+37360622211' }
      })
    )
    const first = await request.post('/api/fulfilled', {
      data: failing,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(failing) }
    })
    expect(first.status()).toBe(500)
    // the claim is released: a retry must not be skipped as "already fulfilled"
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({ fulfilled: false })

    const retry = JSON.stringify(checkoutSessionCompletedEvent(id))
    const second = await request.post('/api/fulfilled', {
      data: retry,
      headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(retry) }
    })
    expect(second.status()).toBe(200)
    expect(await second.json()).toEqual({ success: true })
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({
      fulfilled: true,
      customerEmail: 'e2e-buyer@example.com'
    })
    await db().order.delete({ where: { id } })
  })

  test('five concurrent deliveries of the same event fulfil the order once', async ({
    request
  }) => {
    const id = orderId()
    await createInitialOrder(id)
    const payload = JSON.stringify(checkoutSessionCompletedEvent(id))
    const headers = { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }

    // Stripe can deliver the same event more than once, close together. The guard is a
    // read-then-write (getOrder -> fulfillOrder), so this is the race it has to survive.
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => request.post('/api/fulfilled', { data: payload, headers }))
    )
    const bodies = await Promise.all(responses.map((response) => response.json()))
    expect(responses.map((response) => response.status())).toEqual([200, 200, 200, 200, 200])
    expect(bodies.filter((body) => body.skipped === 'already_fulfilled')).toHaveLength(4)
    expect(bodies.filter((body) => body.success && !body.skipped)).toHaveLength(1)

    expect(await db().order.findUnique({ where: { id } })).toMatchObject({
      fulfilled: true,
      customerName: 'E2E Buyer'
    })
    await db().order.delete({ where: { id } })
  })

  test.describe('charge.refunded', () => {
    // The route looks the session up with stripe.checkout.sessions.list({ payment_intent }).
    // stripe-mock always returns the same fixture session id for that call.
    test('marks the order whose session stripe returns as refunded', async ({ request }) => {
      await db().order.upsert({
        where: { id: STRIPE_MOCK_LIST_SESSION_ID },
        update: { refunded: false },
        create: { id: STRIPE_MOCK_LIST_SESSION_ID, language: 'en', address: {}, products: [] }
      })
      const payload = JSON.stringify(chargeRefundedEvent('pi_e2e_refund'))
      const response = await request.post('/api/fulfilled', {
        data: payload,
        headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
      })
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: true })
      expect(
        await db().order.findUnique({ where: { id: STRIPE_MOCK_LIST_SESSION_ID } })
      ).toMatchObject({ refunded: true })
      await db().order.delete({ where: { id: STRIPE_MOCK_LIST_SESSION_ID } })
    })

    test('a charge without a payment_intent never marks an order refunded', async ({ request }) => {
      // sessions.list({ payment_intent: null }) is not a filter: Stripe would answer with the
      // newest sessions of the account and the first one would be flagged as refunded
      await db().order.upsert({
        where: { id: STRIPE_MOCK_LIST_SESSION_ID },
        update: { refunded: false },
        create: { id: STRIPE_MOCK_LIST_SESSION_ID, language: 'en', address: {}, products: [] }
      })
      const response = await post(request, JSON.stringify(chargeRefundedEvent(null)))
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: false, reason: 'order_not_found' })
      expect(
        await db().order.findUnique({ where: { id: STRIPE_MOCK_LIST_SESSION_ID } })
      ).toMatchObject({ refunded: false })
      await db().order.delete({ where: { id: STRIPE_MOCK_LIST_SESSION_ID } })
    })

    test('refund for a session with no local order', async ({ request }) => {
      await db().order.deleteMany({ where: { id: STRIPE_MOCK_LIST_SESSION_ID } })
      const payload = JSON.stringify(chargeRefundedEvent('pi_e2e_refund'))
      const response = await request.post('/api/fulfilled', {
        data: payload,
        headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(payload) }
      })
      // OKKINO-WEB-06 (fixed): no local order -> acknowledged like the checkout ghost payload; the
      // catch block no longer dereferences `customer_details` on a Charge object.
      expect(response.status()).toBe(200)
      expect(await response.json()).toEqual({ success: false, reason: 'order_not_found' })
    })
  })
})
