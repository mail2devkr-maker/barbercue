import { HttpStatus, Injectable } from '@nestjs/common';
import {
  salesPlaybookSchema,
  type SalesLanguage,
  type SalesPlaybook,
  type SalesSegment,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { playbookProblems } from './engine/guard';
import { PLAYBOOK_SEED } from './engine/playbook-seed';
import { SHAPES, objectionScenarios } from './engine/scenarios';
import {
  evaluate,
  simContext,
  simulateOne,
  type Evaluation,
} from './engine/simulate';
import { SaConfigService } from './sa-config.service';
import { json, saFail, saNotFound } from './sa-support';

/**
 * Versions of the sales playbook: DRAFT, then APPROVED (after the practice test), then PUBLISHED. A
 * published version is never edited; going back means publishing an older one again. Nothing here is
 * ever changed by the AI itself.
 */
@Injectable()
export class SaPlaybookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
  ) {}

  /** The starting library becomes version 1, as a draft a person has to read and release. */
  async ensure() {
    if (await this.prisma.saPlaybook.findFirst({ select: { id: true } }))
      return;
    await this.prisma.saPlaybook.createMany({
      data: [
        { version: 1, note: 'Starting playbook', content: json(PLAYBOOK_SEED) },
      ],
      skipDuplicates: true,
    });
  }

  async list() {
    await this.ensure();
    return this.prisma.saPlaybook.findMany({
      orderBy: { version: 'desc' },
      take: 50,
      select: {
        id: true,
        version: true,
        status: true,
        note: true,
        evaluation: true,
        createdByUserId: true,
        approvedByUserId: true,
        approvedAt: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }
  async get(id: string) {
    const row = await this.prisma.saPlaybook.findUnique({ where: { id } });
    if (!row) throw saNotFound('Playbook');
    return { ...row, problems: playbookProblems(this.parse(row.content)) };
  }
  private parse(v: unknown): SalesPlaybook {
    const p = salesPlaybookSchema.safeParse(v);
    if (!p.success) {
      const i = p.error.issues[0];
      throw saFail(
        'PLAYBOOK',
        `Playbook: ${i.path.join('.')}: ${i.message}`,
        HttpStatus.BAD_REQUEST,
        { path: i.path },
      );
    }
    return p.data;
  }

  async draft(fromId: string | null, note: string, actorUserId: string) {
    await this.ensure();
    const from = fromId
      ? await this.prisma.saPlaybook.findUnique({ where: { id: fromId } })
      : await this.prisma.saPlaybook.findFirst({
          orderBy: { version: 'desc' },
        });
    if (!from) throw saNotFound('Playbook');
    for (let tries = 0; ; tries++) {
      const last = await this.prisma.saPlaybook.aggregate({
        _max: { version: true },
      });
      try {
        const row = await this.prisma.saPlaybook.create({
          data: {
            version: (last._max.version ?? 0) + 1,
            note,
            content: json(from.content),
            createdByUserId: actorUserId,
          },
        });
        await this.config.event(
          'PLAYBOOK',
          `Version ${row.version} started from version ${from.version}`,
          { actorUserId },
        );
        return row;
      } catch (e) {
        if (tries >= 3 || (e as { code?: string }).code !== 'P2002') throw e;
      }
    }
  }
  async save(id: string, content: unknown, actorUserId: string) {
    const pb = this.parse(content);
    // A changed text has to pass the test again.
    const r = await this.prisma.saPlaybook.updateMany({
      where: { id, status: 'DRAFT' },
      data: { content: json(pb), evaluation: undefined },
    });
    if (!r.count)
      throw saFail(
        'PLAYBOOK_LOCKED',
        'Only a draft can be edited. Make a new draft from this version.',
        HttpStatus.CONFLICT,
      );
    await this.prisma
      .$executeRaw`UPDATE "sa_playbooks" SET "evaluation" = NULL WHERE "id" = ${id}::uuid AND "status" = 'DRAFT'`;
    await this.config.event('PLAYBOOK', 'Draft saved', {
      actorUserId,
      data: { id },
    });
    return this.get(id);
  }

  private async context() {
    return simContext(
      new Date(),
      await this.config.plans(),
      this.config.trialDays,
    );
  }
  async test(id: string, actorUserId: string): Promise<Evaluation> {
    const row = await this.get(id);
    const result = await evaluate(
      this.parse(row.content),
      await this.context(),
    );
    await this.prisma.saPlaybook.update({
      where: { id },
      data: { evaluation: json(result) },
    });
    await this.config.event(
      'PLAYBOOK_TEST',
      `Version ${row.version}: ${result.passed} of ${result.conversations} practice conversations passed`,
      { actorUserId },
    );
    return result;
  }
  async approve(id: string, actorUserId: string) {
    const row = await this.get(id);
    if (row.problems.length)
      throw saFail(
        'PLAYBOOK_PROBLEMS',
        row.problems.slice(0, 5).join('; '),
        HttpStatus.CONFLICT,
        { problems: row.problems },
      );
    if ((row.evaluation as unknown as Evaluation | null)?.passedGate !== true)
      throw saFail(
        'PLAYBOOK_TEST',
        'Run the practice test first. It has to pass.',
        HttpStatus.CONFLICT,
      );
    const r = await this.prisma.saPlaybook.updateMany({
      where: { id, status: 'DRAFT' },
      data: {
        status: 'APPROVED',
        approvedByUserId: actorUserId,
        approvedAt: new Date(),
      },
    });
    if (!r.count)
      throw saFail(
        'PLAYBOOK_LOCKED',
        'Only a draft can be approved.',
        HttpStatus.CONFLICT,
      );
    await this.config.event('PLAYBOOK', `Version ${row.version} approved`, {
      actorUserId,
    });
    return this.get(id);
  }
  async publish(id: string, actorUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.saPlaybook.findUnique({ where: { id } });
      if (!row) throw saNotFound('Playbook');
      if (!['APPROVED', 'ARCHIVED'].includes(row.status) || !row.approvedAt)
        throw saFail(
          'PLAYBOOK_NOT_APPROVED',
          'Approve this version first.',
          HttpStatus.CONFLICT,
        );
      await tx.saPlaybook.updateMany({
        where: { status: 'PUBLISHED' },
        data: { status: 'ARCHIVED' },
      });
      await tx.saPlaybook.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      });
      await this.config.event('PLAYBOOK', `Version ${row.version} published`, {
        actorUserId,
        tx,
      });
    });
    return this.get(id);
  }

  /** One practice conversation to read, from any scenario. */
  async practice(
    id: string,
    scenario: string,
    segment: SalesSegment,
    language: SalesLanguage,
  ) {
    const pb = this.parse((await this.get(id)).content);
    const sc = [...SHAPES, ...objectionScenarios(pb)].find(
      (s) => s.id === scenario,
    );
    if (!sc) throw saNotFound('Scenario');
    return simulateOne(sc, segment, language, pb, await this.context());
  }
  async scenarios(id: string) {
    const pb = this.parse((await this.get(id)).content);
    return [...SHAPES, ...objectionScenarios(pb)].map((s) => ({
      id: s.id,
      title: s.title,
      expect: s.expect,
    }));
  }
}
