/// <reference lib="webworker" />

import type { WorkerProcessInput, WorkerProcessOutput } from '@/src/types/pipeline';
import { runOrderedPixelPipeline, type OpenCvLike } from './transforms';

declare const self: DedicatedWorkerGlobalScope & {
  cv?: OpenCvLike & { onRuntimeInitialized?: () => void; Mat?: unknown };
  importScripts?: (...urls: string[]) => void;
};

let openCvPromise: Promise<OpenCvLike | null> | null = null;

/**
 * Attempts to initialize OpenCV.js WASM in the worker without ever blocking or failing offline.
 */
function ensureOpenCv(enableOpenCv: boolean): Promise<OpenCvLike | null> {
  if (!enableOpenCv) return Promise.resolve(null);
  if (self.cv && typeof self.cv.Mat !== 'undefined' && typeof self.cv.warpAffine === 'function') {
    return Promise.resolve(self.cv);
  }
  if (openCvPromise) return openCvPromise;

  openCvPromise = new Promise<OpenCvLike | null>((resolve) => {
    // Classic workers have importScripts; module workers may not
    if (typeof self.importScripts !== 'function') {
      resolve(null);
      return;
    }

    const timer = setTimeout(() => resolve(null), 2500);
    try {
      self.importScripts('https://docs.opencv.org/4.10.0/opencv.js');
      if (self.cv && self.cv.Mat) {
        clearTimeout(timer);
        resolve(self.cv);
      } else if (self.cv) {
        self.cv.onRuntimeInitialized = () => {
          clearTimeout(timer);
          resolve(self.cv ?? null);
        };
      } else {
        clearTimeout(timer);
        resolve(null);
      }
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });

  return openCvPromise;
}

self.onmessage = async (event: MessageEvent<{ id: number; payload: WorkerProcessInput }>) => {
  const { id, payload } = event.data;
  const start = performance.now();

  try {
    const cv = await ensureOpenCv(payload.config.useOpenCvIfAvailable);
    const { outputRgba, stagesApplied, usedOpenCv } = runOrderedPixelPipeline(
      payload.rgbaBytes,
      payload.width,
      payload.height,
      payload.config,
      cv
    );

    const response: WorkerProcessOutput = {
      rgbaBytes: outputRgba,
      width: payload.width,
      height: payload.height,
      engineUsed: usedOpenCv ? 'opencv-wasm' : 'typed-array-worker',
      stagesApplied,
      processingTimeMs: Math.round(performance.now() - start),
    };

    self.postMessage(
      { id, ok: true, result: response },
      [response.rgbaBytes.buffer]
    );
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker processing failed.',
    });
  }
};
