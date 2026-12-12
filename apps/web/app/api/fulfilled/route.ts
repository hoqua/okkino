import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
import { buffer } from 'node:stream/consumers'

import Stripe from 'stripe'
import { webEnv, getStripeConnectionOptions } from '@okkino/web/utils-env'
import {
  fulfillOrder,
  getOrder,
  releaseOrderClaim,
  updateRefundStatus
} from '@okkino/api/data-access-db'
import * as Sentry from '@sentry/nextjs'
import { sendOrderPlacedEmail } from '@okkino/shared/mailer'
import { OrderProduct } from '@okkino/shared/schema'
import { sendEmailOrderNotification } from '@okkino/shared/mailer'

// Sentry is initialised once per server instance: apps/web/instrumentation.ts loads
// sentry.server.config.ts (DSN only in production).

const stripe = new Stripe(webEnv.stripe.secretKey as string, {
  apiVersion: '2022-11-15',
  ...getStripeConnectionOptions()
})

/**
 * Stripe retries any non-2xx response for up to 3 days. So:
 * - a bad signature is 400 (not ours to process, no retry needed, but never "success"),
 * - a session with no Order row is acknowledged with 200: a retry cannot create the row, it
 *   would only repeat the same Sentry warning every hour for 3 days,
 * - any real processing error (DB down, mailer down) is 500 so Stripe does retry. The order
 *   claim is released when the emails fail, otherwise the retry would be skipped as
 *   "already fulfilled" and the emails would be lost.
 */
export async function POST(req: NextRequest) {
  let event: Stripe.Event | undefined
  try {
    try {
      const rawBody = await buffer(req.body as any)
      event = stripe.webhooks.constructEvent(
        rawBody,
        req.headers.get('stripe-signature'),
        webEnv.stripe.endpointSecret
      )
    } catch {
      return NextResponse.json(
        { message: 'Webhook signature verification failed', success: false },
        { status: 400 }
      )
    }

    // checkout.session.completed arrives when the customer finishes the checkout page;
    // async_payment_succeeded arrives later for delayed payment methods (bank debits, vouchers)
    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const object = event.data.object as Stripe.Checkout.Session
      // Prisma reads `where: { id: undefined }` as "no filter": never query without the id
      if (!object.id) return orderNotFound(event)
      if (object.payment_status === 'unpaid') {
        // the money has not arrived yet: fulfil on checkout.session.async_payment_succeeded
        console.log('🔔  Checkout completed, payment pending', object.id)
        return NextResponse.json({ success: true, skipped: 'payment_pending' })
      }
      console.log('🔔  Payment was successful!', object)

      const total = (object.amount_total ?? 0) / 100
      const subTotal = (object.amount_subtotal ?? 0) / 100
      const shipping = (object.total_details?.amount_shipping ?? 0) / 100
      const customer = getCustomerDetails(object)

      const order = await fulfillOrder({
        id: object.id,
        address: (customer.address ?? {}) as object,
        customerName: customer.name,
        total,
        customerEmail: customer.email,
        customerPhone: customer.phone,
        paymentIntent: String(object.payment_intent),
        deliveryPrice: shipping,
        orderSubtotal: subTotal
      })
      if (!order) {
        // no row claimed: either a ghost payload or Stripe redelivered an event whose order is
        // done and emailed already (including a concurrent delivery that lost the race)
        if (!(await getOrder(object.id))) return orderNotFound(event)
        console.log('🔔  Order already fulfilled, skipping', object.id)
        return NextResponse.json({ success: true, skipped: 'already_fulfilled' })
      }
      const items = (order.products as OrderProduct[]).reduce((acc, product) => {
        return acc + product.quantity
      }, 0)

      console.log('🔔  Order fulfilled!', order)

      if (!customer.address) {
        // paid order without a shipping address (OKKINO-WEB-5P): it is fulfilled anyway, the
        // studio has to ask the customer where to ship
        // the id is a tag, not part of the message: one Sentry issue, not one per order
        Sentry.captureMessage('Order was paid without a shipping address', {
          level: 'warning',
          tags: { eventType: event.type, objectId: object.id }
        })
      }

      try {
        if (customer.email) {
          await sendOrderPlacedEmail({
            shipping,
            items,
            subTotal,
            products: order.products as OrderProduct[],
            total,
            email: customer.email,
            name: customer.name ?? '',
            pass: webEnv.email.pass
          })
        }
        await sendEmailOrderNotification({
          shipping,
          subTotal,
          total,
          items,
          customerName: customer.name ?? customer.email ?? 'unknown customer',
          pass: webEnv.email.pass,
          orderId: object.id
        })
      } catch (error) {
        // let the Stripe retry redo the fulfilment and the emails (the order data is identical)
        await releaseOrderClaim(object.id)
        throw error
      }
    } else if (event.type === 'charge.refunded') {
      const object = event.data.object as any
      const paymentIntent = object.payment_intent
      // without a payment intent the list below is unfiltered: it must not pick "some" session
      if (!paymentIntent) return orderNotFound(event)
      const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntent })
      const sessionId = sessions.data[0]?.id
      if (!sessionId || !(await getOrder(sessionId))) return orderNotFound(event)
      await updateRefundStatus(sessionId)
    }
  } catch (error) {
    // `event` is undefined when the failure happened before it was built, and a Charge
    // (charge.refunded) has no customer_details: never let the catch itself throw.
    const object = event?.data?.object as { id?: string; customer_details?: { email?: string } }
    Sentry.captureException(error, {
      user: object?.customer_details?.email ? { email: object.customer_details.email } : undefined,
      tags: { eventType: event?.type ?? 'unknown', objectId: object?.id ?? 'unknown' }
    })
    console.error('[api/fulfilled]', event?.type, error)
    return NextResponse.json(
      { success: false, message: 'Webhook processing failed' },
      { status: 500 }
    )
  }

  return NextResponse.json({ success: true })
}

/**
 * Name, address, email and phone of the buyer, wherever Stripe put them (OKKINO-WEB-5P).
 * The payload shape follows the API version of the webhook endpoint, not of this SDK: since
 * 2025-03-31 the shipping details live in `collected_information.shipping_details` and
 * `session.shipping_details` is gone. Sessions that did not collect an address (for example a
 * Payment Link on the same Stripe account) have neither, so every level is optional.
 */
function getCustomerDetails(session: Stripe.Checkout.Session) {
  const collected = (
    session as { collected_information?: { shipping_details?: ShippingDetails | null } | null }
  ).collected_information
  const shippingDetails: ShippingDetails | null | undefined =
    collected?.shipping_details ?? session.shipping_details
  const details = session.customer_details

  return {
    name: shippingDetails?.name ?? details?.name ?? null,
    address: shippingDetails?.address ?? details?.address ?? null,
    email: details?.email ?? null,
    phone: details?.phone ?? null
  }
}

type ShippingDetails = { name?: string | null; address?: Stripe.Address | null }

/** Ghost payload: a signed event for a session this app never stored (Sentry OKKINO-WEB-8Z). */
function orderNotFound(event: Stripe.Event) {
  const objectId = (event.data.object as { id?: string }).id ?? 'unknown'
  console.warn('[api/fulfilled] no order for', event.type, objectId)
  // the id is a tag, not part of the message: one Sentry issue per event type, not one per id
  Sentry.captureMessage(`Webhook ${event.type} for unknown order`, {
    level: 'warning',
    tags: { eventType: event.type, objectId }
  })
  return NextResponse.json({ success: false, reason: 'order_not_found' })
}
