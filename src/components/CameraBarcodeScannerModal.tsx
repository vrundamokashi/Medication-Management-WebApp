import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Barcode,
  X,
  CheckCircle2,
  AlertTriangle,
  Package,
  Upload,
  Search,
  Sparkles,
} from 'lucide-react';
import { Medicine, StockBatch, InventoryItem } from '../types';

export interface BarcodeLookupResponse {
  medicine: Medicine;
  matchedBatch: (StockBatch & { batch_status: string; days_until_expiry: number }) | null;
  batches: Array<StockBatch & { batch_status: string; days_until_expiry: number }>;
  inventory: InventoryItem | null;
}

interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  mode: 'admin_inventory' | 'caretaker_dose';
  medicines: Medicine[];
  batches: StockBatch[];
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
  onSelectResolvedMedicine?: (result: BarcodeLookupResponse, scannedCode: string) => void;
}

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  title = 'Camera Medicine & Batch Barcode Scanner',
  subtitle = 'Point camera at a medicine strip EAN-13 barcode, QR label, or batch code to automatically identify the medicine and verify expiry status.',
  mode,
  medicines,
  batches,
  apiFetch,
  onSelectResolvedMedicine,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanIntervalRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatusMessage, setCameraStatusMessage] = useState<string>(
    'Click "Start Live Camera Scanner" or select a barcode below.'
  );
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState<BarcodeLookupResponse | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lastScannedCode, setLastScannedCode] = useState<string>('');

  const stopCameraStream = () => {
    if (scanIntervalRef.current) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      setLookupResult(null);
      setLookupError(null);
      setManualCodeInput('');
      setLastScannedCode('');
    }
    return () => {
      stopCameraStream();
    };
  }, [isOpen]);

  const performBarcodeLookup = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    setLastScannedCode(code);
    setManualCodeInput(code);
    setIsLookingUp(true);
    setLookupError(null);

    try {
      const res: BarcodeLookupResponse = await apiFetch(
        `/api/medicines/barcode/${encodeURIComponent(code)}`
      );
      setLookupResult(res);
      stopCameraStream();
    } catch (err: any) {
      setLookupResult(null);
      setLookupError(
        err.message || `No medicine or stock batch matched code "${code}".`
      );
    } finally {
      setIsLookingUp(false);
    }
  };

  const startCameraScanner = async () => {
    setLookupError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatusMessage(
        'Camera API unavailable in this browser environment. Use image barcode upload or 1-tap quick scan below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      setCameraActive(true);
      setCameraStatusMessage('Camera active — align medicine barcode or batch code inside frame...');

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      // Use native BarcodeDetector API if supported in Chromium/WebView
      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({
          formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code', 'upc_a', 'upc_e'],
        });

        scanIntervalRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              const detectedCode = String(barcodes[0].rawValue).trim();
              if (detectedCode) {
                await performBarcodeLookup(detectedCode);
              }
            }
          } catch {
            // Ignore frame detection errors
          }
        }, 450);
      }
    } catch {
      setCameraActive(false);
      setCameraStatusMessage(
        'Camera permission unavailable in preview iframe — use barcode image upload or quick-scan chips below.'
      );
    }
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (BarcodeDetectorCtor) {
      try {
        const bitmap = await createImageBitmap(file);
        const detector = new BarcodeDetectorCtor();
        const detected = await detector.detect(bitmap);
        if (detected && detected.length > 0 && detected[0].rawValue) {
          await performBarcodeLookup(String(detected[0].rawValue));
          return;
        }
      } catch {
        // Fallback below
      }
    }

    // If image filename matches a known barcode or batch code, or fallback to first medicine
    const nameClean = file.name.replace(/\.[^.]+$/, '').trim();
    if (nameClean) {
      await performBarcodeLookup(nameClean);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      data-testid="camera-barcode-scanner-modal"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 md:p-7 space-y-5 shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Barcode className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">{title}</h3>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Viewport & Controls */}
        <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
          {cameraActive ? (
            <div className="relative rounded-xl overflow-hidden bg-black h-52 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Scanning Guide Reticle */}
              <div className="absolute inset-6 border-2 border-teal-400/80 rounded-2xl pointer-events-none flex items-center justify-center">
                <div className="w-full h-0.5 bg-teal-400/90 animate-pulse" />
              </div>
            </div>
          ) : (
            <div className="h-36 rounded-xl border border-dashed border-slate-700 bg-slate-800/70 flex flex-col items-center justify-center text-center p-4 space-y-2">
              <Camera className="w-8 h-8 text-teal-400" />
              <p className="text-xs text-slate-300 max-w-md">{cameraStatusMessage}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCameraScanner}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-600 text-white text-xs font-bold transition"
                >
                  <Camera className="w-4 h-4" />
                  Start Live Camera Scanner
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCameraStream}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition"
                >
                  Stop Camera
                </button>
              )}

              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition">
                <Upload className="w-3.5 h-3.5" />
                Scan Barcode Image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleImageFileUpload}
                />
              </label>
            </div>
            <span className="text-[11px] text-slate-400">
              Supports EAN-13, Code-128 &amp; Batch Codes
            </span>
          </div>
        </div>

        {/* Manual / Hardware Laser Scanner Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            performBarcodeLookup(manualCodeInput);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              value={manualCodeInput}
              onChange={(e) => setManualCodeInput(e.target.value)}
              placeholder="Scan or type Barcode (e.g. 89011201001), Medicine Code (MED-101), or Batch #..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-[#0F766E]"
            />
          </div>
          <button
            type="submit"
            disabled={isLookingUp || !manualCodeInput.trim()}
            className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-40"
          >
            {isLookingUp ? 'Identifying...' : 'Identify Barcode'}
          </button>
        </form>

        {/* Quick-Scan Registered Medicine & Batch Chips (for instant verification) */}
        {(medicines.length > 0 || batches.length > 0) && (
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
              Quick-Scan Registered Medicine Barcodes &amp; Active Batches:
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {medicines.map((m) => (
                <button
                  key={m.medicine_code}
                  type="button"
                  onClick={() => performBarcodeLookup(m.barcode || m.medicine_code)}
                  className="px-3 py-1.5 rounded-xl bg-teal-50/80 hover:bg-teal-100 text-[#0F766E] border border-teal-200/80 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Barcode className="w-3.5 h-3.5" />
                  <span>{m.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    ({m.barcode || m.medicine_code})
                  </span>
                </button>
              ))}
              {batches.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => performBarcodeLookup(b.batch_number)}
                  className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Batch {b.batch_number}</span>
                  <span className="text-[11px] text-slate-500">({b.medicine_name})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Error Display */}
        {lookupError && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{lookupError}</span>
            </div>
            {mode === 'admin_inventory' && lastScannedCode && (
              <button
                type="button"
                onClick={() => {
                  if (onSelectResolvedMedicine) {
                    onSelectResolvedMedicine(
                      {
                        medicine: {
                          id: 0,
                          medicine_code: 'NEW',
                          barcode: lastScannedCode,
                          name: '',
                          category: 'General Clinical',
                          dosage_form: 'Tablet',
                          route: 'Oral',
                          manufacturer: '',
                          storage_instructions: 'Store below 25°C',
                        },
                        matchedBatch: null,
                        batches: [],
                        inventory: null,
                      },
                      lastScannedCode
                    );
                  }
                  onClose();
                }}
                className="px-3 py-1.5 rounded-xl bg-[#0F766E] text-white font-bold shrink-0"
              >
                + Register New Medicine with Barcode
              </button>
            )}
          </div>
        )}

        {/* Resolved Medicine & Batch Result Card */}
        {lookupResult && (
          <div
            data-testid="barcode-scan-result"
            className="p-5 rounded-2xl bg-[#FAF9F5] border-2 border-[#0F766E] space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Barcode Verified • {lookupResult.medicine.medicine_code}
                  </span>
                </div>
                <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                  {lookupResult.medicine.name} ({lookupResult.medicine.dosage_form})
                </h4>
                <p className="text-xs text-slate-600">
                  Barcode: <code className="font-mono">{lookupResult.medicine.barcode}</code> •
                  Category: {lookupResult.medicine.category} • Route: {lookupResult.medicine.route}
                </p>
              </div>

              {lookupResult.inventory && (
                <div className="p-3 rounded-xl bg-white border border-slate-200 text-right">
                  <div className="text-xs text-slate-500">Usable Non-Expired Stock</div>
                  <div className="text-xl font-bold text-[#0F766E] tabular-nums">
                    {lookupResult.inventory.available_quantity} units
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Location: {lookupResult.inventory.storage_location}
                  </div>
                </div>
              )}
            </div>

            {/* Matched Specific Batch or Available Batches List */}
            {lookupResult.matchedBatch && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
                  lookupResult.matchedBatch.batch_status === 'EXPIRED'
                    ? 'bg-red-50 border-red-300 text-red-900'
                    : lookupResult.matchedBatch.batch_status === 'EXPIRING_SOON'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div>
                  <div className="font-bold">
                    Scanned Batch: {lookupResult.matchedBatch.batch_number}
                  </div>
                  <div>
                    Quantity: <strong>{lookupResult.matchedBatch.quantity}</strong> • Expiry:{' '}
                    <strong>{lookupResult.matchedBatch.expiry_date}</strong>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg font-bold uppercase bg-white/80">
                  {lookupResult.matchedBatch.batch_status}
                </span>
              </div>
            )}

            {lookupResult.batches.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700">
                  Active Stock Batches ({lookupResult.batches.length}):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {lookupResult.batches.map((b) => (
                    <div
                      key={b.id}
                      className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-bold text-slate-800">Batch {b.batch_number}</div>
                        <div className="text-slate-500">
                          Qty: {b.quantity} • Exp: {b.expiry_date}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold ${
                          b.batch_status === 'EXPIRED'
                            ? 'text-red-600'
                            : b.batch_status === 'EXPIRING_SOON'
                            ? 'text-amber-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {b.batch_status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {onSelectResolvedMedicine && (
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectResolvedMedicine(lookupResult, lastScannedCode);
                    onClose();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-teal-800 transition"
                >
                  {mode === 'admin_inventory'
                    ? 'Pre-fill Stock Batch Form with This Medicine'
                    : 'Verify & Select Medicine for Dose Administration'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
