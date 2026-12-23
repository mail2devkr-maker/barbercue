import { Body, Controller, Delete, Get, NotFoundException, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  USER_AVATAR_MAX_BYTES,
  updateUserProfileSchema,
  type AuthenticatedUser,
  type UpdateUserProfileInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { UserProfileService } from './user-profile.service';

// One byte over the limit reaches the service, which answers with a friendly 400 instead of multer's 413.
const upload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: USER_AVATAR_MAX_BYTES + 1, files: 1, fields: 2 },
});

/** No @Roles: any signed-in account (customer, owner, staff) manages ONLY its own profile (user id from the token). */
@Controller('users/me/profile')
export class UserProfileController {
  constructor(private readonly profile: UserProfileService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser) {
    return this.profile.get(user.id);
  }

  @Put()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateUserProfileSchema)) body: UpdateUserProfileInput,
  ) {
    return this.profile.update(user.id, body);
  }

  @Post('avatar')
  @UseInterceptors(upload)
  setAvatar(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.profile.setAvatar(user.id, file);
  }

  @Get('avatar')
  async avatar(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const a = await this.profile.getAvatar(user.id);
    if (!a) throw new NotFoundException();
    res.set({ 'Content-Type': a.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(a.body);
  }

  @Delete('avatar')
  removeAvatar(@CurrentUser() user: AuthenticatedUser) {
    return this.profile.removeAvatar(user.id);
  }
}
