import type {
  WorkerProcessInput,
  WorkerProcessOutput,
} from '@/src/types/pipeline';
import { runOrderedPixelPipeline } from './transforms';

let workerInstance: Worker | null = null;
let messageSeq = 1;
const pending = new Map<
  number,
  {
    resolve: (res: WorkerProcessOutput) => void;
    reject: (err: Error) => void;
  }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;

  try {
    const w = new Worker(
      new URL('./imageProcessor.worker.ts', import.meta.url),
      { type: 'module' }
    );
    w.onmessage = (
      e: MessageEvent<{
        id: number;
        ok: boolean;
        result?: WorkerProcessOutput;
        error?: string;
      }>
    ) => {
      const entry = pending.get(e.data.id);
      if (!entry) return;
      pending.delete(e.data.id);
      if (e.data.ok && e.data.result) {
        entry.resolve(e.data.result);
      } else {
        entry.reject(new Error(e.data.error ?? 'Image worker error.'));
      }
    };
    w.onerror = () => {
      // Reject pending calls and reset worker so fallback takes over cleanly
      for (const [id, entry] of pending.entries()) {
        entry.reject(new Error('Web Worker execution error.'));
        pending.delete(id);
      }
      workerInstance = null;
    };
    workerInstance = w;
    return w;
  } catch {
    return null;
  }
}

export async function processPixelsInWorker(
  input: WorkerProcessInput
): Promise<WorkerProcessOutput> {
  const start = performance.now();
  const worker = getWorker();

  if (worker) {
    try {
      const copy = new Uint8ClampedArray(input.rgbaBytes);
      const id = messageSeq++;
      const payload: WorkerProcessInput = {
        rgbaBytes: copy,
        width: input.width,
        height: input.height,
        config: input.config,
      };
      return await new Promise<WorkerProcessOutput>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, payload }, [copy.buffer]);
      });
    } catch {
      // Fallback to deterministic TypedArray execution below
    }
  }

  const { outputRgba, stagesApplied } = runOrderedPixelPipeline(
    input.rgbaBytes,
    input.width,
    input.height,
    input.config,
    null
  );

  return {
    rgbaBytes: outputRgba,
    width: input.width,
    height: input.height,
    engineUsed: 'typed-array-main',
    stagesApplied,
    processingTimeMs: Math.round(performance.now() - start),
  };
}
