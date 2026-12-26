'use client';
import { useState } from 'react';
import Botanical from './Botanical';
import { categoryNames } from '../../../shared/supplier-review.mjs';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export default function ProductImage({ product }) {
  const [failed, setFailed] = useState('');
  const id = product.photo?.id;
  if (id && failed !== id) return <img className="catalogue-photo" alt={product.photo.alt || product.name}
    loading="lazy" src={`${api}/api/v1/products/${product._id}/photos/${id}`} onError={() => setFailed(id)} />;
  return Object.hasOwn(categoryNames, product.category)
    ? <Botanical compact category={product.category} />
    : <span className="product-placeholder" aria-hidden="true">{product.name.slice(0, 1)}</span>;
}
