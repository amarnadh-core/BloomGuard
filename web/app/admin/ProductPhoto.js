'use client';
import { useState, useEffect } from 'react';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

function Preview({ productId, photo }) {
  const { file, id } = photo;
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;
    async function show() {
      let image = file;
      if (!image) {
        const response = await fetch(`${api}/api/v1/admin/products/${productId}/photo/${id}`, {
          headers: { Authorization: 'Bearer ' + localStorage.getItem('nectar-token') },
          signal: controller.signal, redirect: 'error'
        });
        if (!response.ok) throw new Error();
        image = await response.blob();
      }
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(image);
      setUrl(objectUrl);
    }
    show().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [productId, file, id]);
  if (failed) return <small>Preview unavailable</small>;
  return url && <img src={url} alt="Product photo preview" onError={() => setFailed(true)} />;
}

export function gallery(product) {
  return product.photos ?? [product.photo, ...(product.additionalPhotos || [])].filter(Boolean);
}

export default function ProductPhoto({ product, disabled, onChange }) {
  const photos = gallery(product);
  const [error, setError] = useState('');
  function add(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    if (photos.length + files.length > 6) return setError('Choose up to six photos in total.');
    if (files.some(file => !['image/jpeg', 'image/png'].includes(file.type) || !file.size)) {
      return setError('Choose non-empty JPG or PNG files.');
    }
    const bytes = photos.reduce((sum, item) => sum + (item.file?.size || 0), 0);
    if (files.reduce((sum, file) => sum + file.size, bytes) > 2 * 1024 * 1024) {
      return setError('New photos exceed 2 MB. Select fewer photos and save before adding more.');
    }
    setError('');
    onChange([...photos, ...files.map(file => ({ file, key: crypto.randomUUID(), alt: '' }))]);
  }
  function move(index, to) {
    const next = [...photos];
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    onChange(next);
  }
  return <fieldset disabled={disabled} className="photo-editor">
    <legend>Product photos · {photos.length}/6</legend>
    <small>The first image is the catalogue cover. JPG or PNG · 2 MB of new files per save.</small>
    {photos.map((photo, index) => <div className="gallery-row" key={photo.id || photo.key}>
      <Preview productId={product._id} photo={photo} />
      <div>
        <strong>{index ? 'Photo ' + (index + 1) : 'Cover photo'}</strong>
        <label>Photo description {index + 1}
          <input required maxLength={160} value={photo.alt || ''} placeholder="Describe this view for screen readers"
            onChange={event => onChange(photos.map(item => item === photo ? { ...item, alt: event.target.value } : item))} />
        </label>
        <div className="gallery-actions">
          {index > 0 && <button type="button" onClick={() => move(index, 0)}>Make cover</button>}
          {index > 1 && <button type="button" onClick={() => move(index, index - 1)}>Move earlier</button>}
          {index < photos.length - 1 && <button type="button" onClick={() => move(index, index + 1)}>Move later</button>}
          <button type="button" onClick={() => { setError(''); onChange(photos.filter(item => item !== photo)); }}>Remove photo</button>
        </div>
      </div>
    </div>)}
    {photos.length < 6 && <label>Add photos <input type="file" multiple accept="image/jpeg,image/png" onChange={add} /></label>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
