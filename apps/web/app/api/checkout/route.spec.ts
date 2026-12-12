/**
 * @jest-environment node
 */
import type Stripe from 'stripe'

/**
 * What POST /api/checkout sends to Stripe. The e2e suite cannot see it (stripe-mock is
 * stateless), and these are the values that decide how much is charged and where the buyer
 * is sent after paying.
 */
const mockSessionsCreate = jest.fn()
const mockCreateInitialOrder = jest.fn()

jest.mock('stripe', () => ({
  __esModule: true,
  default: jest.fn(() => ({ checkout: { sessions: { create: mockSessionsCreate } } }))
}))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@okkino/api/data-access-db', () => ({
  createInitialOrder: (...args: unknown[]) => mockCreateInitialOrder(...args),
  getProductLength: async () => [{ id: 'l1', name: 'regular' }],
  getProductsByIds: async () => [
    {
      id: 'coat',
      textName: 'Wool overcoat',
      price: 450,
      discountPrice: null,
      hasLength: true,
      images: [{ url: 'https://utfs.io/f/coat.jpg' }],
      availableColors: [{ name: 'camel', value: '#c19a6b' }],
      productSizes: [{ name: 'M' }]
    },
    {
      id: 'scarf',
      textName: 'Silk scarf',
      price: 60,
      discountPrice: 0,
      hasLength: false,
      images: [{ url: 'https://utfs.io/f/scarf.jpg' }],
      availableColors: [{ name: 'navy', value: '#000080' }],
      productSizes: [{ name: 'One size' }]
    }
  ]
}))

const line = (id: 'coat' | 'scarf', quantity: number, overrides: object = {}) => ({
  id,
  name: 'whatever the browser says',
  price: 1,
  discountPrice: 1,
  size: id === 'coat' ? 'M' : 'One size',
  length: id === 'coat' ? 'regular' : '',
  color: id === 'coat' ? { name: 'camel', value: '#c19a6b' } : { name: 'navy', value: '#000080' },
  imageUrl: 'https://evil.example/x.png',
  quantity,
  ...overrides
})

const shippingAmount = (params: Stripe.Checkout.SessionCreateParams) =>
  params.shipping_options?.[0].shipping_rate_data?.fixed_amount?.amount

const ENV = { ...process.env }

/** Imports the route with a fresh module registry: webEnv is read once, at import time. */
async function postCheckout(env: Record<string, string | undefined>, body: object) {
  jest.resetModules()
  process.env = {
    ...ENV,
    STRIPE_SECRET_KEY: 'sk_test_unit',
    STRIPE_ENDPOINT_SECRET: 'whsec_unit',
    SENTRY_AUTH_TOKEN: 'unit',
    POSTGRES_PRISMA_URL: 'postgresql://unit',
    POSTGRES_URL_NON_POOLING: 'postgresql://unit',
    EMAIL_PASS: 'unit',
    NEXT_PUBLIC_SITE_URL: undefined,
    ...env
  } as NodeJS.ProcessEnv
  const { POST } = await import('./route')
  const response = await POST(
    new Request('https://attacker.example/api/checkout', {
      method: 'POST',
      headers: { origin: 'https://attacker.example', host: 'attacker.example' },
      body: JSON.stringify(body)
    })
  )
  return {
    response,
    params: mockSessionsCreate.mock.calls[0]?.[0] as Stripe.Checkout.SessionCreateParams
  }
}

