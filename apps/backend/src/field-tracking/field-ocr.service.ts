import { dirname, join } from 'path';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import sharp from 'sharp';
import type { Worker } from 'tesseract.js';
import { fieldTrackingEnabled } from './field-common';

const IDLE_MS = 60_000;

/**
 * Reads the text on a storefront photo with Tesseract, on this server: no paid service, and the photo
 * goes nowhere else. The language file ships with the backend, so nothing is downloaded. One photo at
 * a time; the engine is released a minute after the last one. Off unless FIELD_TRACKING_OCR_ENABLED=true.
 */
@Injectable()
export class FieldOcrService implements OnModuleDestroy {
  private readonly log = new Logger(FieldOcrService.name);
  private worker: Promise<Worker> | null = null;
  private idle: NodeJS.Timeout | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  get enabled(): boolean {
    return (
      fieldTrackingEnabled() &&
      process.env.FIELD_TRACKING_OCR_ENABLED === 'true'
    );
  }

  read(photo: Buffer): Promise<{ text: string; confidence: number }> {
    const job = this.queue.then(() => this.recognise(photo));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async recognise(
    photo: Buffer,
  ): Promise<{ text: string; confidence: number }> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    try {
      const image = await sharp(photo)
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .greyscale()
        // Evens out glare and shade, which plain contrast stretching does not.
        .clahe({ width: 200, height: 200 })
        .png()
        .toBuffer();
      this.worker ??= this.start();
      const worker = await this.worker;
      const { PSM } = await import('tesseract.js');
      const found: { text: string; confidence: number }[] = [];
      // Each layout finds boards the other misses (tilted, coloured), so both are read. The third is
      // slower on busy pictures and only tried when they found nothing.
      for (const mode of [PSM.SPARSE_TEXT, PSM.AUTO, PSM.SINGLE_BLOCK]) {
        if (mode === PSM.SINGLE_BLOCK && found.length) break;
        await worker.setParameters({ tessedit_pageseg_mode: mode });
        const { data } = await worker.recognize(image);
        const text = data.text.replace(/\s+/g, ' ').trim();
        if (/\p{L}{4}/u.test(text) && !found.some((f) => f.text === text))
          found.push({ text, confidence: data.confidence });
      }
      return {
        text: found.map((f) => f.text).join(' '),
        confidence: Math.max(0, ...found.map((f) => f.confidence)),
      };
    } catch (error) {
      await this.stop();
      throw error;
    } finally {
      this.idle = setTimeout(() => void this.stop(), IDLE_MS);
      this.idle.unref();
    }
  }

  private async start(): Promise<Worker> {
    const { createWorker, OEM } = await import('tesseract.js');
    return createWorker('eng', OEM.LSTM_ONLY, {
      langPath: join(
        dirname(require.resolve('@tesseract.js-data/eng/package.json')),
        '4.0.0_best_int',
      ),
      cacheMethod: 'none',
      gzip: true,
      // Without this a bad image is thrown outside any promise and would stop the server.
      errorHandler: (e: unknown) => this.log.warn(`OCR: ${String(e)}`),
    });
  }

  private async stop(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    await worker?.then((w) => w.terminate()).catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    await this.stop();
  }
}
