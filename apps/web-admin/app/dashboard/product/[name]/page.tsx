import ProductForm from '../_components/form'
import { getProduct } from '@okkino/api/data-access-db'

export default async function ProductEdit({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  const product = await getProduct(decodeURI(name))

  return <ProductForm product={product ?? undefined} />
}
