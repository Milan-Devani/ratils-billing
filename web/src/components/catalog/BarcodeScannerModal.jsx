import React, { useEffect, useRef, useState } from 'react';
import { Camera, ScanBarcode, Keyboard } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';

/**
 * Listens for rapid USB / Bluetooth HID barcode scanner bursts (characters arriving within 50ms followed by Enter)
 * when focus is not inside a text input.
 */
export function useUsbBarcodeScanner(onScan, enabled = true) {
  const bufferRef = useRef({ chars: '', lastTime: 0 });

  useEffect(() => {
    if (!enabled || typeof onScan !== 'function') return undefined;
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const now = Date.now();
      if (e.key === 'Enter') {
        if (bufferRef.current.chars.length >= 4 && now - bufferRef.current.lastTime < 120) {
          e.preventDefault();
          const scanned = bufferRef.current.chars;
          bufferRef.current = { chars: '', lastTime: 0 };
          onScan(scanned);
        } else {
          bufferRef.current = { chars: '', lastTime: 0 };
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const gap = now - bufferRef.current.lastTime;
        bufferRef.current = {
          chars: gap < 65 ? bufferRef.current.chars + e.key : e.key,
          lastTime: now,
        };
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onScan, enabled]);
}

export function BarcodeScannerModal({ open, onClose, onDetected, title = 'Scan Barcode or SKU' }) {
  const videoRef = useRef(null);
  const [manualCode, setManualCode] = useState('');
  const [camStatus, setCamStatus] = useState('idle');
  const [camMessage, setCamMessage] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    setManualCode('');
    let stream = null;
    let rafId = null;
    let cancelled = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof window.BarcodeDetector === 'undefined') {
        setCamStatus('unsupported');
        setCamMessage('Camera BarcodeDetector is unavailable on this browser/device. Scan with your USB/Bluetooth scanner or type the code below.');
        return;
      }
      try {
        setCamStatus('starting');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCamStatus('scanning');
        const detector = new window.BarcodeDetector({
          formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code'],
        });
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes?.length && codes[0].rawValue) {
              onDetected?.(codes[0].rawValue.trim());
              onClose?.();
              return;
            }
          } catch {
            // Ignore transient frame decode errors
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setCamStatus('blocked');
        setCamMessage('Camera access denied or no camera attached. Use USB barcode scanner or enter barcode manually.');
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onDetected, onClose]);

  const submitManual = (e) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected?.(manualCode.trim());
    onClose?.();
  };

  return (
    <Modal open={open} onClose={onClose} title={title} description="Works with USB/Bluetooth keyboard scanners, mobile cameras, or manual SKU entry." size="md">
      <div className="space-y-4">
        {camStatus === 'scanning' ? (
          <div className="relative overflow-hidden rounded-lg border border-[#0F6B4E] bg-black aspect-video">
            <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-[#0F6B4E] shadow-md" />
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3.5 text-xs text-[#525866]">
            <Camera className="mt-0.5 h-4 w-4 shrink-0 text-[#0F6B4E]" />
            <span>{camMessage || 'Preparing scanner input...'}</span>
          </div>
        )}

        <form onSubmit={submitManual} className="space-y-3">
          <Input
            id="scanner-manual-code"
            autoFocus
            label="USB Scanner / Manual Barcode or SKU"
            placeholder="Scan barcode now or type SKU and press Enter..."
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            leftIcon={Keyboard}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button type="submit" leftIcon={ScanBarcode}>Lookup Code</Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
