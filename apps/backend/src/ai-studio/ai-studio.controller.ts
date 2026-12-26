import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import {
  AI_STUDIO_PATHS as P,
  DASHBOARD_PATHS,
  Role,
  aiStudioCaptionSchema,
  createAiStudioMediaSchema,
  createAiStudioProjectSchema,
  createAiStudioRenderSchema,
  updateAiStudioBrandSchema,
  updateAiStudioMediaSchema,
  updateAiStudioProjectSchema,
  type AiStudioCaptionInput,
  type AuthenticatedUser,
  type CreateAiStudioMediaInput,
  type CreateAiStudioProjectInput,
  type CreateAiStudioRenderInput,
  type UpdateAiStudioBrandInput,
  type UpdateAiStudioMediaInput,
  type UpdateAiStudioProjectInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  AiStudioBrandService,
  LOGO_MAX_BYTES,
} from './ai-studio-brand.service';
import { AiStudioService } from './ai-studio.service';

const Id = (name: string) => Param(name, new ParseUUIDPipe());
const PROJECT = `${P.projects}/:projectId`;
const MEDIA = `${PROJECT}/${P.media}`;
/** The screen asks for progress every few seconds, and a file arrives in many pieces. */
const BUSY = { default: { limit: 240, ttl: 60_000 } };

/** The owner's studio. The service checks that the caller may manage this very shop. */
@Controller(
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/:salonId/${P.root}`,
)
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
@Throttle(BUSY)
export class AiStudioController {
  constructor(
    private readonly studio: AiStudioService,
    private readonly brands: AiStudioBrandService,
  ) {}

  @Get()
  overview(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
  ) {
    return this.studio.overview(u.id, salonId);
  }

  @Get(P.projects)
  async list(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.list(salonId);
  }

  @Post(P.projects)
  async create(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Body(new ZodValidationPipe(createAiStudioProjectSchema))
    body: CreateAiStudioProjectInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.create(u.id, salonId, body);
  }

  @Get(PROJECT)
  async get(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.get(salonId, id);
  }

  @Patch(PROJECT)
  async update(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Body(new ZodValidationPipe(updateAiStudioProjectSchema))
    body: UpdateAiStudioProjectInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.update(salonId, id, body);
  }

  @Delete(PROJECT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
  ) {
    await this.studio.open(u.id, salonId);
    await this.studio.remove(salonId, id);
  }

  @Post(`${PROJECT}/${P.duplicate}`)
  async duplicate(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.duplicate(u.id, salonId, id);
  }

  @Post(`${PROJECT}/${P.shared}`)
  @HttpCode(HttpStatus.NO_CONTENT)
  async shared(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
  ) {
    await this.studio.open(u.id, salonId);
    await this.studio.markShared(salonId, id);
  }

  @Post(`${PROJECT}/${P.captions}`)
  @HttpCode(HttpStatus.OK)
  async captions(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Body(new ZodValidationPipe(aiStudioCaptionSchema))
    body: AiStudioCaptionInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.captions(salonId, id, body);
  }

  @Post(MEDIA)
  async addMedia(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Body(new ZodValidationPipe(createAiStudioMediaSchema))
    body: CreateAiStudioMediaInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.addMedia(salonId, id, body);
  }

  /** The body is the raw piece of the file (application/octet-stream). */
  @Put(`${MEDIA}/:mediaId/${P.chunk}`)
  @Throttle({ default: { limit: 900, ttl: 60_000 } })
  async chunk(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Id('mediaId') mediaId: string,
    @Query('offset', ParseIntPipe) offset: number,
    @Req() req: Request,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.addChunk(salonId, id, mediaId, offset, req);
  }

  @Post(`${MEDIA}/:mediaId/${P.complete}`)
  @HttpCode(HttpStatus.OK)
  async complete(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Id('mediaId') mediaId: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.completeUpload(salonId, id, mediaId);
  }

  @Patch(`${MEDIA}/:mediaId`)
  async updateMedia(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Id('mediaId') mediaId: string,
    @Body(new ZodValidationPipe(updateAiStudioMediaSchema))
    body: UpdateAiStudioMediaInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.updateMedia(salonId, id, mediaId, body);
  }

  @Delete(`${MEDIA}/:mediaId`)
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMedia(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Id('mediaId') mediaId: string,
  ) {
    await this.studio.open(u.id, salonId);
    await this.studio.removeMedia(salonId, id, mediaId);
  }

  @Post(`${PROJECT}/${P.renders}`)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async render(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Body(new ZodValidationPipe(createAiStudioRenderSchema))
    body: CreateAiStudioRenderInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.render(u.id, salonId, id, body);
  }

  @Post(`${PROJECT}/${P.renders}/:renderId/${P.cancel}`)
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Id('projectId') id: string,
    @Id('renderId') renderId: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.studio.cancel(salonId, id, renderId);
  }

  @Patch(P.brand)
  async brand(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @Body(new ZodValidationPipe(updateAiStudioBrandSchema))
    body: UpdateAiStudioBrandInput,
  ) {
    await this.studio.open(u.id, salonId);
    return this.brands.update(salonId, body);
  }

  @Post(`${P.brand}/${P.logo}`)
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: LOGO_MAX_BYTES, files: 1 },
    }),
  )
  async logo(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    await this.studio.open(u.id, salonId);
    return this.brands.setLogo(salonId, file);
  }

  @Delete(`${P.brand}/${P.logo}`)
  async removeLogo(
    @CurrentUser() u: AuthenticatedUser,
    @Id('salonId') salonId: string,
  ) {
    await this.studio.open(u.id, salonId);
    return this.brands.removeLogo(salonId);
  }
}
