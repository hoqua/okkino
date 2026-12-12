import { Prisma, PrismaClient } from '@prisma/client'
import { CheckoutProduct } from '@okkino/shared/schema'
// eslint-disable-next-line @typescript-eslint/no-var-requires
const NodeCache = require('node-cache')

// Prisma singleton pattern for serverless environments (Vercel)
// Prevents connection pool exhaustion by reusing the client across invocations
const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: process.env?.['POSTGRES_PRISMA_URL'] || ''
  })

globalForPrisma.prisma = db

const cache = new NodeCache({ stdTTL: 1, checkperiod: 2 })

const include: Prisma.ProductInclude = {
  images: {
    orderBy: {
      order: 'asc'
    }
  },
  productSizes: true,
  availableColors: true,
  productCategories: true
}

export type ProductWithImages = Prisma.ProductGetPayload<{
  include: {
    images: {
      orderBy: {
        order: 'asc'
      }
    }
    productSizes: true
    availableColors: true
    productCategories: true
  }
}>

const includeHomeBlock: Prisma.HomeBlockInclude = {
  image: true
}

type HomeBlockWithImage = Prisma.HomeBlockGetPayload<{
  include: {
    image: true
  }
}>

export async function getProducts(productCategory?: string) {
  const key = 'products_' + (productCategory ?? '')
  const fromCache = cache.get(key)

  if (fromCache) {
    return fromCache as ProductWithImages[]
  }

  const products = await db.product.findMany({
    orderBy: {
      order: 'asc'
    },
    where: {
      deleted: false,
      productCategories: {
        some: {
          name: productCategory
        }
      }
    },
    include
  })

  cache.set(key, products)

  return products as ProductWithImages[]
}

export async function getProduct(urlName: string): Promise<ProductWithImages | null> {
  const key = 'product_' + urlName
  const fromCache = cache.get(key)

  if (fromCache) {
    return fromCache as ProductWithImages
  }

  const product = await db.product.findUnique({
    where: {
      deleted: false,
      urlName: urlName
    },
    include
  })

  cache.set(key, product)

  return product
}

export async function getProductCategories() {
  const key = 'productCategories'
  const fromCache = cache.get(key)

  if (fromCache) {
    return fromCache as { id: string; name: string }[]
  }

  const productCategories = await db.productCategory.findMany()

  cache.set(key, productCategories)
  return productCategories as { id: string; name: string }[]
}

export async function getHomeImages() {
  const key = 'homeImages'

  const fromCache = cache.get(key)
  if (fromCache) {
    return fromCache as HomeBlockWithImage[]
  }

  const homeImages = await db.homeBlock.findMany({
    include: includeHomeBlock
  })

  cache.set(key, homeImages)

  return homeImages as HomeBlockWithImage[]
}

export async function getProductLength() {
  const key = 'productLength'

  const fromCache = cache.get(key)
  if (fromCache) {
    return fromCache as { id: string; name: string }[]
  }

  const productLength = await db.productLength.findMany()

  cache.set(key, productLength)

  return productLength as { id: string; name: string }[]
}

/** Products the checkout route re-prices server-side; deleted products are not sold. */
export async function getProductsByIds(ids: string[]) {
  return db.product.findMany({
    where: { id: { in: ids }, deleted: false },
    select: {
      id: true,
      textName: true,
      price: true,
      discountPrice: true,
      hasLength: true,
      images: { select: { url: true }, orderBy: { order: 'asc' } },
      availableColors: { select: { name: true, value: true } },
      productSizes: { select: { name: true } }
    }
  })
}

/**
 * The Order id is the Stripe Checkout Session id. A retried or double-submitted checkout
 * must not fail on the unique key (Prisma P2002); the existing row is kept as is (never
 * overwritten, it may already be paid).
 */
export async function createInitialOrder(id: string, checkout: CheckoutProduct) {
  try {
    await db.order.create({
      data: { id, language: 'en', products: checkout.products, address: {} }
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return
    throw error
  }
}

export async function fulfillOrder({
  id,
  address,
  customerName,
  total,
  customerEmail,
  paymentIntent,
  deliveryPrice,
  orderSubtotal,
  customerPhone
}: {
  id: string
  address: Prisma.InputJsonValue
  customerName: string | null
  total: number
  customerEmail: string | null
  deliveryPrice: number
  paymentIntent: string
  orderSubtotal: number
  customerPhone: string | null
}) {
  // an undefined id would make the `where` below match EVERY unfulfilled order
  if (!id) return null

  // Atomic claim: only the first of several concurrent webhook deliveries flips
  // fulfilled=false -> true. The others get null and must not send emails again
  // (a plain read-then-update let 5 parallel deliveries send 10 emails).
  const claimed = await db.order.updateMany({
    where: { id, fulfilled: false },
    data: {
      fulfilled: true,
      address,
      customerName,
      total,
      customerEmail,
      paymentIntent,
      deliveryPrice,
      orderSubtotal,
      customerPhone
    }
  })
  if (claimed.count === 0) return null

  return db.order.findUniqueOrThrow({ where: { id } })
}

/**
 * Undo the fulfillOrder claim when a later step (sending the emails) failed, so that the
 * Stripe retry of the same event fulfils and emails again instead of being skipped.
 */
export async function releaseOrderClaim(id: string) {
  await db.order.updateMany({ where: { id, fulfilled: true }, data: { fulfilled: false } })
}

export async function shipOrder(id: string) {
  await db.order.update({
    where: { id },
    data: {
      shipped: true
    }
  })
}

export async function cancelOrder(id: string) {
  await db.order.update({
    where: { id },
    data: {
      canceled: true
    }
  })
}

export async function deleteOrder(id: string) {
  await db.order.delete({ where: { id } })
}

export async function getOrders() {
  return db.order.findMany({
    orderBy: {
      createdAt: 'desc'
    }
  })
}

export async function getOrder(id: string) {
  return db.order.findUnique({
    where: { id }
  })
}

export async function updateRefundStatus(id: string) {
  return db.order.update({
    where: { id },
    data: {
      refunded: true
    }
  })
}
