/**
 * @jest-environment node
 */
import { Writable } from 'node:stream'
import { renderToPipeableStream } from 'react-dom/server'
import { type ReactElement, Suspense } from 'react'
import { OrderNotificationEmail, OrderPlacedEmail } from '@okkino/shared/mailer'

/**
 * The emails sent by this route (sendOrderPlacedEmail / sendEmailOrderNotification) must show
 * the currency Stripe charges (EUR) and a per-product total that accounts for the quantity.
 *
 * Rendered the way @react-email/render does it (stream, wait for everything: the Tailwind
 * component suspends). The package itself cannot be called here: it loads react-dom/server
 * with a dynamic import(), which Jest's CommonJS runtime does not execute.
 */
const render = (email: ReactElement) =>
  new Promise<string>((resolve, reject) => {
    let html = ''
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk
        callback()
      },
      final(callback) {
        // React leaves comment markers in the markup ("€<!-- -->398", "<!--$-->"); a mail
        // client shows "€398", which is what the assertions are about
        resolve(html.replaceAll(/<!--.*?-->/g, ''))
        callback()
      }
    })
    const stream = renderToPipeableStream(<Suspense>{email}</Suspense>, {
      onAllReady: () => stream.pipe(sink),
      onError: reject
    })
  })

describe('order emails', () => {
  const args = {
    name: 'E2E Buyer',
    email: 'e2e-buyer@example.com',
    pass: '',
    items: 3,
    subTotal: 458,
    shipping: 20,
    total: 478,
    products: [
      {
        id: 'p1',
        name: 'Linen wrap dress',
        price: 250,
        discountPrice: 199,
        size: 'M',
        length: 'regular',
        color: { value: '#fff', name: 'white' },
        imageUrl: 'http://localhost:4200/static-images/l.png',
        quantity: 2
      },
      {
        id: 'p2',
        name: 'Silk scarf',
        price: 60,
        discountPrice: null,
        size: 'One size',
        length: '',
        color: { value: '#000', name: 'navy' },
        imageUrl: 'http://localhost:4200/static-images/contact.jpg',
        quantity: 1
      }
    ]
  }

  it('customer email prints EUR amounts and quantity-correct product totals', async () => {
    const html = await render(<OrderPlacedEmail {...args} />)
    expect(html).not.toContain('$')
    // 2 x 199 and 1 x 60
    expect(html).toContain('€398')
    expect(html).toContain('€60')
    expect(html).toContain('€458')
    expect(html).toContain('€20')
    expect(html).toContain('€478')
  })

  it('studio notification prints EUR amounts', async () => {
    const html = await render(
      <OrderNotificationEmail
        orderId="cs_test_1"
        customerName="E2E Buyer"
        items={3}
        subTotal={458}
        shipping={20}
        total={478}
        pass=""
      />
    )
    expect(html).not.toContain('$')
    expect(html).toContain('€458')
    expect(html).toContain('€478')
  })
})
