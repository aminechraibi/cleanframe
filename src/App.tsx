import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, ShieldCheck, AlertTriangle, CheckCircle2, ClipboardPaste, RotateCcw } from 'lucide-react';
import type {
  CleanOptions,
  CleanedResult,
  ImageAnalysisResult,
} from '@/src/types/metadata';
import { analyzeImageBytes } from '@/src/lib/metadata/analyzer';
import { formatBytes } from '@/src/lib/metadata/binaryUtils';
import { reconstructAndCleanImage } from '@/src/lib/image/reconstructor';
import { copyCanvasAsCleanPng } from '@/src/lib/image/socialPresets';
import {
  extractImageFileFromDataTransfer,
  readImageFileFromNavigatorClipboard,
} from '@/src/lib/image/clipboardPaste';
import {
  generateSampleAiPng,
  generateSampleC2paWebp,
  generateSampleCameraJpeg,
} from '@/src/lib/image/sampleGenerator';
import { DropZone } from '@/src/components/DropZone';
import { AiLikelihoodPanel } from '@/src/components/AiLikelihoodPanel';
import { CleanControls } from '@/src/components/CleanControls';
import { MetadataTable } from '@/src/components/MetadataTable';
import { ContainerStructureView } from '@/src/components/ContainerStructureView';
import { ComparisonView } from '@/src/components/ComparisonView';
import { VerificationView } from '@/src/components/VerificationView';
import { SocialSizesView } from '@/src/components/SocialSizesView';
import { ProcessingPipelinePanel } from '@/src/components/ProcessingPipelinePanel';
import { createDefaultPipelineConfig } from '@/src/lib/pipeline/prng';

type ActiveTab = 'metadata' | 'container' | 'pipeline' | 'social' | 'compare' | 'verify';

