import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Controller('landing/offers')
export class LandingOffersController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  publicOffers() {
    return this.prisma.landingOffer.findMany({
      where: { published: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true, title: true, description: true },
    });
  }
}
