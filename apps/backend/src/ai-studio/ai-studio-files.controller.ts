import {
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AI_STUDIO_PATHS } from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { AppException } from '../common/exceptions/app.exception';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { byteRange, readFileToken } from './file-token';

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  jpg: 'image/jpeg',
  png: 'image/png',
};

/** Private studio files, opened with a signed link that expires (see file-token.ts). */
@Controller(AI_STUDIO_PATHS.files)
export class AiStudioFilesController {
  constructor(private readonly storage: PrivateObjectStorageService) {}

  @Public()
  @Get(':token')
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  async file(
    @Param('token') token: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const link = readFileToken(token);
    const bytes = link && (await this.storage.get(link.key));
    if (!bytes)
      throw new AppException(
        'AI_STUDIO_FILE_NOT_FOUND',
        'This link has expired. Please open the project again.',
        HttpStatus.NOT_FOUND,
      );
    res.setHeader(
      'Content-Type',
      TYPES[link.key.split('.').pop() ?? ''] ?? 'application/octet-stream',
    );
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (link.downloadName)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${link.downloadName.replace(/[^\w.-]/g, '')}"`,
      );
    const part = byteRange(range, bytes.length);
    if (part === 'INVALID') {
      res
        .status(416)
        .setHeader('Content-Range', `bytes */${bytes.length}`)
        .end();
      return;
    }
    if (part)
      res
        .status(206)
        .setHeader(
          'Content-Range',
          `bytes ${part.start}-${part.end}/${bytes.length}`,
        );
    const body = part ? bytes.subarray(part.start, part.end + 1) : bytes;
    res.setHeader('Content-Length', body.length);
    res.end(body);
  }
}
