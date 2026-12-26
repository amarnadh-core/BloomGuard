'use client';
import { useState, useEffect } from 'react';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export default function ProductPhoto({ product, disabled }) {
  const [file, setFile] = useState(null);
  const [remove, setRemove] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let url;
    const controller = new AbortController();
    async function load() {
      setError('');
      setPreview('');
      if (remove || (!file && !product.photo?.id)) return;
      let image = file;
      if (!file) {
        const res = await fetch(`${api}/api/v1/admin/products/${product._id}/photo`, {
          headers: { Authorization: 'Bearer ' + localStorage.getItem('nectar-token') },
          signal: controller.signal, redirect: 'error'
        });
        if (!res.ok) throw new Error();
        image = await res.blob();
      }
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(image);
      setPreview(url);
    }
    load().catch(() => { if (!controller.signal.aborted) setError('Unable to preview this image.'); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file, remove, product]);
  return <fieldset disabled={disabled} className="photo-editor">
    <legend>Product photo</legend>
    {preview && <img src={preview} alt="Product photo preview" />}
    {error && <p role="alert">{error}</p>}
    <label>{product.photo?.id ? 'Replace photo' : 'Choose photo'}
      <input type="file" name="photo" accept="image/jpeg,image/png" disabled={remove}
        onChange={event => setFile(event.target.files[0])} />
    </label>
    <small>JPG or PNG up to 2 MB. Public when the product is listed.</small>
    {!remove && <label>Photo description
      <input name="photoAlt" placeholder="Describe the product for screen readers" maxLength={160}
        defaultValue={product.photo?.alt || ''} required={!!file || !!product.photo?.id} />
    </label>}
    {product.photo?.id && <label><input type="checkbox" name="removePhoto" checked={remove}
      onChange={event => setRemove(event.target.checked)} /> Remove photo on save</label>}
  </fieldset>;
}
