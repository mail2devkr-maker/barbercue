import { Idempotent } from '../common/decorators/idempotent.decorator';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  PROBLEM_REPORT_ADMIN_ROLES,
  PROBLEM_REPORT_IMAGE_MAX_BYTES,
  PROBLEM_REPORT_MAX_IMAGES,
  PROBLEM_REPORT_PATHS as P,
  problemReportAdminUpdateSchema,
  problemReportCreateSchema,
  problemReportListQuerySchema,
  problemReportMessageSchema,
  type AuthenticatedUser,
  type ProblemReportAdminUpdateInput,
  type ProblemReportCreateInput,
  type ProblemReportListQuery,
  type ProblemReportMessageInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ProblemReportsService } from './problem-reports.service';

const uuid = new ParseUUIDPipe({ version: '4' });
// One byte over the limit reaches the service, which answers with a friendly 400 instead of 413.
const upload = FilesInterceptor('images', PROBLEM_REPORT_MAX_IMAGES + 1, {
  storage: memoryStorage(),
  limits: { fileSize: PROBLEM_REPORT_IMAGE_MAX_BYTES + 1, files: PROBLEM_REPORT_MAX_IMAGES + 1, fields: 8 },
});
// One screenshot per request — the field name the app's native uploader sends.
const uploadOne = FileInterceptor('image', {
  storage: memoryStorage(),
  limits: { fileSize: PROBLEM_REPORT_IMAGE_MAX_BYTES + 1, files: 1, fields: 4 },
});

function sendImage(res: Response, f: { body: Buffer; mimeType: string }) {
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Length', String(f.body.length));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  return new StreamableFile(f.body);
}

/** Any signed-in person: report a problem, follow their own reports and reply on them. */
@Controller(P.root)
export class ProblemReportsController {
  constructor(private readonly reports: ProblemReportsService) {}

  @Post()
  @Idempotent({ optional: true })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(upload)
  create(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(problemReportCreateSchema)) b: ProblemReportCreateInput,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Headers('user-agent') ua: string | undefined,
  ) {
    return this.reports.create(u.id, b, files, ua);
  }

  @Get(P.mine)
  mine(@CurrentUser() u: AuthenticatedUser) {
    return this.reports.listMine(u.id);
  }

  @Get(`${P.mine}/:id`)
  one(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.reports.getMine(u.id, id);
  }

  @Post(`${P.mine}/:id/${P.messages}`)
  @Idempotent({ optional: true })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reply(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(problemReportMessageSchema)) b: ProblemReportMessageInput,
  ) {
    return this.reports.replyAsReporter(u.id, id, b.body);
  }

  @Post(`${P.mine}/:id/${P.images}`)
  @Idempotent({ optional: true })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(uploadOne)
  addImage(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.reports.addImageAsReporter(u.id, id, file);
  }

  @Get(`${P.images}/:imageId`)
  async image(
    @CurrentUser() u: AuthenticatedUser,
    @Param('imageId', uuid) imageId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendImage(res, await this.reports.imageForReporter(u.id, imageId));
  }
}

/** Admin → Problem reports. PLATFORM_ADMIN or CO_FOUNDER. */
@Controller(P.adminRoot)
@Roles(...PROBLEM_REPORT_ADMIN_ROLES)
export class ProblemReportsAdminController {
  constructor(private readonly reports: ProblemReportsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(problemReportListQuerySchema)) q: ProblemReportListQuery) {
    return this.reports.adminList(q);
  }

  @Get(':id')
  get(@Param('id', uuid) id: string) {
    return this.reports.adminGet(id);
  }

  @Patch(':id')
  update(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(problemReportAdminUpdateSchema)) b: ProblemReportAdminUpdateInput,
  ) {
    return this.reports.adminUpdate(id, b);
  }

  @Post(`:id/${P.messages}`)
  reply(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(problemReportMessageSchema)) b: ProblemReportMessageInput,
  ) {
    return this.reports.adminReply(u.id, id, b.body);
  }

  @Get(`${P.images}/:imageId`)
  async image(@Param('imageId', uuid) imageId: string, @Res({ passthrough: true }) res: Response) {
    return sendImage(res, await this.reports.imageForAdmin(imageId));
  }
}
