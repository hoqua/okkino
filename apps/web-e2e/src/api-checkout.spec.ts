import { expect, test } from '@playwright/test'
import { cartItemFor, db, SEED } from './helpers'

/**
 * POST /api/checkout (apps/web/app/api/checkout/route.ts): validates the body with
 * CheckoutProductSchema, re-reads every product by id so the Stripe prices come from the
 * DB (not from the browser), creates a Stripe Checkout Session (stripe-mock locally) and
 * inserts the initial Order row keyed by the session id.
 */
test.describe('POST /api/checkout', () => {
  test('valid body returns { id } and creates an Order row', async ({ request }) => {
    const products = [await cartItemFor(SEED.dress, 2), await cartItemFor(SEED.scarf, 1)]
    const body = { host: 'http://localhost:4200', delivery: 'express', products }

    const response = await request.post('/api/checkout', { data: body })
    expect(response.status()).toBe(200)
    const json = await response.json()
    expect(json).toEqual({
      id: expect.stringMatching(/^cs_test_/),
      url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//)
    })

    const order = await db().order.findUnique({ where: { id: json.id } })
    expect(order).toMatchObject({
      id: json.id,
      products,
      address: {},
      language: 'en',
      fulfilled: false,
      shipped: false,
      canceled: false,
      refunded: false,
      total: null,
      customerEmail: null
    })
    await db().order.delete({ where: { id: json.id } })
  })

  test('invalid body (schema) is a 400 with validation details', async ({ request }) => {
    const response = await request.post('/api/checkout', { data: { foo: 'bar' }, timeout: 15_000 })
    // OKKINO-WEB-01 (fixed): ZodError -> 400 with the issues, no 500 / empty body
    expect(response.status()).toBe(400)
    expect(await response.json()).toMatchObject({
      message: 'Invalid checkout request',
      issues: expect.arrayContaining([expect.objectContaining({ path: ['products'] })])
    })
  })

  test('non-JSON body is a 400', async ({ request }) => {
    const response = await request.post('/api/checkout', {
      data: 'not json',
      headers: { 'content-type': 'text/plain' },
      timeout: 15_000
    })
    // OKKINO-WEB-01 (fixed): SyntaxError from request.json() -> 400
    expect(response.status()).toBe(400)
    expect(await response.json()).toMatchObject({ message: 'Invalid JSON' })
  })

  test('empty product list is rejected with 400 and creates no order', async ({ request }) => {
    const before = await db().order.count()
    const response = await request.post('/api/checkout', {
      data: { host: 'http://localhost:4200', delivery: 'standard', products: [] }
    })
    // OKKINO-WEB-02 (fixed): an empty cart never reaches Stripe
    expect(response.status()).toBe(400)
    expect(await response.json()).toMatchObject({ message: 'Invalid checkout request' })
    expect(await db().order.count()).toBe(before)
  })

  test('client prices are ignored: the order is stored with the DB prices', async ({ request }) => {
    // OKKINO-WEB-02 (fixed): the browser used to control unit_amount
    const tampered = { ...(await cartItemFor(SEED.coat, 1)), price: 1, discountPrice: 1 }
    const response = await request.post('/api/checkout', {
      data: { host: 'http://localhost:4200', delivery: 'standard', products: [tampered] }
    })
    expect(response.status()).toBe(200)
    const { id } = await response.json()
    const order = await db().order.findUnique({ where: { id } })
    expect((order?.products as { price: number; discountPrice: number | null }[])[0]).toMatchObject(
      { price: SEED.coat.price, discountPrice: null }
    )
    await db().order.delete({ where: { id } })
  })

  test('unknown product id is a 400', async ({ request }) => {
    const unknown = { ...(await cartItemFor(SEED.coat, 1)), id: 'does-not-exist' }
    const response = await request.post('/api/checkout', {
      data: { host: 'http://localhost:4200', delivery: 'standard', products: [unknown] }
    })
    expect(response.status()).toBe(400)
    expect(await response.json()).toMatchObject({
      message: 'Unknown product',
      productIds: ['does-not-exist']
    })
  })

  test('non-positive or fractional quantity is a 400', async ({ request }) => {
    for (const quantity of [0, -1, 1.5]) {
      const response = await request.post('/api/checkout', {
        data: {
          host: 'http://localhost:4200',
          delivery: 'standard',
          products: [await cartItemFor(SEED.coat, quantity)]
        }
      })
      expect(response.status(), `quantity ${quantity}`).toBe(400)
      expect(await response.json()).toMatchObject({ message: 'Invalid checkout request' })
    }
  })
  test('a product marked deleted after it was added to the cart is a 400', async ({ request }) => {
    const item = await cartItemFor(SEED.scarf, 1)
    await db().product.update({ where: { id: item.id }, data: { deleted: true } })
    try {
      const response = await request.post('/api/checkout', {
        data: { host: 'http://localhost:4200', delivery: 'standard', products: [item] }
      })
      // getProductsByIds filters deleted: false, so a retired product cannot be bought
      expect(response.status()).toBe(400)
      expect(await response.json()).toMatchObject({
        message: 'Unknown product',
        productIds: [item.id]
      })
    } finally {
      await db().product.update({ where: { id: item.id }, data: { deleted: false } })
    }
  })

  test('a product without a length option (length: "") checks out', async ({ request }) => {
    const item = await cartItemFor(SEED.sweater, 1)
    expect(item.length).toBe('')
    const response = await request.post('/api/checkout', {
      data: { host: 'http://localhost:4200', delivery: 'express', products: [item] }
    })
    expect(response.status()).toBe(200)
    const { id } = await response.json()
    expect(await db().order.findUnique({ where: { id } })).toMatchObject({ products: [item] })
    await db().order.delete({ where: { id } })
  })

  test('quantity above the per-line cap is rejected with 400', async ({ request }) => {
    const products = [await cartItemFor(SEED.scarf, 1_000_000)]
    const response = await request.post('/api/checkout', {
      data: { host: 'http://localhost:4200', delivery: 'standard', products }
    })
    expect(response.status()).toBe(400)
    const json = await response.json()
    expect(json.message).toBe('Invalid checkout request')
    expect(JSON.stringify(json.issues)).toContain('quantity')
  })

  test('client-sent host is ignored; checkout still succeeds without it', async ({ request }) => {
    const products = [await cartItemFor(SEED.scarf, 1)]
    for (const data of [
      { host: 'https://evil.example', delivery: 'standard', products },
      { delivery: 'standard', products }
    ]) {
      const response = await request.post('/api/checkout', { data })
      expect(response.status()).toBe(200)
      const { id } = await response.json()
      await db().order.delete({ where: { id } })
    }
  })

  test('name and image come from the DB, not from the payload', async ({ request }) => {
    const tampered = {
      ...(await cartItemFor(SEED.coat, 1)),
      name: 'FREE GIFT - 100% refund at evil.example',
      imageUrl: 'https://evil.example/x.png'
    }
    const response = await request.post('/api/checkout', {
      data: { delivery: 'standard', products: [tampered] }
    })
    expect(response.status()).toBe(200)
    const { id } = await response.json()
    const order = await db().order.findUnique({ where: { id } })
    const [stored] = order?.products as { name: string; imageUrl: string }[]
    expect(stored.name).toBe(SEED.coat.textName)
    expect(stored.imageUrl).toBe(SEED.coat.images[0].url)
    await db().order.delete({ where: { id } })
  })

  test('a size, colour or length the product does not offer is rejected with 400', async ({
    request
  }) => {
    const base = await cartItemFor(SEED.coat, 1)
    for (const line of [
      { ...base, size: 'XXXL' },
      { ...base, color: { name: 'neon', value: '#0f0' } },
      { ...base, length: 'extra-long' }
    ]) {
      const response = await request.post('/api/checkout', {
        data: { delivery: 'standard', products: [line] }
      })
      expect(response.status()).toBe(400)
      expect(await response.json()).toEqual({
        message: 'Invalid product option',
        productIds: [base.id]
      })
    }
  })
})

