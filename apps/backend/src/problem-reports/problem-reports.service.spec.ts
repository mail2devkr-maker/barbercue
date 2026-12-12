import { PROBLEM_REPORT_AUTO_REPLY } from '@barbercue/shared';
import { ProblemReportsService } from './problem-reports.service';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const file = (buffer: Buffer, size = buffer.length) => ({ buffer, size }) as Express.Multer.File;

function row(over: Record<string, unknown> = {}) {
  const now = new Date('2026-12-01T10:00:00Z');
  return {
    id: 'r1', number: 7, reporterUserId: 'u1', priority: 'GENERAL', status: 'NEW', category: null,
    description: 'Booking button does nothing', pageUrl: '/book/x', platform: 'web', appVersion: null,
    userAgent: null, internalNote: 'secret', fixReference: null, resolvedAt: null, createdAt: now, updatedAt: now,
    images: [], messages: [], ...over,
  };
}

function setup() {
  const prisma = {
    userRole: { findFirst: jest.fn().mockResolvedValue(null) },
    problemReport: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve(row({ priority: data.priority }))),
      findFirst: jest.fn().mockResolvedValue(row()),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(row()),
      update: jest.fn().mockResolvedValue(row()),
    },
    problemReportMessage: { create: jest.fn().mockResolvedValue({}) },
    problemReportImage: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn().mockResolvedValue({}) },
    user: { findUnique: jest.fn().mockResolvedValue({ email: 'a@x.test', phone: null, roles: [] }) },
  };
  const storage = { put: jest.fn().mockResolvedValue(undefined), get: jest.fn(), delete: jest.fn().mockResolvedValue(undefined) };
  const svc = new ProblemReportsService(prisma as never, storage as never);
  return { prisma, storage, svc };
}

