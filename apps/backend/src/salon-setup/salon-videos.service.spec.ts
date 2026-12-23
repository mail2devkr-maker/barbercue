import { SALON_VIDEO_UPLOAD } from '@barbercue/shared';
import { mp4 } from '../../test/helpers/video-fixtures';
import { SalonVideosService } from './salon-videos.service';

const row = {
  id: 'v1',
  salonId: 'salon-1',
  url: 'https://cdn.test/v.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 10,
  createdAt: new Date('2026-12-23T00:00:00Z'),
};
const used = (count: number, sizeBytes: number | null = null) => ({
  _count: count,
  _sum: { sizeBytes },
});
const file = (buffer: Buffer, originalname = 'tour.mp4') =>
  ({
    buffer,
    size: buffer.length,
    originalname,
    mimetype: 'video/mp4',
  }) as Express.Multer.File;

describe('SalonVideosService', () => {
  const build = () => {
    const prisma = {
      salonVideo: {
        findMany: jest.fn().mockResolvedValue([row]),
        findFirst: jest.fn().mockResolvedValue(row),
        aggregate: jest.fn().mockResolvedValue(used(0)),
        create: jest.fn().mockResolvedValue(row),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditLog: { create: jest.fn() },
      $executeRaw: jest.fn(),
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) =>
        fn(prisma),
      ),
    };
    const access = {
      assertOwnerOrAdminAccess: jest.fn().mockResolvedValue('OWNER'),
    };
    const storage = {
      isConfigured: true,
      putPublicObject: jest.fn().mockResolvedValue(row.url),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    };
    const service = new SalonVideosService(
      prisma as never,
      access as never,
      storage as never,
    );
    return { prisma, access, storage, service };
  };

  it('stores a video under the shop with the detected type', async () => {
    const { service, storage, prisma } = build();
    await expect(
      service.upload('u', 'salon-1', file(mp4())),
    ).resolves.toMatchObject({ id: 'v1' });
    expect(storage.putPublicObject).toHaveBeenCalledWith(
      expect.stringMatching(/^salons\/salon-1\/videos\/[0-9a-f-]+\.mp4$/),
      expect.any(Buffer),
      'video/mp4',
    );
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('refuses a fourth video before storing anything', async () => {
    const { service, storage, prisma } = build();
    prisma.salonVideo.aggregate.mockResolvedValue(used(3, 30));
    await expect(
      service.upload('u', 'salon-1', file(mp4())),
    ).rejects.toMatchObject({ code: 'VIDEO_LIMIT_REACHED' });
    expect(storage.putPublicObject).not.toHaveBeenCalled();
  });

  it('removes the stored file when another upload took the last place meanwhile', async () => {
    const { service, storage, prisma } = build();
    prisma.salonVideo.aggregate
      .mockResolvedValueOnce(used(2, 20))
      .mockResolvedValueOnce(used(2, 20))
      .mockResolvedValueOnce(used(3, 30));
    await expect(
      service.upload('u', 'salon-1', file(mp4())),
    ).rejects.toMatchObject({ code: 'VIDEO_LIMIT_REACHED' });
    expect(prisma.salonVideo.create).not.toHaveBeenCalled();
    expect(storage.deleteObject).toHaveBeenCalledWith(row.url);
  });

  it('counts the size of all videos together, up to exactly 3 MB', async () => {
    const { service, storage, prisma } = build();
    const video = mp4();
    const free = SALON_VIDEO_UPLOAD.maxTotalBytes - video.length;
    prisma.salonVideo.aggregate.mockResolvedValue(used(1, free + 1));
    await expect(
      service.upload('u', 'salon-1', file(video)),
    ).rejects.toMatchObject({ code: 'VIDEO_TOTAL_SIZE_REACHED' });
    expect(storage.putPublicObject).not.toHaveBeenCalled();
    prisma.salonVideo.aggregate.mockResolvedValue(used(1, free));
    await expect(
      service.upload('u', 'salon-1', file(video)),
    ).resolves.toMatchObject({ id: 'v1' });
  });

  it.each([
    ['no file', undefined, 'VIDEO_FILE_REQUIRED'],
    [
      'a renamed text file',
      file(Buffer.from('not a video at all, sorry')),
      'VIDEO_UNSUPPORTED_TYPE',
    ],
    [
      'a real video with a wrong extension',
      file(mp4(), 'tour.exe'),
      'VIDEO_UNSUPPORTED_TYPE',
    ],
    [
      'a file over the limit',
      file(Buffer.alloc(SALON_VIDEO_UPLOAD.maxTotalBytes + 1)),
      'VIDEO_TOO_LARGE',
    ],
  ])('refuses %s', async (_name, upload, code) => {
    const { service, storage } = build();
    await expect(service.upload('u', 'salon-1', upload)).rejects.toMatchObject({
      code,
    });
    expect(storage.putPublicObject).not.toHaveBeenCalled();
  });

  it('does nothing for someone without access to the shop', async () => {
    const { service, access, storage, prisma } = build();
    access.assertOwnerOrAdminAccess.mockRejectedValue(new Error('denied'));
    await expect(service.list('x', 'salon-1')).rejects.toThrow('denied');
    await expect(service.upload('x', 'salon-1', file(mp4()))).rejects.toThrow(
      'denied',
    );
    await expect(service.remove('x', 'salon-1', 'v1')).rejects.toThrow(
      'denied',
    );
    expect(storage.putPublicObject).not.toHaveBeenCalled();
    expect(prisma.salonVideo.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes only within the shop, and removes the file', async () => {
    const { service, storage, prisma } = build();
    await service.remove('u', 'salon-1', 'v1');
    expect(prisma.salonVideo.deleteMany).toHaveBeenCalledWith({
      where: { id: 'v1', salonId: 'salon-1' },
    });
    expect(storage.deleteObject).toHaveBeenCalledWith(row.url);
    prisma.salonVideo.findFirst.mockResolvedValue(null);
    await expect(service.remove('u', 'salon-1', 'other')).rejects.toMatchObject(
      { code: 'VIDEO_NOT_FOUND' },
    );
  });

  it('audits admin changes', async () => {
    const { service, access, prisma } = build();
    access.assertOwnerOrAdminAccess.mockResolvedValue('PLATFORM_ADMIN');
    await service.upload('admin', 'salon-1', file(mp4()));
    await service.remove('admin', 'salon-1', 'v1');
    const actions = prisma.auditLog.create.mock.calls.map(
      ([arg]: [{ data: { action: string } }]) => arg.data.action,
    );
    expect(actions).toEqual([
      'ADMIN_SALON_VIDEO_ADDED',
      'ADMIN_SALON_VIDEO_REMOVED',
    ]);
  });

  it('words a missing storage setup for videos, not photos', async () => {
    const { service, storage } = build();
    storage.isConfigured = false;
    await expect(
      service.upload('u', 'salon-1', file(mp4())),
    ).rejects.toMatchObject({
      code: 'OBJECT_STORAGE_NOT_CONFIGURED',
      message: expect.stringContaining('Video uploads'),
    });
  });
});
