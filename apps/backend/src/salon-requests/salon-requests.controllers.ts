import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  ADMIN_PATHS,
  Role,
  SALON_INFO_PATH,
  SALON_LISTING_STATUSES,
  salonCheckSchema,
  salonListingsQuerySchema,
  salonRemovalSchema,
  salonRequestCallSchema,
  salonRequestCreateSchema,
  type AuthenticatedUser,
  type SalonCheckInput,
  type SalonListingsQuery,
  type SalonRequestCallInput,
  type SalonRequestCreateInput,
  SALON_OWN_PHOTO_SOURCES,
  SALON_PHOTO_UPLOAD,
  type SalonOwnPhotoSource,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SalonRequestsService } from './salon-requests.service';
import { SrGooglePhotosService } from './sr-google-photos.service';
import { SrHooterService } from './sr-hooter.service';
import { SrIndiaService } from './sr-india.service';
import { SrInfoService } from './sr-info.service';
import { SrPhotosService } from './sr-photos.service';
import {
  SalonDeskGuard,
  SalonDeskOnGuard,
  SalonInfoGuard,
  SalonRequestsPublicGuard,
  seesAllIndia,
  type DeskRequest,
} from './sr-support';

const pipe = (s: z.ZodTypeAny) => new ZodValidationPipe(s);
const uuid = new ParseUUIDPipe();
const hooterName = z
  .object({ name: z.string().trim().min(2).max(60) })
  .strict();
const photoSource = z
  .object({
    source: z.enum(
      Object.keys(SALON_OWN_PHOTO_SOURCES) as [
        SalonOwnPhotoSource,
        ...SalonOwnPhotoSource[],
      ],
    ),
  })
  .strict();
