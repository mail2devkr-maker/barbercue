import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  DASHBOARD_PATHS,
  Role,
  SALON_VIDEO_UPLOAD,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { SalonVideosService } from './salon-videos.service';

/** Same roles as the photo routes; the service checks access to this particular shop. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${DASHBOARD_PATHS.videos}`,
)
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
export class SalonVideosController {
  constructor(private readonly videos: SalonVideosService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
  ) {
    return this.videos.list(user.id, salonId);
  }

  @Post()
  @UseInterceptors(
    FileInterceptor('video', {
      storage: memoryStorage(),
      limits: { fileSize: SALON_VIDEO_UPLOAD.maxTotalBytes, files: 1 },
    }),
  )
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.videos.upload(user.id, salonId, file);
  }

  @Delete(':videoId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('salonId') salonId: string,
    @Param('videoId') videoId: string,
  ) {
    return this.videos.remove(user.id, salonId, videoId);
  }
}
