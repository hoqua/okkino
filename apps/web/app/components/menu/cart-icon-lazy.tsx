'use client'

import nextDynamic from 'next/dynamic'

// The cart lives in localStorage, so the icon is rendered in the browser only. Next 15 allows
// `ssr: false` in client components only, which is why this wrapper exists (it used to be
// declared in the server layout).
export const CartIconLazy = nextDynamic(() => import('./cart-icon').then((mod) => mod.CartIcon), {
  ssr: false,
  loading: () => <span className="text-xs uppercase text-black">CART</span>
})
