import React, { useRef, useState } from 'react';
import {
  Upload,
  ShieldCheck,
  FileImage,
  Sparkles,
  Camera,
  ClipboardPaste,
} from 'lucide-react';

interface DropZoneProps {
  onFileSelected: (file: File) => void;
  onLoadSample: (type: 'camera' | 'ai' | 'c2pa') => void;
  onPasteButtonClick: () => void;
  onPasteEvent: (clipboardData: DataTransfer | null) => void;
  isProcessing: boolean;
  error: string | null;
}

export const DropZone: React.FC<DropZoneProps> = ({
  onFileSelected,
  onLoadSample,
  onPasteButtonClick,
  onPasteEvent,
  isProcessing,
  error,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-12 md:py-16">
      <div className="max-w-3xl mb-10">
        <p className="text-sm font-medium text-slate-500 mb-2">
          Local-first forensic analyzer · PNG, JPEG, and WebP
        </p>
        <h1 className="text-3xl md:text-5xl font-bold tracking-tight text-slate-900 [text-wrap:balance] leading-[1.12] mb-4">
          Inspect image metadata, estimate AI provenance, and rebuild pixel-clean files.
        </h1>
        <p className="text-base md:text-lg text-slate-600 leading-relaxed">
          All binary container parsing, AI parameter extraction, and pixel-by-pixel buffer
          reconstruction run strictly inside your browser. Zero bytes leave your device.
        </p>
      </div>

      {/* Main Drag & Drop + Paste Surface */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload or paste an image file for metadata analysis"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`relative rounded-2xl border-2 border-dashed transition-colors cursor-pointer px-8 py-12 md:py-14 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
          isDragging
            ? 'border-blue-600 bg-blue-50/60'
            : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/70'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mx-auto w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center mb-5 text-slate-700">
          <Upload className="w-6 h-6" />
        </div>

        <p className="text-lg font-semibold text-slate-900 mb-1.5">
          {isProcessing
            ? 'Parsing binary containers and pixel buffer...'
            : 'Drop an image here, paste with Ctrl+V, or click to browse'}
        </p>
        <p className="text-sm text-slate-500 max-w-lg mx-auto leading-relaxed mb-6">
          Supports PNG, JPEG, and WebP · Extracts EXIF, XMP, IPTC, PNG chunks, C2PA manifests, and
          AI generation prompts
        </p>

        {/* Mouse Paste Actions (stops click from opening file picker) */}
        <div
          className="inline-flex flex-wrap items-center justify-center gap-3"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={isProcessing}
            onClick={onPasteButtonClick}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <ClipboardPaste className="w-4 h-4" />
            Paste Image from Clipboard
          </button>

          {/* Native right-click paste target so mouse context-menu "Paste" works */}
          <div
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-label="Right-click here and choose Paste to insert a clipboard image"
            onPaste={(e) => {
              e.preventDefault();
              e.currentTarget.textContent = 'Right-click here → Paste';
              onPasteEvent(e.clipboardData);
            }}
            onBeforeInput={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;
              if (e.key === 'Tab') return;
              e.preventDefault();
            }}
            className="px-4 py-2.5 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg select-none caret-transparent cursor-context-menu focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            Right-click here → Paste
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Sample Test Files */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6">
        <span className="text-sm font-medium text-slate-600">
          Or load a locally generated sample file:
        </span>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onLoadSample('camera')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Camera className="w-4 h-4 text-slate-500" />
            Camera JPEG with GPS
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onLoadSample('ai')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-slate-500" />
            AI Artwork PNG
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onLoadSample('c2pa')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FileImage className="w-4 h-4 text-slate-500" />
            C2PA / XMP WebP
          </button>
        </div>
      </div>

      {/* Capability Grid */}
      <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 border-t border-slate-200 pt-10">
        <div>
          <p className="text-xs font-mono font-medium text-slate-400 mb-2">01</p>
          <h2 className="text-base font-semibold text-slate-900 mb-2">Deep Container Audit</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Walks raw PNG chunks, JPEG APP segments, and WebP RIFF boxes to surface EXIF, XMP,
            IPTC, C2PA, and compressed prompts.
          </p>
        </div>
        <div>
          <p className="text-xs font-mono font-medium text-slate-400 mb-2">02</p>
          <h2 className="text-base font-semibold text-slate-900 mb-2">AI Provenance Scoring</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Estimates AI-generation likelihood with calibrated confidence based on C2PA claims,
            sampler parameters, and pixel residuals.
          </p>
        </div>
        <div>
          <p className="text-xs font-mono font-medium text-slate-400 mb-2">03</p>
          <h2 className="text-base font-semibold text-slate-900 mb-2">Pixel Buffer Rebuild</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Copies raw pixels into a fresh buffer while preserving resolution, transparency, and
            compact file size.
          </p>
        </div>
        <div>
          <p className="text-xs font-mono font-medium text-slate-400 mb-2">04</p>
          <h2 className="text-base font-semibold text-slate-900 mb-2">Diff &amp; Verification</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Measures pixel-by-pixel PSNR and byte savings, then audits the exported file before
            download.
          </p>
        </div>
      </div>

      <div className="mt-10 flex items-center gap-2.5 text-sm text-slate-500">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>Zero network transmission · All analysis executes strictly in browser memory.</span>
      </div>
    </div>
  );
};
