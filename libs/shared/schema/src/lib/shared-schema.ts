import { z } from 'zod'

/** Upper bound for one cart line; stops absurd quantities reaching Stripe. */
export const MAX_QUANTITY_PER_LINE = 20

export const OrderProductSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  size: z.string(),
  length: z.string(),
  color: z.object({ value: z.string(), name: z.string() }),
  // the product page stores null when there is no discount, so both null and absent are valid
  discountPrice: z.number().nullable().optional(),
  imageUrl: z.string(),
  quantity: z.number().int().positive(),
  urlName: z.string().optional()
})

export type OrderProduct = z.infer<typeof OrderProductSchema>

export const DeliveryOptions = z.enum(['express', 'standard'])
export type DeliveryOptions = z.infer<typeof DeliveryOptions>

export const CheckoutProductSchema = z.object({
  // Kept for backwards compatibility with cached clients; the server ignores it.
  host: z.string().optional(),
  delivery: DeliveryOptions,
  // the cap is checked here (server) and in the add-to-cart button; it is deliberately not part of
  // OrderProductSchema, which also validates the stored cart and historical orders in the admin
  products: OrderProductSchema.extend({
    quantity: z.number().int().positive().max(MAX_QUANTITY_PER_LINE)
  })
    .array()
    .min(1)
})

export type CheckoutProduct = z.infer<typeof CheckoutProductSchema>
