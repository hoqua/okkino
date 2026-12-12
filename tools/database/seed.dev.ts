/**
 * Dev seed: base reference data (same as production) plus a few sample products with
 * images so every page of apps/web renders locally. Idempotent (upserts by urlName / image key).
 *
 * Run: pnpm db:seed:dev   (reads .local.env)
 *
 * Image URLs are the app's own static files (apps/web/public/static-images) so next/image
 * works offline without adding hosts to next.config.js remotePatterns.
 */
import { PrismaClient } from '@prisma/client'
import { seedBaseData } from './seed.prod'
import { DEV_PRODUCTS } from './seed-data.dev'

const prisma = new PrismaClient()

async function main() {
  await seedBaseData(prisma)

  for (const product of DEV_PRODUCTS) {
    const { images, categories, colors, sizes, lengths, ...data } = product

    const relations = {
      productCategories: { set: [], connect: categories.map((name) => ({ name })) },
      availableColors: { set: [], connect: colors.map((name) => ({ name })) },
      productSizes: { set: [], connect: sizes.map((name) => ({ name })) },
      productLengths: { set: [], connect: lengths.map((name) => ({ name })) }
    }

    const saved = await prisma.product.upsert({
      where: { urlName: data.urlName },
      update: { ...data, ...relations },
      create: {
        ...data,
        productCategories: { connect: categories.map((name) => ({ name })) },
        availableColors: { connect: colors.map((name) => ({ name })) },
        productSizes: { connect: sizes.map((name) => ({ name })) },
        productLengths: { connect: lengths.map((name) => ({ name })) }
      }
    })

    for (const image of images) {
      await prisma.image.upsert({
        where: { key: image.key },
        update: { ...image, productId: saved.id },
        create: { ...image, productId: saved.id }
      })
    }
  }

  const count = await prisma.product.count({ where: { deleted: false } })
  console.log(`[seed.dev] done: ${count} products, ${DEV_PRODUCTS.length} from dev seed`)
}

main()
  .then(async () => {
    await prisma.$disconnect()
  })
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
