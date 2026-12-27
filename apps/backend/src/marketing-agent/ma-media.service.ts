import { GoogleGenAI } from '@google/genai';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { geminiImageModel } from '../common/gemini-model';
import {
  GeminiOmniVideoProvider,
  VideoGenerationError,
  type VideoGenerationProvider,
} from '../video-studio/video-generation-provider';
import { MaConfigService } from './ma-config.service';

export interface ImageMaker {
  readonly name: string;
  make(prompt: string, ratio: string, signal?: AbortSignal): Promise<Buffer>;
}
/** An answer from the provider that asking again will not change. */
export class MediaRefused extends Error {}
const PICTURE_RULES =
  'No text, letters, numbers, logos, watermarks or app screens anywhere. No real or famous person. Fictional Indian adults only, dressed for work. No nudity, violence, alcohol or tobacco. Do not imitate a known artist, film or brand.';

class GeminiImages implements ImageMaker {
  readonly name = 'google';
  private readonly client: GoogleGenAI;
  constructor(key: string) {
    this.client = new GoogleGenAI({ apiKey: key });
  }
  async make(
    prompt: string,
    ratio: string,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const r = await this.client.models.generateContent({
      model: geminiImageModel(),
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { abortSignal: signal, imageConfig: { aspectRatio: ratio } },
    });
    const data = r.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data,
    )?.inlineData?.data;
    if (!data) throw new MediaRefused('The provider returned no picture.');
    return Buffer.from(data, 'base64');
  }
}

/**
 * Pictures and video clips that are bought. A new provider is one more class with `make` or `generate`.
 *   MARKETING_IMAGE_PROVIDER=google   MARKETING_VIDEO_PROVIDER=google   (both use GEMINI_API_KEY)
 * Nothing is bought without a typed-in price, room in the budget and the switch being on.
 */
@Injectable()
export class MaMediaService {
  private readonly logger = new Logger('MarketingAgentMedia');
  /** Tests put stand-ins here. */
  testImages: ImageMaker | null = null;
  testVideo: VideoGenerationProvider | null = null;
  constructor(private readonly config: MaConfigService) {}

  private key = () => process.env.GEMINI_API_KEY?.trim();
  images(): ImageMaker | null {
    return (
      this.testImages ??
      (process.env.MARKETING_IMAGE_PROVIDER === 'google' && this.key()
        ? new GeminiImages(this.key()!)
        : null)
    );
  }
  video(): VideoGenerationProvider | null {
    return (
      this.testVideo ??
      (process.env.MARKETING_VIDEO_PROVIDER === 'google' && this.key()
        ? new GeminiOmniVideoProvider(this.key()!)
        : null)
    );
  }
  health = () => ({ images: !!this.images(), video: !!this.video() });

  async image(
    prompt: string,
    ratio: string,
    contentId: string,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const maker = this.images();
    const { settings: s } = await this.config.state();
    if (!maker || !s.features.aiImages)
      throw new MediaRefused('AI pictures are not connected or switched off.');
    if (s.prices.imageUsd === null)
      throw new MediaRefused(
        'The price of an AI picture is not entered in the settings.',
      );
    const id = await this.config.reserve({
      kind: 'IMAGE',
      provider: maker.name,
      model: geminiImageModel(),
      units: 1,
      costMicroUsd: s.prices.imageUsd * 1e6,
      contentId,
    });
    try {
      const png = await sharp(
        await maker.make(`${prompt}\n${PICTURE_RULES}`, ratio, signal),
      )
        .png()
        .toBuffer();
      await this.config.settle(id, { ok: true });
      return png;
    } catch (e) {
      await this.config.settle(id, {
        ok: false,
        error: e instanceof Error ? e.name : 'error',
        ...(e instanceof MediaRefused ? { costMicroUsd: 0, units: 0 } : {}),
      });
      this.logger.warn(
        `Picture failed: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`,
      );
      throw e;
    }
  }
  async clip(
    prompt: string,
    seconds: number,
    wide: boolean,
    contentId: string,
  ): Promise<Buffer> {
    const maker = this.video();
    const { settings: s } = await this.config.state();
    if (!maker || !s.features.premiumVideo)
      throw new MediaRefused('AI video is not connected or switched off.');
    if (s.prices.videoUsdPerSecond === null)
      throw new MediaRefused(
        'The price of AI video is not entered in the settings.',
      );
    const id = await this.config.reserve({
      kind: 'VIDEO',
      provider: 'google',
      units: seconds,
      costMicroUsd: s.prices.videoUsdPerSecond * seconds * 1e6,
      contentId,
    });
    try {
      const r = await maker.generate({
        prompt: `${prompt}\n${PICTURE_RULES}`,
        durationSeconds: seconds,
        aspectRatio: wide ? '16:9' : '9:16',
        resolution: '720p',
      });
      await this.config.settle(id, { ok: true });
      return r.video;
    } catch (e) {
      // A video may be charged even when the download failed, so the estimate stays.
      await this.config.settle(id, {
        ok: false,
        error: e instanceof Error ? e.name : 'error',
      });
      throw e instanceof VideoGenerationError ? new MediaRefused(e.message) : e;
    }
  }
}
