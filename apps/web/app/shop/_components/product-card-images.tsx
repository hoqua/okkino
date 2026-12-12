'use client'

import Image from 'next/image'
import { useState } from 'react'

const SIZES =
  '(min-width: 1620px) 464px, (min-width: 1040px) 29.46vw, (min-width: 780px) calc(50vw - 64px), calc(50vw - 28px)'

interface IProps {
  mainImage: { url: string; title: string }
  hoverImage: { url: string; title: string } | null
  blurDataURL: string
  priority: boolean
}

/**
 * Main product image plus the optional hover image. The hover image is not rendered until the
 * card is first hovered (Sentry OKKINO-WEB-8X: every card used to request it on page load), and
 * the main image only fades out once the hover image has loaded, so the card is never blank.
 */
export function ProductCardImages({ mainImage, hoverImage, blurDataURL, priority }: IProps) {
  const [hovered, setHovered] = useState(false)
  const [hoverLoaded, setHoverLoaded] = useState(false)

  return (
    <div className="absolute inset-0" onMouseEnter={() => setHovered(true)}>
      <Image
        src={mainImage.url}
        alt={mainImage.title}
        className={
          'transition-opacity duration-300 ease-in-out' +
          (hoverLoaded ? ' lg:group-hover:opacity-0' : '')
        }
        placeholder="blur"
        sizes={SIZES}
        blurDataURL={blurDataURL}
        title={mainImage.title}
        priority={priority}
        fill
      />

      {hoverImage && hovered && (
        <Image
          src={hoverImage.url}
          alt={hoverImage.title}
          sizes={SIZES}
          className="absolute left-0 top-0 z-[-1] hidden lg:inline"
          title={hoverImage.title}
          onLoad={() => setHoverLoaded(true)}
          fill
        />
      )}
    </div>
  )
}
