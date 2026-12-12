import { expect, test } from '@playwright/test'
import { createInitialOrder } from '@okkino/api/data-access-db'
import { cartItemFor, db, SEED } from './helpers'

/**
 * libs/api/data-access-db helpers against the real local Postgres (same DB the app uses).
 */
test.describe('data-access-db', () => {
  test('createInitialOrder is idempotent for the same session id (Sentry OKKINO-WEB-8Y)', async () => {
    const id = 'cs_test_e2e_dup_' + Date.now().toString(36)
    const checkout = {
      host: 'http://localhost:4200',
      delivery: 'standard' as const,
      products: [await cartItemFor(SEED.scarf, 1)]
    }
    await createInitialOrder(id, checkout)
    // second insert with the same id used to throw Prisma P2002 (unique constraint on Order.id)
    await expect(
      createInitialOrder(id, { ...checkout, products: [await cartItemFor(SEED.scarf, 2)] })
    ).resolves.toBeUndefined()

    const order = await db().order.findUnique({ where: { id } })
    expect(order).toMatchObject({ id, fulfilled: false })
    // the existing row is kept untouched (it may already be paid), the duplicate is ignored
    expect((order?.products as { quantity: number }[])[0].quantity).toBe(1)
    expect(await db().order.count({ where: { id } })).toBe(1)
    await db().order.delete({ where: { id } })
  })
})
