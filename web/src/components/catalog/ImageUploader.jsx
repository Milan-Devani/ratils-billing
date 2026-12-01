import React, { useRef, useState } from 'react';
import { Upload, X, Image as ImageIcon } from 'lucide-react';
import { Button } from '../ui/Button';
import { apiClient } from '../../lib/api';

export function ImageUploader({ label = 'Image (Optional)', value = '', onChange, disabled = false }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.post('/uploads', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      onChange?.(res.data?.data?.url || '');
    } catch (err) {
      setError(err.message || 'Image upload failed.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-[#14181F]">{label}</span>
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#F8F7F4]">
          {value ? (
            <img src={value} alt="Uploaded preview" className="h-full w-full object-cover" />
          ) : (
            <ImageIcon className="h-5 w-5 text-[#6E7687]" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFile}
            disabled={disabled || uploading}
            className="hidden"
            data-testid="image-file-input"
          />
          <Button
            size="sm"
            variant="outline"
            leftIcon={Upload}
            loading={uploading}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {value ? 'Change Image' : 'Upload Image'}
          </Button>
          {value && !disabled ? (
            <Button size="sm" variant="ghost" leftIcon={X} onClick={() => onChange?.('')}>
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p role="alert" className="text-xs font-medium text-[#B91C1C]">{error}</p> : null}
    </div>
  );
}
