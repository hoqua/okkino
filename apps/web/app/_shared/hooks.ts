import { useCallback } from 'react'
import { useLocalStorageSafe } from 'use-local-storage-safe'
import { OrderProduct, OrderProductSchema } from '@okkino/shared/schema'

export const storageOptions = {
  validateInit: (value: unknown) => OrderProductSchema.array().safeParse(value).success
}
export const storageDefaultValue: OrderProduct[] = []

type CartUpdate = OrderProduct[] | ((cart: OrderProduct[]) => OrderProduct[])

export const useCart = () => {
  const [storedCart, setStoredCart] = useLocalStorageSafe<OrderProduct[]>(
    'okkino-cart',
    storageDefaultValue,
    storageOptions
  )

  // The library hands out `undefined` (not the default) once the key is removed from outside:
  // another tab, "clear site data", a script in the same origin. Every page reads the cart (the
  // icon in the layout), so without this an external removal took the whole site to the error
  // boundary.
  const cart = storedCart ?? storageDefaultValue
  const setCart = useCallback(
    (update: CartUpdate) =>
      setStoredCart(
        typeof update === 'function'
          ? (stored: OrderProduct[] | undefined) => update(stored ?? storageDefaultValue)
          : update
      ),
    [setStoredCart]
  )

  return [cart, setCart] as const
}
