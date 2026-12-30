import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role, type AuthenticatedUser } from '@barbercue/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CHATGPT_SCOPE } from './chatgpt-config';
import { ChatGptMcpService } from './chatgpt-mcp.service';
import { ChatGptOAuthService, OAuthError } from './chatgpt-oauth.service';

const decisionSchema = z
  .object({ request: z.string().min(1).max(6000), approve: z.boolean() })
  .strict();

/** Called by ChatGPT. @Public() only means "no FastQue session": the MCP route checks its own token. */
@Controller('chatgpt')
@Public()
export class ChatGptConnectorController {
  constructor(
    private readonly oauth: ChatGptOAuthService,
    private readonly mcp: ChatGptMcpService,
  ) {}

  // The website serves these two at /.well-known/... (rewrites in apps/web/next.config.ts).
  @Get('metadata/authorization-server')
  authorizationServer() {
    return this.oauth.authorizationServerMetadata();
  }

  @Get('metadata/protected-resource')
  protectedResource() {
    return this.oauth.protectedResourceMetadata();
  }

  @Get('authorize')
  @Header('Cache-Control', 'no-store')
  authorize(@Query() query: Record<string, unknown>, @Res() res: Response) {
    return this.oauthReply(res, () => {
      res.redirect(302, this.oauth.authorize(query));
    });
  }

  @Post('token')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  token(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.oauthReply(res, async () => {
      res.json(await this.oauth.token(req.headers.authorization, body ?? {}));
    });
  }

  @Post('mcp')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  async message(
    @Req() req: Request,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const { origin } = this.oauth.config();
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const session = await this.oauth.authenticate(token);
    if (!session) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="${CHATGPT_SCOPE}"` +
          (token ? ', error="invalid_token"' : ''),
      );
      res.status(401).json({ error: 'invalid_token' });
      return;
    }
    const reply = await this.mcp.handle(session, body);
    if (reply) res.json(reply);
    else res.status(202).end();
  }

  /** No server-to-client stream: MCP clients expect 405 here. */
  @Get('mcp')
  stream(@Res() res: Response) {
    this.oauth.config();
    res.setHeader('Allow', 'POST');
    res.status(405).end();
  }

  private async oauthReply(res: Response, run: () => void | Promise<void>) {
    try {
      await run();
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      if (e.status === 401)
        res.setHeader('WWW-Authenticate', 'Basic realm="fastque"');
      res
        .status(e.status)
        .json({ error: e.error, error_description: e.description });
    }
  }
}

/** Called by the admin portal. */
@Controller('admin/chatgpt')
@Roles(Role.PLATFORM_ADMIN)
export class ChatGptAdminController {
  constructor(private readonly oauth: ChatGptOAuthService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async status() {
    return {
      serverUrl: this.oauth.config().resource,
      connections: await this.oauth.list(),
    };
  }

  @Post('decision')
  @HttpCode(200)
  async decide(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(decisionSchema))
    body: z.infer<typeof decisionSchema>,
  ) {
    return {
      redirectTo: await this.oauth.decide(user.id, body.request, body.approve),
    };
  }

  @Delete('connections/:id')
  @HttpCode(204)
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.oauth.disconnect(user.id, id);
  }
}
