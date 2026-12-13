import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  DASHBOARD_PATHS,
  Role,
  STYLE_ADVISOR_PATHS,
  STYLE_LOOK_LIMITS,
  STYLE_LOOK_PATHS,
  type AuthenticatedUser,
  type StyleLookDto,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { StyleLooksService } from './style-looks.service';

const L = STYLE_LOOK_PATHS;
const uuid = new ParseUUIDPipe({ version: '4' });

function sendImage(res: Response, image: { body: Buffer; type: string }): StreamableFile {
  res.setHeader('Content-Type', image.type);
  res.setHeader('Content-Length', String(image.body.length));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  return new StreamableFile(image.body);
}

/** AI Style Gallery, the customer's side: style-advisor/looks. */
@Controller(STYLE_ADVISOR_PATHS.styleAdvisor)
@Roles(Role.CUSTOMER)
export class StyleLooksController {
  constructor(private readonly looks: StyleLooksService) {}

  @Get(L.looks)
  async list(@CurrentUser() user: AuthenticatedUser): Promise<{ looks: StyleLookDto[] }> {
    return { looks: await this.looks.list(user.id) };
  }

  @Post(L.looks)
  @Throttle({ default: { limit: 20, ttl: 600_000 } })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: STYLE_LOOK_LIMITS.maxBytes, files: 1 },
    }),
  )
  add(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('label') label: unknown,
  ): Promise<StyleLookDto> {
    return this.looks.add(user.id, file, label);
  }

  @Get(`${L.looks}/:id/${L.image}`)
  async image(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return sendImage(res, await this.looks.image(user.id, id));
  }

  @Put(`${L.looks}/:id/${L.useNext}`)
  useNext(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.looks.setUseNext(user.id, id, true);
  }

  @Delete(`${L.looks}/:id/${L.useNext}`)
  clearUseNext(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.looks.setUseNext(user.id, id, false);
  }

  @Delete(`${L.looks}/:id`)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.looks.remove(user.id, id);
  }
}

/**
 * The salon's side: staff and owners of the salon the customer attached the look to. No platform
 * admin or co-founder route: a customer's face picture is shared with the salon they visit only.
 */
@Controller(DASHBOARD_PATHS.dashboard)
@Roles(Role.SALON_STAFF, Role.SALON_OWNER)
export class SalonStyleLooksController {
  constructor(private readonly looks: StyleLooksService) {}

  @Get(`${DASHBOARD_PATHS.salons}/:salonId/${L.salonLooks}/:id/${L.image}`)
  async image(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId', uuid) salonId: string,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return sendImage(res, await this.looks.salonImage(user.id, salonId, id));
  }
}
