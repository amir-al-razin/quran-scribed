/**
 * Browser-facing Recognizer client. All heavy work (model download/cache, stroke
 * rasterisation, ONNX inference, CTC scoring) happens in worker.ts.
 */
import type { Ink, Recognizer, WordResult, WordUnit } from '../types.ts';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  onProgress?: (fraction: number) => void;
}

interface WorkerResponse {
  type: 'progress' | 'ready' | 'result' | 'error';
  id: number;
  fraction?: number;
  results?: WordResult[];
  message?: string;
}

export class WebRecognizer implements Recognizer {
  readonly id = 'web-ppocrv5-word-ctc';

  private worker: Worker | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private preparePromise: Promise<void> | null = null;
  private prepared = false;

  async available(): Promise<boolean> {
    return (
      typeof Worker !== 'undefined' &&
      typeof WebAssembly !== 'undefined' &&
      typeof fetch !== 'undefined'
    );
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      if (msg.type === 'progress') {
        pending.onProgress?.(Math.max(0, Math.min(1, msg.fraction ?? 0)));
        return;
      }
      this.pending.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message || 'Recogniser error'));
      } else if (msg.type === 'result') {
        pending.resolve(msg.results ?? []);
      } else {
        pending.resolve(undefined);
      }
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Recogniser worker failed');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      this.worker = null;
      this.prepared = false;
      this.preparePromise = null;
    };
    this.worker = worker;
    return worker;
  }

  private send<T>(
    message: Record<string, unknown>,
    onProgress?: (fraction: number) => void
  ): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ ...message, id });
    });
  }

  /** Stop any in-flight preparation/check and drop the worker (cancels downloads). */
  cancel(): void {
    const err = new Error('cancelled');
    for (const pending of this.pending.values()) pending.reject(err);
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.prepared = false;
    this.preparePromise = null;
  }

  async prepare(onProgress?: (fraction: number) => void): Promise<void> {
    if (this.prepared) {
      onProgress?.(1);
      return;
    }
    if (!this.preparePromise) {
      this.preparePromise = this.send<void>({ type: 'prepare' }, onProgress)
        .then(() => {
          this.prepared = true;
        })
        .catch((err) => {
          this.preparePromise = null;
          throw err;
        });
    } else if (onProgress) {
      onProgress(0);
    }
    await this.preparePromise;
  }

  async check(
    input: { ink?: Ink; image?: ImageData },
    expected: WordUnit[]
  ): Promise<WordResult[]> {
    if (expected.length === 0) return [];
    if (!input.ink || input.ink.strokes.length === 0) {
      return expected.map((_, index) => ({ index, mark: null, source: 'auto' }));
    }
    if (!this.prepared) {
      await this.prepare();
    }
    return this.send<WordResult[]>({
      type: 'check',
      ink: input.ink,
      expected,
    });
  }
}

let singleton: WebRecognizer | null = null;

export function getWebRecognizer(): WebRecognizer {
  if (!singleton) singleton = new WebRecognizer();
  return singleton;
}
