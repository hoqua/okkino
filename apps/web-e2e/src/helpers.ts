import { Page } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import Stripe from 'stripe'
// tools/ is not an Nx project, so there is no alias for the seed data
// eslint-disable-next-line @nx/enforce-module-boundaries
import { DEV_PRODUCTS } from '../../../tools/database/seed-data.dev'

// ---- seed data the specs assert on (tools/database/seed-data.dev.ts) ----
export const SEED = {
  dress: DEV_PRODUCTS[0], // linen-wrap-dress, 250 -> 199, dresses + sale, has length
  coat: DEV_PRODUCTS[1], // wool-overcoat, 450
  sweater: DEV_PRODUCTS[2], // merino-sweater, 180, no length
  scarf: DEV_PRODUCTS[3] // silk-scarf, 60, one size, 3 colors
}

// ---- Prisma (same DB as the app, via .local.env loaded in playwright.config.ts) ----
let prisma: PrismaClient | undefined
export function db() {
  if (!prisma) {
    prisma = new PrismaClient({ datasourceUrl: process.env['POSTGRES_PRISMA_URL'] })
  }
  return prisma
}

// ---- Stripe webhook signing (no account needed) ----
export const WEBHOOK_SECRET = process.env['STRIPE_ENDPOINT_SECRET'] ?? ''
const stripeForSigning = new Stripe('sk_test_signingonly', { apiVersion: '2022-11-15' })

export function signWebhook(payload: string, secret = WEBHOOK_SECRET) {
  return stripeForSigning.webhooks.generateTestHeaderString({ payload, secret })
}

/** The id stripe-mock returns from `GET /v1/checkout/sessions?payment_intent=...` (fixed fixture). */
export const STRIPE_MOCK_LIST_SESSION_ID =
  'cs_test_a1YS1URlnyQCN5fUUduORoQ7Pw41PJqDWkIVQCpJPqkfIhd6tVY8XB1OLY'

export function checkoutSessionCompletedEvent(
  sessionId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    id: 'evt_e2e_' + Date.now(),
    object: 'event',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: sessionId,
        object: 'checkout.session',
        amount_total: 41_800,
        amount_subtotal: 39_800,
        total_details: { amount_shipping: 2000 },
        shipping_details: {
          name: 'E2E Buyer',
          address: {
            line1: 'Alexandru cel Bun 38',
            city: 'Chisinau',
            country: 'MD',
            postal_code: '2000'
          }
        },
        customer_details: { email: 'e2e-buyer@example.com', phone: '+37360622211' },
        payment_intent: 'pi_e2e_' + sessionId.slice(-6),
        ...overrides
      }
    }
  }
}

export function chargeRefundedEvent(paymentIntent: string | null) {
  return {
    id: 'evt_e2e_refund_' + Date.now(),
    object: 'event',
    type: 'charge.refunded',
    data: {
      object: { id: 'ch_e2e', object: 'charge', payment_intent: paymentIntent, refunded: true }
    }
  }
}

// ---- Cart (localStorage key used by apps/web/app/_shared/hooks.ts) ----
export const CART_STORAGE_KEY = 'okkino-cart'

export type CartProduct = {
  id: string
  name: string
  price: number
  size: string
  length: string
  color: { value: string; name: string }
  discountPrice?: number
  imageUrl: string
  quantity: number
  urlName?: string
}

let productIds: Record<string, string> | undefined
/** urlName -> Product.id of the dev seed (the checkout route re-reads prices by id). */
export async function productIdFor(product: (typeof DEV_PRODUCTS)[number]) {
  if (!productIds) {
    const rows = await db().product.findMany({ select: { id: true, urlName: true } })
    productIds = Object.fromEntries(rows.map((row) => [row.urlName, row.id]))
  }
  const id = productIds[product.urlName]
  if (!id) throw new Error(`product ${product.urlName} not in the DB, run pnpm db:seed:dev`)
  return id
}

