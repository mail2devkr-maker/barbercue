import { Controller, Get, Module } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { LandingOffersController } from './landing-offers.controller';

// Read-only public lists for the homepage. Managing them (upload/edit) is admin-side
// and is intentionally NOT included here: it needs the owner's explicit approval.
@Controller('landing/videos')
class LandingMediaController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  list() {
    return this.prisma.landingVideo.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, url: true },
    });
  }
}

@Module({ controllers: [LandingMediaController, LandingOffersController] })
export class LandingMediaModule {}
