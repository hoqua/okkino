/**
 * Sample catalogue for local development and the apps/web-e2e suite.
 * The e2e specs assert on these names, prices and urlNames; change both together.
 */
const img = (key: string, title: string, file: string, order: number, bgColor = '#e2e2e0') => ({
  key: `dev-${key}`,
  title,
  // unique per image (Image.url is @unique); query string is ignored by the static file server
  url: `/static-images/${file}?img=${key}`,
  bgColor,
  order
})

export const DEV_PRODUCTS = [
  {
    urlName: 'linen-wrap-dress',
    textName: 'Linen wrap dress',
    description: '<p>Relaxed wrap dress in washed linen.</p><p>Made to order in Chisinau.</p>',
    price: 250,
    discountPrice: 199,
    order: 0,
    hasLength: true,
    seoKeywords: 'linen, dress',
    seoDescription: 'Linen wrap dress by OK KINO',
    images: [
      img('dress-1', 'Linen wrap dress front', 'l.png', 0),
      img('dress-2', 'Linen wrap dress back', 'r.png', 1)
    ],
    categories: ['dresses', 'sale'],
    colors: ['white', 'black'],
    sizes: ['XS', 'S', 'M', 'L'],
    lengths: ['petite', 'regular', 'tall']
  },
  {
    urlName: 'wool-overcoat',
    textName: 'Wool overcoat',
    description: '<p>Oversized double-breasted overcoat in Italian wool.</p>',
    price: 450,
    discountPrice: null,
    order: 1,
    hasLength: true,
    seoKeywords: 'wool, coat',
    seoDescription: 'Wool overcoat by OK KINO',
    images: [
      img('coat-1', 'Wool overcoat front', 'r.png', 0),
      img('coat-2', 'Wool overcoat detail', 'l.png', 1)
    ],
    categories: ['coats_and_jackets'],
    colors: ['camel', 'charcoal'],
    sizes: ['S', 'M', 'L', 'XL'],
    lengths: ['regular', 'tall']
  },
  {
    urlName: 'merino-sweater',
    textName: 'Merino sweater',
    description: '<p>Crew-neck sweater in extra-fine merino.</p>',
    price: 180,
    discountPrice: null,
    order: 2,
    hasLength: false,
    seoKeywords: 'merino, knitwear',
    seoDescription: 'Merino sweater by OK KINO',
    images: [img('sweater-1', 'Merino sweater', 'about.webp', 0, '#d9d3cc')],
    categories: ['knitwear'],
    colors: ['cream'],
    sizes: ['XS/S', 'M/L'],
    lengths: []
  },
  {
    urlName: 'silk-scarf',
    textName: 'Silk scarf',
    description: '<p>Printed silk twill scarf.</p>',
    price: 60,
    discountPrice: null,
    order: 3,
    hasLength: false,
    seoKeywords: 'silk, scarf, accessory',
    seoDescription: 'Silk scarf by OK KINO',
    images: [img('scarf-1', 'Silk scarf', 'contact.jpg', 0, '#cfcac4')],
    categories: ['accessories'],
    colors: ['red', 'navy', 'gold'],
    sizes: ['One size'],
    lengths: []
  }
]