// One byte over the limit reaches the service, which answers in plain words.
const photoFile = FileInterceptor('photo', {
  storage: memoryStorage(),
  limits: { fileSize: SALON_PHOTO_UPLOAD.maxBytes + 1, files: 1, fields: 2 },
});
const checksQuery = z
  .object({
    status: z.enum(SALON_LISTING_STATUSES).default('TO_CHECK'),
    city: z.string().trim().max(80).optional(),
    locality: z.string().trim().max(120).optional(),
    name: z.string().trim().max(120).optional(),
    /** "1": only salons with a real photo. */
    photos: z.enum(['1']).optional(),
    /** "0": only salons that got no WhatsApp message yet. */
    whatsapp: z.enum(['0']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
  })
  .strict();

const indiaQuery = z
  .object({
    state: z.string().trim().max(40).optional(),
    city: z.string().trim().max(80).optional(),
    /** Part of the address, or a PIN code. */
    area: z.string().trim().max(120).optional(),
    name: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(20_000).default(1),
  })
  .strict();

/** Information pages for people who come from Google. */
@Controller(SALON_INFO_PATH)
@UseGuards(SalonInfoGuard)
export class SalonInfoController {
  constructor(private readonly info: SrInfoService) {}

  @Public()
  @Get()
  list() {
    return this.info.list();
  }

  @Public()
  @Get(':slug')
  page(@Param('slug') slug: string) {
    return this.info.page(slug);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @Post(':slug/remove')
  @HttpCode(HttpStatus.OK)
  remove(
    @Param('slug') slug: string,
    @Body(pipe(salonRemovalSchema)) b: { reason: string | null },
  ) {
    return this.info.askRemoval(slug, b.reason);
  }
}

/** Customers: salons that have not joined, and the customer's own requests. */
@Controller('salon-requests')
@UseGuards(SalonRequestsPublicGuard)
export class SalonRequestsController {
  constructor(
    private readonly requests: SalonRequestsService,
    private readonly google: SrGooglePhotosService,
  ) {}

  @Public()
  @Get('salons')
  listings(@Query(pipe(salonListingsQuerySchema)) q: SalonListingsQuery) {
    return this.requests.listings(q);
  }

  @Public()
  @Get('cities')
  cities() {
    return this.requests.cities();
  }

  @Public()
  @Get('salons/:id')
  listing(@Param('id', uuid) id: string) {
    return this.requests.listing(id);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('salons/:id/photos')
  @Header('Cache-Control', 'no-store')
  photos(@Param('id', uuid) id: string, @Query('more') more?: string) {
    return this.google.photos(id, more === '1');
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @Post('salons/:id/remove')
  @HttpCode(HttpStatus.OK)
  remove(
    @Param('id', uuid) id: string,
    @Body(pipe(salonRemovalSchema)) b: { reason: string | null },
  ) {
    return this.requests.askRemoval(id, b.reason);
  }

  @Get()
  @Roles(Role.CUSTOMER)
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentUser() u: AuthenticatedUser) {
    return this.requests.mine(u.id);
  }

  @Post()
  @Roles(Role.CUSTOMER)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(
    @CurrentUser() u: AuthenticatedUser,
    @Body(pipe(salonRequestCreateSchema)) b: SalonRequestCreateInput,
  ) {
    return this.requests.create(u.id, b);
  }

  @Get(':id/alternatives')
  @Roles(Role.CUSTOMER)
  @Header('Cache-Control', 'private, no-store')
  alternatives(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
  ) {
    return this.requests.alternatives(u.id, id);
  }

  @Post(':id/accept')
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.requests.acceptOtherTime(u.id, id);
  }

  @Post(':id/cancel')
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.requests.cancel(u.id, id);
  }
}

/** The team's calling screen. It dials nobody: a person calls from their own phone. */
@Controller(`${ADMIN_PATHS.admin}/salon-desk`)
@Roles(
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
)
@UseGuards(SalonDeskGuard)
export class SalonDeskController {
  constructor(
    private readonly requests: SalonRequestsService,
    private readonly hooter: SrHooterService,
    private readonly ownPhotos: SrPhotosService,
    private readonly india: SrIndiaService,
  ) {}

  /** The all-India list is for admins and co-founders only (owner's decision, 30 Dec 2026). */
  @Get('india')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Header('Cache-Control', 'private, no-store')
  indiaList(@Query(pipe(indiaQuery)) q: z.infer<typeof indiaQuery>) {
    return this.india.list(q);
  }

  @Get('india/states')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Header('Cache-Control', 'private, no-store')
  indiaStates() {
    return this.india.states();
  }

  @Post('salons/:prospectId/photos')
  @UseInterceptors(photoFile)
  async addPhoto(
    @Req() req: DeskRequest,
    @Param('prospectId', uuid) id: string,
    @Body(pipe(photoSource)) b: { source: SalonOwnPhotoSource },
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    await this.india.open(id, seesAllIndia(req));
    return this.ownPhotos.add(id, b.source, file, req.deskActor!.userId);
  }

  @Delete('photos/:id')
  removePhoto(@Param('id', uuid) id: string) {
    return this.ownPhotos.remove(id);
  }

  @Get('hooters')
  @Header('Cache-Control', 'private, no-store')
  hooters() {
    return this.hooter.list();
  }

  @Post('hooters')
  @Header('Cache-Control', 'private, no-store')
  addHooter(
    @Req() req: DeskRequest,
    @Body(pipe(hooterName)) b: { name: string },
  ) {
    return this.hooter.add(req.deskActor!.userId, b.name);
  }

  @Delete('hooters/:id')
  removeHooter(@Param('id', uuid) id: string) {
    return this.hooter.remove(id);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  desk(@Req() req: DeskRequest) {
    return this.requests.desk(req.deskActor!.manage, seesAllIndia(req));
  }

  @Get('salons')
  @Header('Cache-Control', 'private, no-store')
  checks(
    @Req() req: DeskRequest,
    @Query(pipe(checksQuery)) q: z.infer<typeof checksQuery>,
  ) {
    return this.requests.checks(q.status, q, seesAllIndia(req));
  }

  @Post('salons/:prospectId/check')
  @HttpCode(HttpStatus.OK)
  async check(
    @Req() req: DeskRequest,
    @Param('prospectId', uuid) id: string,
    @Body(pipe(salonCheckSchema)) b: SalonCheckInput,
  ) {
    await this.india.open(id, seesAllIndia(req));
    return this.requests.recordCheck(id, b, req.deskActor!.userId);
  }

  @Post('salons/:prospectId/whatsapp')
  @HttpCode(HttpStatus.OK)
  async whatsapp(
    @Req() req: DeskRequest,
    @Param('prospectId', uuid) id: string,
  ) {
    await this.india.open(id, seesAllIndia(req));
    return this.requests.recordWhatsApp(id, req.deskActor!.userId);
  }

  @Post('requests/:id/call')
  @HttpCode(HttpStatus.OK)
  call(
    @Req() req: DeskRequest,
    @Param('id', uuid) id: string,
    @Body(pipe(salonRequestCallSchema)) b: SalonRequestCallInput,
  ) {
    return this.requests.recordCall(id, b, req.deskActor!.userId);
  }

  @Post('requests/:id/told')
  @HttpCode(HttpStatus.OK)
  told(@Param('id', uuid) id: string) {
    return this.requests.salonTold(id);
  }
}

/** The hooter on the callers' laptops. Each laptop signs in with its own code, in the header. */
@Controller('salon-hooter')
@Public()
@Throttle({ default: { limit: 300, ttl: 60_000 } })
@UseGuards(SalonDeskOnGuard)
export class SalonHooterController {
  constructor(private readonly hooter: SrHooterService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  state(@Headers('x-hooter-code') code = '') {
    return this.hooter.state(code);
  }

  @Post(':id/take')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  take(
    @Headers('x-hooter-code') code = '',
    @Param('id', uuid) id: string,
  ) {
    return this.hooter.take(code, id);
  }

  @Post(':id/give-back')
  @HttpCode(HttpStatus.OK)
  giveBack(
    @Headers('x-hooter-code') code = '',
    @Param('id', uuid) id: string,
  ) {
    return this.hooter.giveBack(code, id);
  }
}
