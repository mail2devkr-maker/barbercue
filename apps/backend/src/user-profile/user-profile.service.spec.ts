import { UserProfileService } from './user-profile.service';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

function make(profile: Record<string, unknown> | null = null) {
  const upsert = jest.fn().mockResolvedValue({});
  const update = jest.fn().mockResolvedValue({});
  const findUnique = jest.fn().mockResolvedValue(profile);
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ email: 'a@b.co', phone: '+919000000000' }) },
    userProfile: { findUnique, upsert, update },
  };
  const files = { put: jest.fn().mockResolvedValue(undefined), get: jest.fn(), delete: jest.fn().mockResolvedValue(undefined) };
  return { svc: new UserProfileService(prisma as never, files as never), upsert, update, files, findUnique };
}

describe('UserProfileService', () => {
  it('returns the sign-in identity read-only next to the chosen details', async () => {
    const { svc } = make({ displayName: 'Asha', gender: 'FEMALE', contactEmail: null, addressLine: null, city: 'Pune', postalCode: null, avatarKey: 'k' });
    expect(await svc.get('u1')).toMatchObject({ displayName: 'Asha', gender: 'FEMALE', city: 'Pune', hasAvatar: true, signInEmail: 'a@b.co', signInPhone: '+919000000000' });
  });

  it('writes only the fields that were sent, and clears one that is sent empty', async () => {
    const { svc, upsert } = make();
    await svc.update('u1', { city: 'Pune', addressLine: null });
    const arg = upsert.mock.calls[0][0];
    expect(arg.update).toEqual({ city: 'Pune', addressLine: null });
    expect(arg.update).not.toHaveProperty('displayName');
    expect(arg.where).toEqual({ userId: 'u1' });
  });

  it('refuses a file that only claims to be an image (decided by its bytes, not its type)', async () => {
    const { svc, files } = make();
    await expect(svc.setAvatar('u1', { buffer: Buffer.from('<svg onload=alert(1)></svg>'.padEnd(40, ' ')), mimetype: 'image/jpeg', originalname: 'a.jpg' } as never)).rejects.toMatchObject({ code: 'AVATAR_TYPE' });
    expect(files.put).not.toHaveBeenCalled();
  });

  it('stores a real JPEG under the account folder and removes the previous picture', async () => {
    const { svc, files, upsert } = make({ avatarKey: 'avatars/u1/old.jpg' });
    await svc.setAvatar('u1', { buffer: JPEG } as never);
    const key = files.put.mock.calls[0][0] as string;
    expect(key).toMatch(/^avatars\/u1\/[0-9a-f-]{36}\.jpg$/);
    expect(files.put.mock.calls[0][2]).toBe('image/jpeg');
    expect(upsert).toHaveBeenCalled();
    expect(files.delete).toHaveBeenCalledWith('avatars/u1/old.jpg');
  });

  it('refuses a picture over 2 MB', async () => {
    const { svc } = make();
    await expect(svc.setAvatar('u1', { buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 0xff) } as never)).rejects.toMatchObject({ code: 'AVATAR_TOO_LARGE' });
  });
});
