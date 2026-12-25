'use client';
import { useState } from 'react';

const maxBytes = 2 * 1024 * 1024;
const allowed = ['application/pdf', 'image/jpeg', 'image/png'];

export async function encodeFile(file) {
  if (!file?.name) return undefined;
  if (!allowed.includes(file.type) || !file.size || file.size > maxBytes) {
    throw new Error('Select a PDF, JPG or PNG up to 2 MB.');
  }
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the file. Please select it again.'));
    reader.readAsDataURL(file);
  });
  return { name: file.name, type: file.type, base64 };
}

export function FilePicker({ label, onChange, disabled }) {
  return <label className="file-picker">{label}
    <input type="file" name="upload" accept=".pdf,.jpg,.jpeg,.png" disabled={disabled}
      onChange={event => onChange?.(event.target.files[0])} />
    <small>PDF, JPG or PNG · 2 MB total per save. Use a flat, unlocked PDF or a photo.</small>
  </label>;
}

export function DownloadFile({ file }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  if (!file?.id) return null;
  async function download() {
    setLoading(true);
    setError('');
    try {
      const origin = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
      const response = await fetch(`${origin}/api/v1/attachments/${encodeURIComponent(file.id)}`, {
        headers: { Authorization: 'Bearer ' + localStorage.getItem('nectar-token') },
        cache: 'no-store', redirect: 'error'
      });
      if (!response.ok || !allowed.includes(response.headers.get('content-type')?.split(';')[0])) {
        throw new Error('File unavailable. Check your sign-in and refresh the record.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  return <span className="private-file">
    <button type="button" disabled={loading} onClick={download}>
      {loading ? 'Downloading…' : `Download ${file.name} (${Math.ceil(file.size / 1024)} KB)`}
    </button>
    {error && <span role="alert">{error}</span>}
  </span>;
}
