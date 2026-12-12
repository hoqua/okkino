import Link from 'next/link'
import { RouteName } from '../../components/common/constants'
import { ALL_CATEGORY } from './constants'
import { getProductCategories, getProducts } from '@okkino/api/data-access-db'
import { ProductColors } from './product-colors'
import { hexToDataUrl } from '@okkino/web/utils-shared'
import React from 'react'
import { Price } from '../../_shared/price'
import { ProductCardImages } from './product-card-images'

// the grid is 3 columns on desktop (lg) and 2 on mobile: the first row is always above the fold
const IMAGES_ABOVE_THE_FOLD = 3

interface IProductPageProps {
  params: Promise<{ category?: string }>
}

export default async function ShopPageInner(props: IProductPageProps) {
  const { category } = await props.params

  const products = await getProducts(category === ALL_CATEGORY ? undefined : category)

  return (
    <div className="object grid grid-cols-2 gap-x-2 gap-y-5 md:gap-x-4 md:gap-y-7 lg:grid-cols-3 ">
      {products.map((product, index) => {
        const { availableColors, images, discountPrice, price, urlName, textName } = product
        const [mainImage, hoverImage] = images.sort((a, b) => a.order - b.order)

        return (
          <section key={urlName}>
            <Link
              href={'/' + RouteName.product + '/' + urlName}
              className="group relative block aspect-[120/179]"
            >
              <ProductCardImages
                mainImage={{ url: mainImage.url, title: mainImage.title }}
                hoverImage={hoverImage ? { url: hoverImage.url, title: hoverImage.title } : null}
                blurDataURL={hexToDataUrl(mainImage.bgColor)}
                priority={index < IMAGES_ABOVE_THE_FOLD}
              />

              {availableColors.length > 1 && <ProductColors colors={availableColors} />}
            </Link>

            <div className="h-5 w-full" />

            <div className="flex flex-col items-end gap-1">
              <h1 className="text-xs uppercase text-black">{textName}</h1>

              <Price price={price} discountPrice={discountPrice} />
            </div>
          </section>
        )
      })}

      <footer className="h-20  md:h-28 lg:h-36" />
    </div>
  )
}

export async function generateStaticParams() {
  const productCategories = await getProductCategories()
  const categories = [ALL_CATEGORY, ...productCategories.map((category) => category.name)]

  const params = []
  for (const category of categories) {
    params.push({ category })
  }
  return params
}