/** The colour as stored in the DB: /api/checkout rewrites the cart line's colour from it. */
async function colorFor(name: string) {
  const color = await db().color.findUniqueOrThrow({
    where: { name },
    select: { name: true, value: true }
  })
  return color
}

export async function cartItemFor(
  product: (typeof DEV_PRODUCTS)[number],
  quantity = 1
): Promise<CartProduct> {
  return {
    id: await productIdFor(product),
    name: product.textName,
    price: product.price,
    size: product.sizes[0],
    length: product.lengths[0] ?? '',
    color: await colorFor(product.colors[0]),
    // key omitted when there is no discount (the UI stores null; both are valid, see cart.spec.ts)
    ...(product.discountPrice == null ? {} : { discountPrice: product.discountPrice }),
    imageUrl: product.images[0].url,
    quantity,
    urlName: product.urlName
  }
}

/** Collects the /_next/image requests a page makes (one entry per distinct image URL). */
export function trackNextImageRequests(page: Page) {
  const urls = new Set<string>()
  page.on('request', (request) => {
    if (request.url().includes('/_next/image')) urls.add(request.url())
  })
  return urls
}

/** Fails the test if the browser tries to reach Sentry's ingest endpoint. */
export async function failOnSentryRequests(page: Page) {
  await page.route('**/*.ingest.sentry.io/**', (route) => {
    throw new Error('request to Sentry ingest from a local run: ' + route.request().url())
  })
}

export async function seedCart(page: Page, items: CartProduct[]) {
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value)
    },
    [CART_STORAGE_KEY, JSON.stringify(items)] as const
  )
}

/**
 * The cart redirects to the Stripe-hosted checkout page (`session.url`); that page is stubbed.
 * js.stripe.com is aborted on purpose, the way an ad blocker does it (OKKINO-WEB-92): the app
 * must not need Stripe.js at all. Returns the list of Stripe.js requests the page attempted.
 */
export async function stubStripeCheckout(page: Page) {
  const stripeJsRequests: string[] = []
  await page.route('https://js.stripe.com/**', (route) => {
    stripeJsRequests.push(route.request().url())
    return route.abort('blockedbyclient')
  })
  await page.route('https://checkout.stripe.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><h1 id="stripe-checkout-stub">Stripe Checkout (stubbed)</h1></body></html>'
    })
  )
  return stripeJsRequests
}

/**
 * Clicks the colour option of the product page by colour NAME. ColorCube has no label, and the
 * options come out in DB row order (random uuids: differs between databases, e.g. local vs CI),
 * so "the first cube" is not a stable choice: the cube is found by its background colour.
 */
export async function pickColor(page: Page, name: string) {
  const { value } = await db().color.findUniqueOrThrow({ where: { name } })
  const options = page.locator('div.cursor-pointer:has(div[style*="background-color"])')
  await options.first().waitFor()
  const index = await options.evaluateAll((nodes, cssColor) => {
    // let the browser normalise the DB value (hex) the same way it normalised the cube's style
    const probe = document.createElement('div')
    probe.style.backgroundColor = cssColor
    document.body.append(probe)
    const wanted = getComputedStyle(probe).backgroundColor
    probe.remove()
    return nodes.findIndex((node) => {
      const cube = node.querySelector('div[style*="background-color"]')
      return !!cube && getComputedStyle(cube).backgroundColor === wanted
    })
  }, value)
  if (index < 0) throw new Error(`no colour option "${name}" (${value}) on ${page.url()}`)
  await options.nth(index).click()
}

export async function addToCartViaUi(page: Page, product: (typeof DEV_PRODUCTS)[number]) {
  await page.goto(`/product/${product.urlName}`)
  await page.getByText(product.sizes[0], { exact: true }).first().click()
  if (product.colors.length > 1) {
    await pickColor(page, product.colors[0])
  }
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
}
