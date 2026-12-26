'use client';
import { useState } from 'react';
import Botanical from './Botanical';
import { categoryNames } from '../../../shared/supplier-review.mjs';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const photoUrl = (product, id) => `${api}/api/v1/products/${product._id}/photos/${id}`;

export function ProductGallery({ product }) {
  const [selected, setSelected] = useState('');
  const photos = [product.photo, ...(product.additionalPhotos || [])].filter(Boolean);
  const current = photos.find(photo => photo.id === selected) || product.photo;
  return <div className="product-gallery">
    <div className="detail-art"><ProductImage product={product} photo={current} /></div>
    {photos.length > 1 && <div className="gallery-thumbs" role="group" aria-label="Product photos">
      {photos.map((photo, index) => <button key={photo.id} type="button" aria-pressed={current.id === photo.id}
        aria-label={`View photo ${index + 1} of ${photos.length}: ${photo.alt}`} onClick={() => setSelected(photo.id)}>
        <img src={photoUrl(product, photo.id)} loading="lazy" alt="" />
      </button>)}
    </div>}
    {photos.length > 1 && <p aria-live="polite">{current.alt}</p>}
  </div>;
}

export default function ProductImage({ product, photo = product.photo }) {
  const [failed, setFailed] = useState('');
  const id = photo?.id;
  if (id && failed !== id) return <img className="catalogue-photo" alt={photo.alt || product.name}
    loading="lazy" src={photoUrl(product, id)} onError={() => setFailed(id)} />;
  return Object.hasOwn(categoryNames, product.category)
    ? <Botanical compact category={product.category} />
    : <span className="product-placeholder" aria-hidden="true">{product.name.slice(0, 1)}</span>;
}
