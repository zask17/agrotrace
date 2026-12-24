"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Camera, X } from "lucide-react";

export default function QrScanner({
  onScan,
  onClose,
}: {
  onScan: (value: string) => void;
  onClose: () => void;
}) {
  const elementId = `qr-reader-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const onScanRef = useRef(onScan);
  const [error, setError] = useState("");

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let scanner: import("html5-qrcode").Html5Qrcode | undefined;
    let cancelled = false;

    async function startScanner() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        scanner = new Html5Qrcode(elementId);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (decodedText) => {
            onScanRef.current(decodedText);
            void scanner?.stop();
          },
          () => undefined,
        );
      } catch {
        if (!cancelled) {
          setError("Kamera tidak dapat dibuka. Izinkan akses kamera atau masukkan kode secara manual.");
        }
      }
    }

    void startScanner();
    return () => {
      cancelled = true;
      if (scanner?.isScanning) void scanner.stop().catch(() => undefined);
      scanner?.clear();
    };
  }, [elementId]);

  return (
    <div className="scanner-backdrop" role="dialog" aria-modal="true" aria-label="Pemindai QR">
      <div className="scanner-dialog">
        <div className="scanner-heading">
          <div className="icon-tile green"><Camera size={19} /></div>
          <div>
            <h2>Scan QR produk</h2>
            <p>Arahkan kamera ke label QR batch.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Tutup pemindai"><X size={19} /></button>
        </div>
        <div id={elementId} className="scanner-video" />
        {error && <p className="inline-error">{error}</p>}
        <p className="muted small">Akses kamera hanya digunakan untuk membaca kode QR.</p>
      </div>
    </div>
  );
}
