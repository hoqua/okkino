import { expect, test } from '@playwright/test'
import { SEED, stubStripeCheckout } from './helpers'

/**
 * Every public page renders with real seed content (tools/database/seed-data.dev.ts).
 */
test.describe('pages', () => {
  test('home shows the two home blocks linking to the shop', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle('OK KINO')
    const blocks = page.locator('a[href="shop/all"]')
    await expect(blocks).toHaveCount(2)
    // smell OKKINO-WEB-08: getHomeImages() has no orderBy, so left/right order is not deterministic
    await expect(blocks.filter({ has: page.locator('img[title="left"]') })).toHaveCount(1)
    await expect(blocks.filter({ has: page.locator('img[title="right"]') })).toHaveCount(1)
    // layout nav is built from ProductCategory rows
    await expect(page.getByRole('link', { name: 'About' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Contacts' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'CART' })).toBeVisible()
  })

  test('/shop lists every seeded product with prices', async ({ page }) => {
    await page.goto('/shop')
    for (const product of Object.values(SEED)) {
      await expect(page.getByRole('heading', { name: product.textName })).toBeVisible()
    }
    await expect(page.locator('a[href="/product/linen-wrap-dress"]')).toBeVisible()
    // discounted product shows both prices
    const dressCard = page.locator('section', {
      has: page.getByRole('heading', { name: SEED.dress.textName })
    })
    await expect(dressCard.getByText('€250')).toHaveClass(/line-through/)
    await expect(dressCard.getByText('€199')).toBeVisible()
    await expect(page.locator('section')).toHaveCount(Object.keys(SEED).length)
  })

  test('/shop/[category] filters by category', async ({ page }) => {
    await page.goto('/shop/dresses')
    await expect(page.getByRole('heading', { name: SEED.dress.textName })).toBeVisible()
    await expect(page.getByRole('heading', { name: SEED.coat.textName })).toHaveCount(0)

    await page.goto('/shop/sale')
    await expect(page.getByRole('heading', { name: SEED.dress.textName })).toBeVisible()
    await expect(page.locator('section')).toHaveCount(1)

    await page.goto('/shop/all')
    await expect(page.locator('section')).toHaveCount(Object.keys(SEED).length)
  })

  test('/shop/[category] for an unknown category is a 404 (dynamicParams=false)', async ({
    page
  }) => {
    const response = await page.goto('/shop/does-not-exist')
    expect(response?.status()).toBe(404)
  })

  test('/product/[urlName] shows selectors, description and guides', async ({ page }) => {
    await page.goto(`/product/${SEED.dress.urlName}`)
    await expect(page).toHaveTitle(SEED.dress.textName)
    await expect(page.getByRole('heading', { level: 1, name: SEED.dress.textName })).toBeVisible()
    await expect(page.getByText('Size', { exact: true })).toBeVisible()
    await expect(page.getByText('Length', { exact: true })).toBeVisible()
    await expect(page.getByText('Color', { exact: true })).toBeVisible()
    for (const size of SEED.dress.sizes) {
      await expect(page.getByText(size, { exact: true })).toBeVisible()
    }
    await expect(page.getByText('regular', { exact: true })).toHaveClass(/uppercase/)
    await expect(page.getByText('Relaxed wrap dress in washed linen.')).toBeVisible()
    await expect(page.getByText('€199')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add to cart' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Size guide' })).toHaveAttribute(
      'href',
      `/product/${SEED.dress.urlName}/size-guide`
    )
    await expect(page.getByRole('link', { name: 'Shipping & Returns' })).toHaveAttribute(
      'href',
      `/product/${SEED.dress.urlName}/shipping-guide`
    )
    // JSON-LD product schema
    const jsonLd = await page.locator('script[type="application/ld+json"]').textContent()
    expect(JSON.parse(jsonLd ?? '{}')).toMatchObject({
      '@type': 'Product',
      name: SEED.dress.textName,
      // the shop charges EUR (OKKINO-WEB-14 fixed)
      offers: { price: SEED.dress.price, priceCurrency: 'EUR' }
    })
    // product images come from the seed
    await expect(page.locator(`img[title="${SEED.dress.images[0].title}"]`).first()).toBeVisible()
  })

  test('/product/[urlName] without length hides the length selector', async ({ page }) => {
    await page.goto(`/product/${SEED.sweater.urlName}`)
    await expect(page.getByRole('heading', { level: 1, name: SEED.sweater.textName })).toBeVisible()
    await expect(page.getByText('Length', { exact: true })).toHaveCount(0)
    await expect(page.getByText('€180')).toBeVisible()
  })

  test('/product/[urlName] unknown product is a 404', async ({ page }) => {
    const response = await page.goto('/product/nope')
    expect(response?.status()).toBe(404)
  })

  test('/product/[urlName]/size-guide', async ({ page }) => {
    await page.goto(`/product/${SEED.dress.urlName}/size-guide`)
    await expect(page.getByRole('heading', { name: 'Size Guide' })).toBeVisible()
    await expect(page.getByRole('cell', { name: 'XS', exact: true })).toBeVisible()
    await expect(page.getByText('31in / 80cm')).toBeVisible()
    await expect(
      page.getByText("If your height is up to 164 cm, then select 'Petite'")
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'close' })).toHaveAttribute(
      'href',
      `/product/${SEED.dress.urlName}`
    )
  })

  test('/product/[urlName]/shipping-guide', async ({ page }) => {
    await page.goto(`/product/${SEED.dress.urlName}/shipping-guide`)
    await expect(page.getByRole('heading', { name: 'Shipping' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Returns' })).toBeVisible()
    await expect(page.getByText('Order amount up to 300 euro — 20 euro')).toBeVisible()
    await expect(page.getByText('Express delivery cost — 85 euro')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'contact@studiookkino.com' }).first()
    ).toHaveAttribute('href', 'mailto:contact@studiookkino.com')
  })

  test('/cart empty state', async ({ page }) => {
    await stubStripeCheckout(page)
    await page.goto('/cart')
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue Shopping' }).click()
    await expect(page).toHaveURL(/\/shop\/all$/)
  })

  test('/contact', async ({ page }) => {
    await page.goto('/contact')
    await expect(
      page.getByRole('heading', { name: 'You are welcome to visit our studio by appointment.' })
    ).toBeVisible()
    await expect(page.getByText('Alexandru cel Bun street 38, chisinau, moldova')).toBeVisible()
    await expect(page.getByRole('link', { name: 'contact@studiookkino.com' })).toHaveAttribute(
      'href',
      'mailto:contact@studiookkino.com'
    )
    await expect(page.getByText('Phone (+373) 60 622 211')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Instagram' })).toBeVisible()
    await expect(page.locator('img[alt="okkino notebook"]')).toBeVisible()
  })

  test('/about', async ({ page }) => {
    await page.goto('/about')
    await expect(
      page.getByRole('heading', {
        name: 'OK KINO IS AN INDEPENDENT BRAND ESTABLISHED IN Chisinau, MOLDOVA'
      })
    ).toBeVisible()
    await expect(page.getByText(/creative directors Darya Golneva and Denis Caunov/)).toBeVisible()
    await expect(page.locator('img[alt="about"]')).toBeVisible()
  })

  test('/post-checkout?success=true clears the cart and shows success', async ({ page }) => {
    await page.addInitScript(() =>
      window.localStorage.setItem(
        'okkino-cart',
        JSON.stringify([
          {
            id: 'x',
            name: 'x',
            price: 1,
            size: 'S',
            length: '',
            color: { name: 'black', value: '#000' },
            imageUrl: '/static-images/l.png',
            quantity: 1
          }
        ])
      )
    )
    await page.goto('/post-checkout?success=true')
    await expect(page.getByText('Payment successful')).toBeVisible()
    await expect(page.getByText('Thank you for your purchase.')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('okkino-cart')))
      .toBe('[]')
    await page.getByRole('button', { name: 'homepage' }).click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('/post-checkout?success=true never serves or flashes the error state', async ({
    page,
    request
  }) => {
    // The page used to be `force-static`: the HTML was prerendered without the query string, so a
    // customer coming back from a successful payment was served "Payment error" until hydration
    // replaced it (React hydration error #418 on every purchase).
    const response = await request.get('/post-checkout?success=true')
    const html = await response.text()
    expect(html).not.toContain('Payment error')

    const hydrationErrors: string[] = []
    const collect = (message: string) => {
      if (/hydrat|minified react error #4(18|23|25)/i.test(message)) hydrationErrors.push(message)
    }
    page.on('pageerror', (error) => collect(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') collect(message.text())
    })
    await page.goto('/post-checkout?success=true')
    await expect(page.getByText('Payment successful')).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(hydrationErrors).toEqual([])
  })

  test('/post-checkout without success shows the error state', async ({ page }) => {
    await page.goto('/post-checkout')
    await expect(page.getByText('Payment error')).toBeVisible()
    await expect(page.getByText(/Please verify your payment details and try again/)).toBeVisible()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page).toHaveURL(/\/cart$/)
  })
})