describe('ProblemReportsService', () => {
  it('marks a co-founder / platform-admin report as CO_FOUNDER priority from stored roles', async () => {
    const { prisma, svc } = setup();
    prisma.userRole.findFirst.mockResolvedValue({ userId: 'u1' });
    const dto = await svc.create('u1', { description: 'Owner app crashes on save' }, [], 'UA');
    expect(dto.priority).toBe('CO_FOUNDER');
    expect(prisma.userRole.findFirst.mock.calls[0][0].where.role.in).toEqual(['PLATFORM_ADMIN', 'CO_FOUNDER']);
  });

  it('everyone else is GENERAL, screenshots go to private storage, and the reporter never sees the team note', async () => {
    const { prisma, storage, svc } = setup();
    const dto = await svc.create('u1', { description: 'Search shows nothing' }, [file(PNG)], 'UA');
    expect(dto.priority).toBe('GENERAL');
    expect(storage.put).toHaveBeenCalledWith(expect.stringMatching(/^problem-reports\//), PNG, 'image/png');
    expect(prisma.problemReport.create.mock.calls[0][0].data.images.create).toHaveLength(1);
    expect(dto).not.toHaveProperty('internalNote');
  });

  it('answers a new report at once, in English, without an owner or approval mention', async () => {
    const { prisma, svc } = setup();
    await svc.create('u1', { description: 'Meri booking nahi dikh rahi' }, [], 'UA');
    expect(prisma.problemReport.create.mock.calls[0][0].data.messages).toEqual({
      create: { fromFastQue: true, body: PROBLEM_REPORT_AUTO_REPLY },
    });
    expect(PROBLEM_REPORT_AUTO_REPLY).toBe('Thank you for reporting this. We will fix the issue and let you know here.');
  });

  it('rejects non-images, oversize files, more than 3 screenshots and more than 10 reports a day', async () => {
    const { prisma, storage, svc } = setup();
    await expect(svc.create('u1', { description: 'x'.repeat(12) }, [file(Buffer.from('not an image'))], undefined)).rejects.toMatchObject({ code: 'PROBLEM_REPORT_IMAGE_TYPE' });
    await expect(svc.create('u1', { description: 'x'.repeat(12) }, [file(PNG, 6 * 1024 * 1024)], undefined)).rejects.toMatchObject({ code: 'PROBLEM_REPORT_IMAGE_TOO_LARGE' });
    await expect(svc.create('u1', { description: 'x'.repeat(12) }, [file(PNG), file(PNG), file(PNG), file(PNG)], undefined)).rejects.toMatchObject({ code: 'PROBLEM_REPORT_TOO_MANY_IMAGES' });
    prisma.problemReport.count.mockResolvedValue(10);
    await expect(svc.create('u1', { description: 'x'.repeat(12) }, [], undefined)).rejects.toMatchObject({ code: 'PROBLEM_REPORT_DAILY_LIMIT' });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('removes uploaded screenshots when saving the report fails', async () => {
    const { prisma, storage, svc } = setup();
    prisma.problemReport.create.mockRejectedValue(new Error('db down'));
    await expect(svc.create('u1', { description: 'x'.repeat(12) }, [file(PNG)], undefined)).rejects.toThrow('db down');
    expect(storage.delete).toHaveBeenCalledTimes(1);
  });

  it('a reporter only reaches their own report, and replying re-opens a fixed one', async () => {
    const { prisma, svc } = setup();
    prisma.problemReport.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getMine('u2', 'r1')).rejects.toMatchObject({ code: 'PROBLEM_REPORT_NOT_FOUND' });
    expect(prisma.problemReport.findFirst.mock.calls[0][0].where).toEqual({ id: 'r1', reporterUserId: 'u2' });

    prisma.problemReport.findFirst.mockResolvedValue(row({ status: 'FIXED' }));
    await svc.replyAsReporter('u1', 'r1', 'Still broken');
    expect(prisma.problemReportMessage.create).toHaveBeenCalledWith({ data: { reportId: 'r1', authorUserId: 'u1', fromFastQue: false, body: 'Still broken' } });
    expect(prisma.problemReport.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { status: 'IN_REVIEW', resolvedAt: null } });
  });

  // Issue DropBox #5: the app attaches screenshots one per request after creating the report.
  it('a reporter adds one screenshot at a time to their own report, up to 3', async () => {
    const { prisma, storage, svc } = setup();
    await svc.addImageAsReporter('u1', 'r1', file(PNG));
    expect(prisma.problemReport.findFirst.mock.calls[0][0].where).toEqual({ id: 'r1', reporterUserId: 'u1' });
    expect(storage.put).toHaveBeenCalledWith(expect.stringMatching(/^problem-reports\//), PNG, 'image/png');
    expect(prisma.problemReportImage.create).toHaveBeenCalledWith({
      data: { reportId: 'r1', storageKey: expect.stringMatching(/^problem-reports\//), mimeType: 'image/png', sizeBytes: PNG.length },
    });

    prisma.problemReport.findFirst.mockResolvedValueOnce(null);
    await expect(svc.addImageAsReporter('u2', 'r1', file(PNG))).rejects.toMatchObject({ code: 'PROBLEM_REPORT_NOT_FOUND' });
    prisma.problemReport.findFirst.mockResolvedValueOnce(row({ images: [{}, {}, {}] }));
    await expect(svc.addImageAsReporter('u1', 'r1', file(PNG))).rejects.toMatchObject({ code: 'PROBLEM_REPORT_TOO_MANY_IMAGES' });
    await expect(svc.addImageAsReporter('u1', 'r1', file(Buffer.from('not an image')))).rejects.toMatchObject({ code: 'PROBLEM_REPORT_IMAGE_TYPE' });
    await expect(svc.addImageAsReporter('u1', 'r1', undefined)).rejects.toMatchObject({ code: 'PROBLEM_REPORT_IMAGE_MISSING' });
    expect(storage.put).toHaveBeenCalledTimes(1);
  });

  it('removes the uploaded screenshot when saving the image row fails', async () => {
    const { prisma, storage, svc } = setup();
    prisma.problemReportImage.create.mockRejectedValue(new Error('db down'));
    await expect(svc.addImageAsReporter('u1', 'r1', file(PNG))).rejects.toThrow('db down');
    expect(storage.delete).toHaveBeenCalledTimes(1);
  });

  it('admin reply is from FastQue, and closing statuses stamp resolvedAt', async () => {
    const { prisma, svc } = setup();
    await svc.adminReply('admin1', 'r1', 'FIXED');
    expect(prisma.problemReportMessage.create).toHaveBeenCalledWith({ data: { reportId: 'r1', authorUserId: 'admin1', fromFastQue: true, body: 'FIXED' } });
    await svc.adminUpdate('r1', { status: 'FIXED', fixReference: 'PR #600' });
    const calls = prisma.problemReport.update.mock.calls;
    const data = calls[calls.length - 1][0].data;
    expect(data.status).toBe('FIXED');
    expect(data.resolvedAt).toBeInstanceOf(Date);
    expect(data.fixReference).toBe('PR #600');
  });
});
