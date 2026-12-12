import { PrismaClient } from '@prisma/client'
import { HOME_BLOCK_DATA, HOME_BLOCK_IMAGES } from './seed-data'
import {
  PRODUCT_CATEGORIES,
  PRODUCT_COLORS,
  PRODUCT_LENGTHS,
  PRODUCT_SIZES
} from '../../libs/web/utils-shared/src'

/** Base reference data (lengths, colors, sizes, categories, home blocks). Shared with seed.dev.ts. */
export async function seedBaseData(prisma: PrismaClient) {
  await Promise.all(
    PRODUCT_LENGTHS.map((length) => {
      return prisma.productLength.upsert({
        where: { name: length.name },
        update: length,
        create: length
      })
    })
  )
  await Promise.all(
    PRODUCT_COLORS.map((color) => {
      return prisma.color.upsert({
        where: { name: color.name },
        update: color,
        create: color
      })
    })
  )

  await Promise.all(
    PRODUCT_SIZES.map((size) => {
      return prisma.productSize.upsert({
        where: { name: size.name },
        update: size,
        create: size
      })
    })
  )

  await Promise.all(
    PRODUCT_CATEGORIES.map((category) => {
      return prisma.productCategory.upsert({
        where: { name: category.name },
        update: category,
        create: category
      })
    })
  )

  await Promise.all(
    HOME_BLOCK_IMAGES.map((image) => {
      return prisma.image.upsert({
        where: { id: image.id },
        update: image,
        create: image
      })
    })
  )

  await Promise.all(
    HOME_BLOCK_DATA.map((homeBlock) => {
      return prisma.homeBlock.upsert({
        where: { id: homeBlock.id },
        update: homeBlock,
        create: homeBlock
      })
    })
  )
}

async function main() {
  const prisma = new PrismaClient()
  await seedBaseData(prisma)
    .then(async () => {
      await prisma.$disconnect()
    })
    .catch(async (e) => {
      console.error(e)
      await prisma.$disconnect()
      process.exit(1)
    })
}

// Only run when executed directly (`pnpm cd:db-seed`), not when imported by seed.dev.ts.
if (require.main === module) {
  main()
}