/**
 * Production data shape: apps/web-admin never writes the Product.productLengths relation (the
 * product form only has the `hasLength` checkbox) and the product page offers every row of the
 * ProductLength table. Only the dev seed connects lengths per product, so the seeded products
 * cannot show what happens to a product saved through the admin.
 */
test.describe('POST /api/checkout for a product saved by the admin (no productLengths rows)', () => {
  const urlName = 'e2e-admin-shaped-' + Date.now().toString(36)
  let productId: string

  test.beforeAll(async () => {
    const product = await db().product.create({
      data: {
        urlName,
        textName: 'Admin shaped product',
        description: '<p>x</p>',
        price: 120,
        hasLength: true,
        order: 99,
        // same relations apps/web-admin/app/action.ts saveProduct() connects: no productLengths
        productSizes: { connect: [{ name: 'M' }] },
        availableColors: { connect: [{ name: 'black' }] },
        images: {
          create: {
            key: 'e2e-' + urlName,
            url: `/static-images/l.png?img=${urlName}`,
            title: 'Admin shaped product',
            bgColor: '#e2e2e0',
            order: 0
          }
        }
      }
    })
    productId = product.id
  })

  test.afterAll(async () => {
    await db().image.deleteMany({ where: { productId } })
    await db().product.delete({ where: { id: productId } })
  })

  const line = async (length: string) => ({
    id: productId,
    name: 'Admin shaped product',
    price: 120,
    size: 'M',
    length,
    color: await db().color.findUniqueOrThrow({
      where: { name: 'black' },
      select: { name: true, value: true }
    }),
    discountPrice: null,
    imageUrl: `/static-images/l.png?img=${urlName}`,
    quantity: 1,
    urlName
  })

  test('the default length the product page stores ("regular") checks out', async ({ request }) => {
    const response = await request.post('/api/checkout', {
      data: { delivery: 'standard', products: [await line('regular')] }
    })
    expect(await response.json()).toMatchObject({ id: expect.stringMatching(/^cs_test_/) })
    expect(response.status()).toBe(200)
    const { id } = await response.json()
    await db().order.delete({ where: { id } })
  })

  test('every length the product page offers checks out; an unknown one is a 400', async ({
    request
  }) => {
    const lengths = await db().productLength.findMany({ select: { name: true } })
    expect(lengths.length).toBeGreaterThan(0)
    for (const { name } of lengths) {
      const response = await request.post('/api/checkout', {
        data: { delivery: 'standard', products: [await line(name)] }
      })
      expect(response.status(), `length ${name}`).toBe(200)
      const { id } = await response.json()
      await db().order.delete({ where: { id } })
    }
    const response = await request.post('/api/checkout', {
      data: { delivery: 'standard', products: [await line('extra-long')] }
    })
    expect(response.status()).toBe(400)
    expect(await response.json()).toEqual({
      message: 'Invalid product option',
      productIds: [productId]
    })
  })
})