describe('POST /api/checkout: what is sent to Stripe', () => {
  beforeEach(() => {
    mockSessionsCreate.mockReset()
    mockSessionsCreate.mockResolvedValue({
      id: 'cs_test_unit',
      url: 'https://checkout.stripe.com/c/x'
    })
    mockCreateInitialOrder.mockReset()
  })
  afterAll(() => {
    process.env = ENV
  })

  it('production without NEXT_PUBLIC_SITE_URL: redirects go to the shop, never to the request origin or the body host', async () => {
    const { response, params } = await postCheckout(
      { NODE_ENV: 'production' },
      { host: 'https://attacker.example', delivery: 'standard', products: [line('coat', 1)] }
    )
    expect(response.status).toBe(200)
    expect(params.success_url).toBe('https://www.studiookkino.com/post-checkout?success=true')
    expect(params.cancel_url).toBe('https://www.studiookkino.com/cart')
  })

  it('NEXT_PUBLIC_SITE_URL wins (preview deployments, local runs)', async () => {
    const { params } = await postCheckout(
      { NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://preview.example' },
      { delivery: 'standard', products: [line('coat', 1)] }
    )
    expect(params.success_url).toBe('https://preview.example/post-checkout?success=true')
    expect(params.cancel_url).toBe('https://preview.example/cart')
  })

  it('development without NEXT_PUBLIC_SITE_URL falls back to the request origin', async () => {
    const { params } = await postCheckout(
      { NODE_ENV: 'development' },
      { delivery: 'standard', products: [line('coat', 1)] }
    )
    expect(params.success_url).toBe('https://attacker.example/post-checkout?success=true')
  })

  it('charges the DB price in cents and stores the same lines in the order', async () => {
    const { response, params } = await postCheckout(
      { NODE_ENV: 'production' },
      { delivery: 'standard', products: [line('coat', 2), line('scarf', 3)] }
    )
    expect(await response.json()).toEqual({
      id: 'cs_test_unit',
      url: 'https://checkout.stripe.com/c/x'
    })
    expect(
      params.line_items?.map((item) => [
        item.price_data?.product_data?.name,
        item.price_data?.currency,
        item.price_data?.unit_amount,
        item.quantity,
        item.price_data?.product_data?.images
      ])
    ).toEqual([
      ['Wool overcoat', 'eur', 45_000, 2, ['https://utfs.io/f/coat.jpg']],
      // discountPrice 0 (what the admin form stores for "no discount") means the full price
      ['Silk scarf', 'eur', 6000, 3, ['https://utfs.io/f/scarf.jpg']]
    ])
    expect(mockCreateInitialOrder).toHaveBeenCalledWith(
      'cs_test_unit',
      expect.objectContaining({
        products: [
          expect.objectContaining({ id: 'coat', name: 'Wool overcoat', price: 450, quantity: 2 }),
          expect.objectContaining({ id: 'scarf', name: 'Silk scarf', price: 60, quantity: 3 })
        ]
      })
    )
  })

  it('shipping is priced from the DB subtotal: a browser price cannot buy free delivery', async () => {
    // 4 x 60 = 240 < 300: standard delivery is 20 EUR even when the browser claims 4 x 1000
    const cheap = await postCheckout(
      { NODE_ENV: 'production' },
      { delivery: 'standard', products: [line('scarf', 4, { price: 1000, discountPrice: 1000 })] }
    )
    expect(shippingAmount(cheap.params)).toBe(2000)

    mockSessionsCreate.mockClear()
    // 5 x 60 = 300: free, even when the browser claims 5 x 1
    const free = await postCheckout(
      { NODE_ENV: 'production' },
      { delivery: 'standard', products: [line('scarf', 5)] }
    )
    expect(shippingAmount(free.params)).toBe(0)

    mockSessionsCreate.mockClear()
    const express = await postCheckout(
      { NODE_ENV: 'production' },
      { delivery: 'express', products: [line('coat', 1)] }
    )
    expect(shippingAmount(express.params)).toBe(8500)
  })

  it('a Stripe failure is a 500 with a JSON body and no order row', async () => {
    mockSessionsCreate.mockRejectedValue(new Error('stripe is down'))
    const error = jest.spyOn(console, 'error').mockImplementation(jest.fn())
    const { response } = await postCheckout(
      { NODE_ENV: 'production' },
      { delivery: 'standard', products: [line('coat', 1)] }
    )
    error.mockRestore()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: 'Error creating checkout session' })
    expect(mockCreateInitialOrder).not.toHaveBeenCalled()
  })
})
