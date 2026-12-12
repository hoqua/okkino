import { expect, test } from '@playwright/test'
import { SEED, trackNextImageRequests } from './helpers'

/**
 * Sentry OKKINO-WEB-8X: N+1 /_next/image requests on /shop. Every card used to render its hover
 * image eagerly (absolute, behind the main image, so `loading="lazy"` still fired) and the first
 * six main images were `priority` preloads.
 * Seed: 4 products, 2 of them with a second (hover) image.
 * Before the fix at 1280x800: 6 image requests (4 main + 2 hover). After: 4 (hover on demand).
 */
test.describe('/shop images', () => {
  const productCount = Object.keys(SEED).length
  const hoverImageCount = Object.values(SEED).filter((p) => p.images.length > 1).length

  test('only the product images are requested, hover images are not', async ({ page }) => {
    const urls = trackNextImageRequests(page)
    await page.goto('/shop')
    for (const product of Object.values(SEED)) {
      await expect(page.locator(`img[title="${product.images[0].title}"]`)).toBeVisible()
    }
    await page.waitForLoadState('networkidle')

    const requested = [...urls].map((url) =>
      decodeURIComponent(new URL(url).searchParams.get('url') ?? '')
    )
    console.log(`/shop /_next/image requests: ${requested.length}`, requested)
    expect(requested).toHaveLength(productCount)
    expect(requested.length).toBeLessThan(productCount + hoverImageCount)
    for (const product of Object.values(SEED)) {
      expect(requested).toContain(product.images[0].url)
      if (product.images[1]) expect(requested).not.toContain(product.images[1].url)
    }

    // only the first row (3 columns on desktop) is preloaded with fetchpriority=high
    // (the other image preload on the page is the Facebook pixel's noscript fallback)
    const preloads = page.locator('link[rel="preload"][as="image"][imagesrcset*="/_next/image"]')
    expect(await preloads.count()).toBe(Math.min(3, productCount))
  })

  test('the hover image loads on hover (desktop)', async ({ page }) => {
    const urls = trackNextImageRequests(page)
    await page.goto('/shop')
    await page.waitForLoadState('networkidle')
    await page.locator(`a[href="/product/${SEED.dress.urlName}"]`).hover()
    await expect
      .poll(() =>
        [...urls].some((url) => decodeURIComponent(url).includes(SEED.dress.images[1].url))
      )
      .toBe(true)
  })
})
