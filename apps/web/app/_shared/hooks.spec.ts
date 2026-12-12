import { storageOptions } from './hooks'

/**
 * OKKINO-WEB-07: AddToCartSection stores `discountPrice: null` for products without a discount.
 * `validateInit` is what use-local-storage-safe runs on every full page load; when it returns
 * false the stored cart is replaced by [] (that is how cancelling at Stripe emptied the cart).
 */
describe('cart storage validateInit', () => {
  const item = {
    id: 'p1',
    name: 'Silk scarf',
    price: 60,
    size: 'One size',
    length: '',
    color: { value: '#000', name: 'navy' },
    imageUrl: '/static-images/contact.jpg',
    quantity: 1,
    urlName: 'silk-scarf'
  }

  it('accepts a product without the discountPrice key', () => {
    expect(storageOptions.validateInit([item])).toBe(true)
  })

  it('accepts a product with discountPrice: null (what the UI stores)', () => {
    expect(storageOptions.validateInit([{ ...item, discountPrice: null }])).toBe(true)
  })

  it('accepts a discounted product', () => {
    expect(storageOptions.validateInit([{ ...item, discountPrice: 50 }])).toBe(true)
  })

  it('still rejects garbage', () => {
    expect(storageOptions.validateInit([{ ...item, price: 'free' }])).toBe(false)
    expect(storageOptions.validateInit('nope')).toBe(false)
  })
})
