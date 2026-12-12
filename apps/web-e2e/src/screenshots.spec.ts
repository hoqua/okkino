import { test } from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { cartItemFor, SEED, seedCart, stubStripeCheckout } from './helpers'

/**
 * Evidence capture: full-page screenshots of every page at desktop and mobile sizes.
 * Output dir: E2E_SCREENSHOT_DIR or apps/web-e2e/screenshots (gitignored).
 */
const OUT = process.env['E2E_SCREENSHOT_DIR'] ?? path.join(__dirname, '..', 'screenshots')
const VIEWPORTS = [
  { name: 'desktop-1280x800', width: 1280, height: 800 },
  { name: 'mobile-390x844', width: 390, height: 844 }
]
const PAGES: { name: string; url: string; withCart?: boolean }[] = [
  { name: 'home', url: '/' },
  { name: 'shop', url: '/shop' },
  { name: 'shop-category-dresses', url: '/shop/dresses' },
  { name: 'product', url: `/product/${SEED.dress.urlName}` },
  { name: 'product-size-guide', url: `/product/${SEED.dress.urlName}/size-guide` },
  { name: 'product-shipping-guide', url: `/product/${SEED.dress.urlName}/shipping-guide` },
  { name: 'cart-empty', url: '/cart' },
  { name: 'cart-with-items', url: '/cart', withCart: true },
  { name: 'contact', url: '/contact' },
  { name: 'about', url: '/about' },
  { name: 'post-checkout-success', url: '/post-checkout?success=true' },
  { name: 'post-checkout-error', url: '/post-checkout' }
]

test.describe('screenshots (evidence)', () => {
  for (const viewport of VIEWPORTS) {
    test(`capture all pages at ${viewport.name}`, async ({ page }) => {
      fs.mkdirSync(OUT, { recursive: true })
      await stubStripeCheckout(page)
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      for (const entry of PAGES) {
        await (entry.withCart
          ? seedCart(page, [await cartItemFor(SEED.dress, 2), await cartItemFor(SEED.sweater, 1)])
          : page.addInitScript(() => window.localStorage.removeItem('okkino-cart')))
        await page.goto(entry.url)
        await page.waitForLoadState('networkidle')
        await page.screenshot({
          path: path.join(OUT, `${entry.name}--${viewport.name}.png`),
          fullPage: true
        })
      }
    })
  }
})
