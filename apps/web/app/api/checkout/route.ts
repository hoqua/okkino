import Stripe from 'stripe'
import { webEnv, getStripeConnectionOptions } from '@okkino/web/utils-env'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
import * as Sentry from '@sentry/nextjs'
import { createInitialOrder, getProductLength, getProductsByIds } from '@okkino/api/data-access-db'
import {
  CheckoutProduct,
  CheckoutProductSchema,
  DeliveryOptions,
  OrderProduct
} from '@okkino/shared/schema'
import { getDeliveryPrice } from '../../_shared/utils'
import { allowedCountries } from '@okkino/web/utils-shared'
import { ZodError } from 'zod'

// Sentry is initialised once per server instance: apps/web/instrumentation.ts loads
// sentry.server.config.ts (DSN only in production).

const stripe = new Stripe(webEnv.stripe.secretKey, {
  apiVersion: '2022-11-15',
  ...getStripeConnectionOptions()
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ message: 'Invalid JSON' }, { status: 400 })
  }

  let checkout: CheckoutProduct
  try {
    checkout = CheckoutProductSchema.parse(body)
  } catch (error) {
    if (!(error instanceof ZodError)) throw error
    return NextResponse.json(
      { message: 'Invalid checkout request', issues: error.issues },
      { status: 400 }
    )
  }

  try {
    // Prices, names, images and options come from the DB, never from the browser payload.
    const products = await priceProducts(checkout.products)
    if ('unknown' in products) {
      return NextResponse.json(
        { message: 'Unknown product', productIds: products.unknown },
        { status: 400 }
      )
    }
    if ('invalid' in products) {
      return NextResponse.json(
        { message: 'Invalid product option', productIds: products.invalid },
        { status: 400 }
      )
    }

    // Redirect targets: the configured site URL in production; the request origin is only
    // trusted in development (otherwise anyone could point success_url at a foreign site).
    const origin = webEnv.siteUrl ?? getRequestOrigin(request)

    const price = products.reduce((a, b) => a + b.quantity * (b.discountPrice || b.price), 0)

    const session = await stripe.checkout.sessions.create({
      line_items: products.map((product) => ({
        price_data: {
          product_data: {
            name: product.name,
            images: [product.imageUrl],
            description: `${product.quantity} x ${product.name}; Color: ${product.color.name}, Size: ${product.size}, Length: ${product.length}`
          },
          currency: 'eur',
          unit_amount: (product.discountPrice || product.price) * 100
        },
        quantity: product.quantity
      })),
      invoice_creation: { enabled: true },
      billing_address_collection: 'required',
      phone_number_collection: {
        enabled: true
      },
      shipping_address_collection: {
        allowed_countries: allowedCountries
      },
      shipping_options: [getShippingDetails(checkout.delivery, price)],
      mode: 'payment',
      success_url: `${origin}/post-checkout?success=true`,
      cancel_url: `${origin}/cart`
    })

    await createInitialOrder(session.id, { ...checkout, products })

    // `url` is the Stripe-hosted checkout page: the cart redirects to it directly, so the
    // browser never has to load Stripe.js (OKKINO-WEB-92: ad blockers break that script)
    return NextResponse.json({ id: session.id, url: session.url })
  } catch (error) {
    Sentry.captureException(error)
    console.error('[api/checkout]', error)
    return NextResponse.json({ message: 'Error creating checkout session' }, { status: 500 })
  }
}

/** Development only: origin the checkout was started from (Origin header, else host). */
function getRequestOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (origin && origin !== 'null') return origin
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'http'
  return `${proto}://${host}`
}

/**
 * Rebuilds every cart line from the DB product: price, discountPrice, name and image are
 * taken from the DB; size and colour must be options of that product. The length is checked
 * against the whole ProductLength table: that is what the product page offers for a product
 * with `hasLength` (the admin does not store lengths per product, Product.productLengths is
 * empty for every product it saved).
 */
async function priceProducts(
  products: OrderProduct[]
): Promise<OrderProduct[] | { unknown: string[] } | { invalid: string[] }> {
  const ids = [...new Set(products.map((product) => product.id))]
  const [dbProducts, lengths] = await Promise.all([getProductsByIds(ids), getProductLength()])
  const byId = new Map(dbProducts.map((product) => [product.id, product]))

  const unknown = ids.filter((id) => !byId.has(id))
  if (unknown.length > 0) return { unknown }

  const invalid: string[] = []
  const priced = products.map((product) => {
    const dbProduct = byId.get(product.id)!
    const color = dbProduct.availableColors.find((c) => c.name === product.color.name)
    const sizeOk = dbProduct.productSizes.some((s) => s.name === product.size)
    const lengthOk = !dbProduct.hasLength || lengths.some((l) => l.name === product.length)
    if (!color || !sizeOk || !lengthOk) invalid.push(product.id)

    const imageUrls = dbProduct.images.map((image) => image.url)
    return {
      ...product,
      name: dbProduct.textName,
      price: dbProduct.price,
      discountPrice: dbProduct.discountPrice,
      color: color ?? product.color,
      imageUrl: imageUrls.includes(product.imageUrl) ? product.imageUrl : imageUrls[0] ?? ''
    }
  })
  if (invalid.length > 0) return { invalid: [...new Set(invalid)] }

  return priced
}

function getShippingDetails(
  method: DeliveryOptions,
  price: number
): Stripe.Checkout.SessionCreateParams.ShippingOption {
  return {
    shipping_rate_data: {
      type: 'fixed_amount',
      fixed_amount: {
        amount: getDeliveryPrice(method, price) * 100,
        currency: 'eur'
      },
      display_name: method === DeliveryOptions.enum.standard ? 'Standard' : 'Express',
      delivery_estimate: {
        minimum: {
          unit: 'business_day',
          value: method === DeliveryOptions.enum.express ? 1 : 5
        },
        maximum: {
          unit: 'business_day',
          value: method === DeliveryOptions.enum.express ? 5 : 14
        }
      }
    }
  }
}