export default function App() {
  const [analysis, setAnalysis] = useState<ImageAnalysisResult | null>(null);
  const [cleanedResult, setCleanedResult] = useState<CleanedResult | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('metadata');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [lastBuiltSnapshot, setLastBuiltSnapshot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isGlobalDragging, setIsGlobalDragging] = useState(false);

  const [cleanOptions, setCleanOptions] = useState<CleanOptions>({
    targetFormat: 'png',
    qualityMode: 'auto',
    quality: 0.9,
    mode: 'complete',
    keptEntryIds: [],
    keptChunkIndices: [],
    flattenBgColor: '#ffffff',
    sizePresetId: 'original',
    customWidth: 1080,
    customHeight: 1080,
    fitMode: 'cover',
    backdrop: 'blur',
    backdropCustomColor: '#334155',
    pipeline: createDefaultPipelineConfig(),
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const url = analysis?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [analysis?.previewUrl]);

  useEffect(() => {
    const url = cleanedResult?.objectUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [cleanedResult?.objectUrl]);

  const processFile = useCallback(async (file: File) => {
    setError(null);
    setIsProcessing(true);
    setCleanedResult(null);
    setLastBuiltSnapshot(null);

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const result = await analyzeImageBytes(bytes, file.name, file.type);

      setAnalysis(result);
      setCleanOptions({
        targetFormat: result.format,
        qualityMode: 'auto',
        quality: 0.9,
        mode: 'complete',
        keptEntryIds: [],
        keptChunkIndices: [],
        flattenBgColor: '#ffffff',
        sizePresetId: 'original',
        customWidth: result.width || 1080,
        customHeight: result.height || 1080,
        fitMode: 'cover',
        backdrop: 'blur',
        backdropCustomColor: '#334155',
        pipeline: createDefaultPipelineConfig(),
      });
      setActiveTab('metadata');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to parse image file. Ensure it is a valid PNG, JPEG, or WebP.'
      );
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const handleLoadSample = useCallback(
    async (type: 'camera' | 'ai' | 'c2pa') => {
      setError(null);
      setIsProcessing(true);
      try {
        const file =
          type === 'camera'
            ? await generateSampleCameraJpeg()
            : type === 'ai'
            ? await generateSampleAiPng()
            : await generateSampleC2paWebp();
        await processFile(file);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to generate sample file.');
        setIsProcessing(false);
      }
    },
    [processFile]
  );

  const currentOptionsSnapshot = JSON.stringify(cleanOptions);
  const isConfigStale = Boolean(
    cleanedResult && lastBuiltSnapshot !== null && lastBuiltSnapshot !== currentOptionsSnapshot
  );

  const runReconstruction = useCallback(async (): Promise<CleanedResult | null> => {
    if (!analysis) return null;
    setIsCleaning(true);
    setError(null);
    const snapshot = JSON.stringify(cleanOptions);
    try {
      const res = await reconstructAndCleanImage(analysis, cleanOptions);
      setCleanedResult(res);
      setLastBuiltSnapshot(snapshot);
      return res;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to reconstruct pixel buffer.'
      );
      return null;
    } finally {
      setIsCleaning(false);
    }
  }, [analysis, cleanOptions]);

  const handleReconstruct = useCallback(async () => {
    const res = await runReconstruction();
    if (res && (activeTab === 'metadata' || activeTab === 'container')) {
      setActiveTab('compare');
    }
  }, [runReconstruction, activeTab]);

  const handleDownload = useCallback(async () => {
    const target = !cleanedResult || isConfigStale ? await runReconstruction() : cleanedResult;
    if (!target) return;
    const a = document.createElement('a');
    a.href = target.objectUrl;
    a.download = target.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [cleanedResult, isConfigStale, runReconstruction]);

  const handleCopyCleaned = useCallback(async () => {
    const target = !cleanedResult || isConfigStale ? await runReconstruction() : cleanedResult;
    if (!target) return;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load cleaned image for clipboard.'));
      el.src = target.objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for clipboard.');
    ctx.drawImage(img, 0, 0);
    await copyCanvasAsCleanPng(canvas);
  }, [cleanedResult, isConfigStale, runReconstruction]);

  const handleInspectExported = useCallback(async () => {
    if (!cleanedResult) return;
    const copy = new Uint8Array(cleanedResult.bytes.byteLength);
    copy.set(cleanedResult.bytes);
    const file = new File([copy], cleanedResult.fileName, {
      type: cleanedResult.blob.type,
    });
    await processFile(file);
  }, [cleanedResult, processFile]);

  const handlePasteFromClipboardButton = useCallback(async () => {
    setError(null);
    setIsProcessing(true);
    try {
      const file = await readImageFileFromNavigatorClipboard();
      await processFile(file);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to paste image from clipboard.'
      );
      setIsProcessing(false);
    }
  }, [processFile]);

  const handlePasteDataTransfer = useCallback(
    async (clipboardData: DataTransfer | null) => {
      try {
        const file = await extractImageFileFromDataTransfer(clipboardData);
        if (file) {
          await processFile(file);
        } else {
          setError('No image found in pasted clipboard data. Copy an image or take a screenshot first.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to read pasted image.');
      }
    },
    [processFile]
  );

  // Global Ctrl+V / Cmd+V listener across the entire app
  useEffect(() => {
    const onGlobalPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Do not hijack Ctrl+V inside normal text search/number inputs
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      // Avoid double handling if the DropZone contentEditable box handled it
      if (target?.isContentEditable) return;

      if (e.clipboardData) {
        void (async () => {
          const file = await extractImageFileFromDataTransfer(e.clipboardData);
          if (file) {
            e.preventDefault();
            await processFile(file);
          }
        })();
      }
    };
    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  }, [processFile]);

  const handleStartNew = useCallback(() => {
    setAnalysis(null);
    setCleanedResult(null);
    setLastBuiltSnapshot(null);
    setError(null);
    setIsGlobalDragging(false);
    setActiveTab('metadata');
    setCleanOptions({
      targetFormat: 'png',
      qualityMode: 'auto',
      quality: 0.9,
      mode: 'complete',
      keptEntryIds: [],
      keptChunkIndices: [],
      flattenBgColor: '#ffffff',
      sizePresetId: 'original',
      customWidth: 1080,
      customHeight: 1080,
      fitMode: 'cover',
      backdrop: 'blur',
      backdropCustomColor: '#334155',
      pipeline: createDefaultPipelineConfig(),
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const toggleKeepEntry = (id: string) => {
    setCleanOptions((prev) => {
      const exists = prev.keptEntryIds.includes(id);
      return {
        ...prev,
        keptEntryIds: exists
          ? prev.keptEntryIds.filter((x) => x !== id)
          : [...prev.keptEntryIds, id],
      };
    });
  };

  const toggleKeepChunk = (index: number) => {
    setCleanOptions((prev) => {
      const exists = prev.keptChunkIndices.includes(index);
      return {
        ...prev,
        keptChunkIndices: exists
          ? prev.keptChunkIndices.filter((x) => x !== index)
          : [...prev.keptChunkIndices, index],
      };
    });
  };

  return (
    <div
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col"
      onDragOver={(e) => {
        if (analysis) {
          e.preventDefault();
          setIsGlobalDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (analysis && e.currentTarget === e.target) {
          setIsGlobalDragging(false);
        }
      }}
      onDrop={(e) => {
        if (analysis) {
          e.preventDefault();
          setIsGlobalDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) processFile(f);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processFile(f);
          e.target.value = '';
        }}
      />

      {/* Top Bar Contract: Zone 1 (Brand) — Zone 2 (Single-line links) — Zone 3 (1 Primary Action) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={handleStartNew}
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer hover:text-blue-600 transition-colors"
          >
            CleanFrame
          </button>

          {analysis ? (
            <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
              {(
                [
                  { id: 'metadata', label: 'Metadata' },
                  { id: 'container', label: 'Container' },
                  { id: 'pipeline', label: 'Pipeline' },
                  { id: 'social', label: 'Social Sizes' },
                  { id: 'compare', label: 'Compare' },
                  { id: 'verify', label: 'Verify' },
                ] as { id: ActiveTab; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    activeTab === item.id
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => handleLoadSample('camera')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sample Camera JPEG
              </button>
              <button
                type="button"
                onClick={() => handleLoadSample('ai')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sample AI PNG
              </button>
              <button
                type="button"
                onClick={() => handleLoadSample('c2pa')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sample C2PA WebP
              </button>
            </nav>
          )}

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {analysis ? 'Open New Image' : 'Open Image'}
            </button>
          </div>
        </div>
      </header>

      {/* Drag Overlay when an image is already loaded */}
      {isGlobalDragging && analysis && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-blue-600 rounded-xl px-10 py-8 text-center">
            <p className="text-lg font-semibold text-slate-900">Drop image to analyze</p>
            <p className="text-sm text-slate-500 mt-1">PNG, JPEG, or WebP · Local processing</p>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {!analysis ? (
          <DropZone
            onFileSelected={processFile}
            onLoadSample={handleLoadSample}
            onPasteButtonClick={handlePasteFromClipboardButton}
            onPasteEvent={handlePasteDataTransfer}
            isProcessing={isProcessing}
            error={error}
          />
        ) : (
          <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            {/* File Summary Header Strip */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-slate-900 truncate max-w-2xl">
                  {analysis.fileName}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-600 mt-1 font-mono tabular-nums">
                  <span className="font-semibold text-slate-800 uppercase">
                    {analysis.format}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {analysis.width} × {analysis.height} px
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(analysis.fileSize)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{analysis.hasAlpha ? 'Alpha Transparency' : 'Opaque RGB'}</span>
                  {analysis.colorType && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{analysis.colorType}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-7 text-sm">
                <div>
                  <span className="text-xs text-slate-500 block">Metadata Found</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {analysis.entries.length} fields ({formatBytes(analysis.metadataByteEstimate)})
                  </span>
                </div>

                <div>
                  <span className="text-xs text-slate-500 block">Privacy Status</span>
                  {analysis.gps ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                      <AlertTriangle className="w-4 h-4" />
                      GPS Exposed
                    </span>
                  ) : analysis.entries.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                      <AlertTriangle className="w-4 h-4" />
                      Metadata Present
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      No Embedded Tags
                    </span>
                  )}
                </div>

                {cleanedResult && (
                  <div>
                    <span className="text-xs text-slate-500 block">Export Verification</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                      <ShieldCheck className="w-4 h-4" />
                      {cleanedResult.remainingMetadataCount === 0
                        ? '0 Remaining'
                        : `${cleanedResult.remainingMetadataCount} Kept`}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handlePasteFromClipboardButton}
                    title="Paste a new image from clipboard (or press Ctrl+V)"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste Image
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing || isCleaning}
                    onClick={handleStartNew}
                    title="Clear all data and return to the starting screen"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Start New
                  </button>
                </div>
              </div>
            </div>

            {/* Mobile Tab Switcher */}
            <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'metadata', label: 'Metadata' },
                  { id: 'container', label: 'Chunks' },
                  { id: 'pipeline', label: 'Pipeline' },
                  { id: 'social', label: 'Sizes' },
                  { id: 'compare', label: 'Compare' },
                  { id: 'verify', label: 'Verify' },
                ] as { id: ActiveTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 px-3 py-2 text-sm font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Two-Column Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Preview, AI Likelihood, Clean Controls */}
              <div className="lg:col-span-4 space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="checkerboard-bg p-4 flex items-center justify-center min-h-[200px]">
                    <img
                      src={analysis.previewUrl}
                      alt={analysis.fileName}
                      className="max-h-72 w-auto object-contain rounded"
                    />
                  </div>
                  <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                    <span className="font-medium">Original Preview</span>
                    {analysis.orientation && analysis.orientation !== 1 ? (
                      <span className="text-amber-700 font-medium">
                        EXIF Orientation {analysis.orientation} (auto-baked on clean)
                      </span>
                    ) : (
                      <span className="font-mono tabular-nums">
                        {analysis.width} × {analysis.height} px
                      </span>
                    )}
                  </div>
                </div>

                <AiLikelihoodPanel assessment={analysis.aiAssessment} />

                <CleanControls
                  analysis={analysis}
                  options={cleanOptions}
                  onChangeOptions={setCleanOptions}
                  onReconstruct={handleReconstruct}
                  isCleaning={isCleaning}
                  cleanedResult={cleanedResult}
                  isConfigStale={isConfigStale}
                  onDownload={handleDownload}
                  onCopyCleaned={handleCopyCleaned}
                  onOpenPipeline={() => setActiveTab('pipeline')}
                />
              </div>

              {/* Right Column: Inspector, Container, Social Sizes, Compare, Verify */}
              <div className="lg:col-span-8 space-y-4">
                <div className="hidden md:flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-200/60 rounded-lg overflow-x-auto">
                    {(
                      [
                        { id: 'metadata', label: `Metadata (${analysis.entries.length})` },
                        { id: 'container', label: 'Chunks' },
                        { id: 'pipeline', label: 'Pipeline' },
                        { id: 'social', label: 'Social Sizes' },
                        {
                          id: 'compare',
                          label: cleanedResult ? 'Compare & Diff' : 'Compare',
                        },
                        {
                          id: 'verify',
                          label: cleanedResult ? 'Verify Export ✓' : 'Verify Export',
                        },
                      ] as { id: ActiveTab; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeTab === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeTab === 'metadata' && (
                  <MetadataTable
                    analysis={analysis}
                    mode={cleanOptions.mode}
                    keptEntryIds={cleanOptions.keptEntryIds}
                    onToggleKeepEntry={toggleKeepEntry}
                    onSetKeptEntryIds={(ids) =>
                      setCleanOptions((prev) => ({ ...prev, keptEntryIds: ids }))
                    }
                    onSwitchToSelective={() =>
                      setCleanOptions((prev) => ({ ...prev, mode: 'selective' }))
                    }
                  />
                )}

                {activeTab === 'container' && (
                  <ContainerStructureView
                    analysis={analysis}
                    mode={cleanOptions.mode}
                    keptChunkIndices={cleanOptions.keptChunkIndices}
                    onToggleKeepChunk={toggleKeepChunk}
                  />
                )}

                {activeTab === 'pipeline' && (
                  <ProcessingPipelinePanel
                    analysis={analysis}
                    options={cleanOptions}
                    onChangeOptions={setCleanOptions}
                    onRunPipeline={handleReconstruct}
                    isCleaning={isCleaning}
                    cleanedResult={cleanedResult}
                  />
                )}

                {activeTab === 'social' && (
                  <SocialSizesView
                    analysis={analysis}
                    options={cleanOptions}
                    onChangeOptions={setCleanOptions}
                  />
                )}

                {activeTab === 'compare' && (
                  <ComparisonView
                    analysis={analysis}
                    cleanedResult={cleanedResult}
                    onReconstruct={handleReconstruct}
                    isCleaning={isCleaning}
                  />
                )}

                {activeTab === 'verify' && (
                  <VerificationView
                    cleanedResult={cleanedResult}
                    onReconstruct={handleReconstruct}
                    isCleaning={isCleaning}
                    onDownload={handleDownload}
                    onInspectExported={handleInspectExported}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left">
            <p className="text-sm font-semibold text-slate-900">☕ Support</p>
            <p className="text-sm text-slate-600 mt-0.5">
              Found this useful? A coffee goes a long way ☕
            </p>
          </div>

          <a
            href="https://ko-fi.com/P5P21ZQGK2"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center shrink-0 transition-opacity hover:opacity-90"
          >
            <img
              src="https://storage.ko-fi.com/cdn/kofi6.png?v=6"
              alt="Buy Me a Coffee at ko-fi.com"
              className="h-11 w-auto border-0"
            />
          </a>
        </div>
      </footer>
    </div>
  );
}
