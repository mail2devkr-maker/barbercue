import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { createHash, timingSafeEqual } from 'crypto';
import { memoryStorage } from 'multer';
import { STYLE_ADVISOR_PATHS } from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { StyleAdvisorService } from './style-advisor.service';

const hash = (v: string) => createHash('sha256').update(v).digest();

/** The image computer proves itself with the token it already shares with the server for IRISH. */
function assertWorker(authorization: string | undefined): void {
  const token = process.env.LOCAL_VISION_MODEL_TOKEN?.trim();
  if (!token || !authorization || !timingSafeEqual(hash(authorization), hash(`Bearer ${token}`))) {
    throw new ForbiddenException();
  }
}

@Controller(`${STYLE_ADVISOR_PATHS.styleAdvisor}/worker`)
@Public()
@SkipThrottle()
export class StyleWorkerController {
  constructor(private readonly service: StyleAdvisorService) {}

  @Post('next')
  @HttpCode(200)
  next(@Headers('authorization') authorization?: string) {
    assertWorker(authorization);
    return this.service.nextJob();
  }

  @Post(':id/done')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  done(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    assertWorker(authorization);
    return this.service.finishJob(id, file);
  }

  @Post(':id/failed')
  @HttpCode(200)
  failed(@Headers('authorization') authorization: string | undefined, @Param('id') id: string, @Body() _body: unknown) {
    assertWorker(authorization);
    return this.service.failJob(id);
  }
}
