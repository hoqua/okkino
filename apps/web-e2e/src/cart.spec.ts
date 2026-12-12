import { expect, test } from '@playwright/test'
import {
  addToCartViaUi,
  CART_STORAGE_KEY,
  cartItemFor,
  db,
  failOnSentryRequests,
  SEED,
  seedCart,
  stubStripeCheckout
} from './helpers'

test.describe('cart', () => {
  test.beforeEach(async ({ page }) => {
    await stubStripeCheckout(page)
    await failOnSentryRequests(page)
  })

  test('add a product from the product page, see it in the cart, remove it', async ({ page }) => {
    await page.goto(`/product/${SEED.coat.urlName}`)

    // validation: size + color required
    await page.getByRole('button', { name: 'Add to cart' }).click()
    await expect(page.getByText('Size', { exact: true })).toHaveClass(/text-red-400/)
    await expect(page.getByText('Color', { exact: true })).toHaveClass(/text-red-400/)

    await page.getByText('M', { exact: true }).click()
    await page.locator('div.cursor-pointer:has(div[style*="background-color"])').first().click()
    await page.getByRole('button', { name: 'Add to cart' }).click()

    // popup with the added product
    await expect(page.getByRole('heading', { name: SEED.coat.textName }).nth(1)).toBeVisible()
    await expect(page.getByText('camel', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Go to cart' }).click()
    await expect(page).toHaveURL(/\/cart$/)

    const stored = await page.evaluate(
      (key) => JSON.parse(window.localStorage.getItem(key) ?? '[]'),
      CART_STORAGE_KEY
    )
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({
      name: SEED.coat.textName,
      price: 450,
      size: 'M',
      length: 'regular',
      color: { name: 'camel' },
      quantity: 1,
      urlName: SEED.coat.urlName
    })

    await expect(page.getByRole('heading', { name: 'Order overview' })).toBeVisible()
    await expect(page.getByText('1 item')).toBeVisible()
    await expect(page.getByText('€450').first()).toBeVisible()
    // 450 >= 300 so standard delivery is free
    await expect(page.getByText('free')).toBeVisible()
    // product card total + overview subtotal + overview total
    await expect(page.getByText('€450')).toHaveCount(3)

    await page.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible()
    await expect
      .poll(() => page.evaluate((key) => window.localStorage.getItem(key), CART_STORAGE_KEY))
      .toBe('[]')
  })

  test('adding the same variant twice increments quantity (no quantity control in the cart UI)', async ({
    page
  }) => {
    await addToCartViaUi(page, SEED.scarf)
    await page.getByRole('button', { name: 'Add to cart' }).click()
    // client-side navigation keeps the in-memory store; a full reload would hit OKKINO-WEB-07 below
    await page.getByRole('button', { name: 'Go to cart' }).click()
    await expect(page).toHaveURL(/\/cart$/)

    await expect(page.getByText('2 items')).toBeVisible()
    // Q_ty row of the product card
    await expect(page.getByText('Q_ty').locator('..').getByText('2', { exact: true })).toBeVisible()
    // 2 x 60 = 120, under 300 so standard delivery costs 20
    // product card total + overview subtotal
    await expect(page.getByText('€120')).toHaveCount(2)
    await expect(page.getByText('€20', { exact: true })).toBeVisible()
    await expect(page.getByText('€140')).toBeVisible()

    await page.getByText('express', { exact: true }).click()
    await expect(page.getByText('€85', { exact: true })).toBeVisible()
    await expect(page.getByText('€205')).toBeVisible()
  })

  test('cart with a non-discounted product survives a full page load', async ({ page }) => {
    await addToCartViaUi(page, SEED.scarf)
    const stored = await page.evaluate(
      (key) => JSON.parse(window.localStorage.getItem(key) ?? '[]'),
      CART_STORAGE_KEY
    )
    expect(stored[0]).toMatchObject({ name: SEED.scarf.textName, discountPrice: null, quantity: 1 })

    // full navigation (this is also what Stripe's cancel_url does: `${host}/cart`)
    await page.goto('/cart')
    // OKKINO-WEB-07 (fixed): `discountPrice: null` is a valid OrderProduct, so validateInit keeps
    // the stored cart instead of resetting it to [].
    await expect(page.getByRole('heading', { name: 'Order overview' })).toBeVisible()
    await expect(page.getByText('1 item')).toBeVisible()
    await expect(page.getByRole('heading', { name: SEED.scarf.textName })).toBeVisible()
    const after = await page.evaluate(
      (key) => JSON.parse(window.localStorage.getItem(key) ?? '[]'),
      CART_STORAGE_KEY
    )
    expect(after).toHaveLength(1)
  })

  test('a failed /api/checkout shows an error instead of failing silently', async ({ page }) => {
    await seedCart(page, [await cartItemFor(SEED.dress, 1)])
    await page.goto('/cart')
    await page.route('**/api/checkout', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Error creating checkout session' })
      })
    )
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await page.getByRole('button', { name: 'Checkout' }).click()
    // Next's route announcer is also role=alert, so filter by text
    await expect(
      page.getByRole('alert').filter({ hasText: /could not start the checkout/i })
    ).toBeVisible()
    await expect(page).toHaveURL(/\/cart$/)
    // the rejection is handled: no unhandled error reaches the error boundary
    expect(pageErrors).toEqual([])
    await expect(page.getByRole('button', { name: 'Checkout' })).toBeEnabled()
  })

  test('a 400 from /api/checkout shows the reason, not just "try again"', async ({ page }) => {
    await seedCart(page, [await cartItemFor(SEED.dress, 1)])
    await page.goto('/cart')
    await page.route('**/api/checkout', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Unknown product', productIds: ['x'] })
      })
    )
    await page.getByRole('button', { name: 'Checkout' }).click()
    await expect(page.getByRole('alert').filter({ hasText: /Unknown product/ })).toBeVisible()
  })

  test('checkout posts the cart to /api/checkout and redirects to Stripe', async ({ page }) => {
    const items = [await cartItemFor(SEED.dress, 2), await cartItemFor(SEED.sweater, 1)]
    await seedCart(page, items)
    await page.goto('/cart')
    await expect(page.getByText('3 items')).toBeVisible()

    // pass the request through to the real route (stripe-mock behind it) but keep a copy of
    // request + response, since the page navigates away right after and the body is lost
    const seen: { body?: unknown; status?: number; json?: { id: string; url: string } } = {}
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.route('**/api/checkout', async (route) => {
      seen.body = route.request().postDataJSON()
      const response = await route.fetch()
      seen.status = response.status()
      seen.json = await response.json()
      await route.fulfill({ response })
    })
    await page.getByRole('button', { name: 'Checkout' }).click()

    await expect.poll(() => seen.status).toBe(200)
    // no `host`: the server builds the Stripe redirect URLs itself
    expect(seen.body).toEqual({ delivery: 'standard', products: items })
    const id = seen.json!.id
    expect(id).toMatch(/^cs_test_/)

    // the cart went straight to the Stripe-hosted page from the session (no Stripe.js)
    expect(seen.json!.url).toMatch(/^https:\/\/checkout\.stripe\.com\//)
    await expect(page).toHaveURL(seen.json!.url)
    await expect(page.locator('#stripe-checkout-stub')).toBeVisible()
    expect(pageErrors).toEqual([])

    // the route created the initial order row keyed by the session id
    const order = await db().order.findUnique({ where: { id } })
    expect(order).toMatchObject({ id, fulfilled: false, language: 'en', products: items })
    await db().order.delete({ where: { id } })
  })
  test('the cart key removed from outside (another tab) does not crash the open pages', async ({
    page,
    context
  }) => {
    // use-local-storage-safe hands out `undefined` after a storage event for a removed key; the
    // cart icon in the layout read `cart.length` and took every open page to the error boundary
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.goto('/cart')
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible()

    const otherTab = await context.newPage()
    await otherTab.goto('/about')
    await otherTab.evaluate((key) => window.localStorage.removeItem(key), CART_STORAGE_KEY)
    await otherTab.close()

    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'CART' })).toBeVisible()
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
    expect(pageErrors).toEqual([])

    // and the cart still works afterwards (the functional update gets no previous value)
    await addToCartViaUi(page, SEED.scarf)
    await page.goto('/cart')
    await expect(page.getByText('1 item')).toBeVisible()
  })

  test('a cart stored before urlName existed (no urlName, no discountPrice key) still loads', async ({
    page
  }) => {
    const { urlName: _urlName, ...legacy } = await cartItemFor(SEED.coat, 1)
    await seedCart(page, [legacy as typeof legacy & { urlName?: string }])
    await page.goto('/cart')
    await expect(page.getByRole('heading', { name: 'Order overview' })).toBeVisible()
    await expect(page.getByRole('heading', { name: SEED.coat.textName })).toBeVisible()
  })
})
