#!/usr/bin/env node
/*
 * LOCAL DEMO DATA for FastQue Talent. Refuses any database that is not talent_dev on this computer.
 *   node scripts/talent-demo-seed.cjs          create the demo accounts (safe to run again)
 *   node scripts/talent-demo-seed.cjs --code   print the demo admin's current 6-digit sign-in code
 * Accounts (password below): owner-a / owner-b / stylist-a / stylist-b / admin / field @talent-demo.test
 * stylist-a works at owner-a's salon, stylist-b at owner-b's. Nothing here is real.
 */
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://x/x');
if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/talent_dev') {
  console.error('Refusing: DATABASE_URL must be talent_dev on localhost.');
  process.exit(2);
}
const DEMO_PASSWORD = 'TalentDemo!2026';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const { createHmac, createCipheriv, randomBytes, scryptSync } = require('crypto');

function totp() {
  const bits = [...TOTP_SECRET].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const t = Buffer.alloc(8);
  t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(t).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
if (process.argv.includes('--code')) {
  console.log(totp());
  process.exit(0);
}

const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
function encrypt(text) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', scryptSync(process.env.TOTP_ENCRYPTION_KEY, 'barbercue-totp-secret-v1', 32), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, body, c.getAuthTag()].map((b) => b.toString('base64')).join('.');
}
(async () => {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const user = async (name, n, role, extra = {}) => {
    const email = `${name}@talent-demo.test`;
    const u = await prisma.user.upsert({ where: { email }, update: { passwordHash, ...extra }, create: { email, passwordHash, phone: `+9199000000${n}`, phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), ...extra } });
    if (!(await prisma.userRole.count({ where: { userId: u.id, role } }))) await prisma.userRole.create({ data: { userId: u.id, role } });
    return u;
  };
  const admin = await user('admin', '09', 'PLATFORM_ADMIN', { twoFactorEnabled: true, totpSecret: encrypt(TOTP_SECRET) });
  const city = (await prisma.city.findFirst({ where: { slug: 'noida-talent-demo' } })) ?? (await prisma.city.create({ data: { name: 'Noida', slug: 'noida-talent-demo', countryCode: 'IN', state: 'Uttar Pradesh', country: 'India' } }));
  for (const [k, n, lat, lng] of [['a', '01', 28.5708, 77.3261], ['b', '02', 28.6273, 77.3725]]) {
    const owner = await user(`owner-${k}`, n, 'SALON_OWNER');
    const stylist = await user(`stylist-${k}`, n.replace('0', '1'), 'SALON_STAFF');
    const slug = `demo-salon-${k}`;
    const salon = await prisma.salon.upsert({ where: { cityId_slug: { cityId: city.id, slug } }, update: {}, create: { ownerUserId: owner.id, name: `DEMO Salon ${k.toUpperCase()}`, slug, cityId: city.id, addressLine: 'Demo address, Sector 18', localityText: 'Sector 18', status: 'ACTIVE', lat, lng, phone: `+9199000000${n}`, shopPhotoRequirementGrandfathered: true } });
    if (!(await prisma.salonStaff.count({ where: { salonId: salon.id, userId: owner.id } }))) await prisma.salonStaff.create({ data: { salonId: salon.id, userId: owner.id, displayName: `Demo owner ${k.toUpperCase()}`, roleInSalon: 'OWNER' } });
    if (!(await prisma.userRole.count({ where: { userId: owner.id, salonId: salon.id } }))) await prisma.userRole.create({ data: { userId: owner.id, role: 'SALON_OWNER', salonId: salon.id } });
    if (!(await prisma.salonStaff.count({ where: { salonId: salon.id, userId: stylist.id } }))) await prisma.salonStaff.create({ data: { salonId: salon.id, userId: stylist.id, displayName: `Demo stylist ${k.toUpperCase()}`, roleInSalon: 'BARBER' } });
    if (!(await prisma.userRole.count({ where: { userId: stylist.id, salonId: salon.id } }))) await prisma.userRole.create({ data: { userId: stylist.id, role: 'SALON_STAFF', salonId: salon.id } });
    console.log(`Salon ${k.toUpperCase()}: /dashboard/salons/${salon.id}/hire-staff`);
  }
  const field = await user('field', '08', 'FIELD_EXECUTIVE');
  await prisma.employeeProfile.upsert({ where: { userId: field.id }, update: {}, create: { userId: field.id, employeeCode: 'TALENT-DEMO-01', fullName: 'Demo Field Executive', territory: 'Noida' } });
  console.log(`Demo accounts ready (admin ${admin.email}). Password is DEMO_PASSWORD in this file.`);
})().finally(() => prisma.$disconnect());
