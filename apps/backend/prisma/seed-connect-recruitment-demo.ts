/**
 * FastQue Connect Recruitment local demonstration data.
 *
 * DISPOSABLE LOCAL DATABASES ONLY. Refuses to run unless DATABASE_URL points at localhost/127.0.0.1
 * and its database is `recruit_dev` (or the name in RECRUIT_DEMO_SEED_DATABASE). Every salon is
 * named "FastQue Demo …" and every email ends in @example.test. Passwords come from
 * RECRUIT_DEMO_PASSWORD (required); nothing secret is printed.
 *
 *   DATABASE_URL=postgresql://…@127.0.0.1:5432/recruit_dev RECRUIT_DEMO_PASSWORD=… \
 *     npx ts-node --compiler-options '{"module":"CommonJS"}' prisma/seed-connect-recruitment-demo.ts
 */
import * as bcrypt from 'bcrypt';
import { PrismaClient, type Prisma } from '@prisma/client';

const allowed = process.env.RECRUIT_DEMO_SEED_DATABASE ?? 'recruit_dev';
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/none');
if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname.replace(/^\//, '') !== allowed) {
  console.error(`Refusing: this seed only runs against a local database named "${allowed}".`);
  process.exit(2);
}
const password = process.env.RECRUIT_DEMO_PASSWORD;
if (!password || password.length < 10) {
  console.error('Set RECRUIT_DEMO_PASSWORD (10+ characters) for the demo logins.');
  process.exit(2);
}
const prisma = new PrismaClient();
const istDate = (days: number) => new Date(Date.now() + days * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);

async function user(email: string, phone?: string) {
  const passwordHash = await bcrypt.hash(password!, 10);
  return prisma.user.upsert({
    where: { email },
    create: { email, status: 'ACTIVE', emailVerifiedAt: new Date(), passwordHash, phone: phone ?? null, phoneVerifiedAt: phone ? new Date() : null },
    update: { passwordHash },
  });
}
async function role(userId: string, r: 'SALON_OWNER' | 'CUSTOMER', salonId: string | null = null) {
  if (!(await prisma.userRole.findFirst({ where: { userId, role: r, salonId } }))) await prisma.userRole.create({ data: { userId, role: r, salonId } });
}

async function main() {
  const city = (await prisma.city.findFirst({ where: { slug: 'recruit-demo-noida' } })) ?? (await prisma.city.create({ data: { name: 'Noida', slug: 'recruit-demo-noida', countryCode: 'IN', state: 'Uttar Pradesh', country: 'India' } }));
  const owner = await user('recruit-demo-owner@example.test');
  const salon =
    (await prisma.salon.findFirst({ where: { slug: 'fastque-demo-hiring-salon' } })) ??
    (await prisma.salon.create({ data: { ownerUserId: owner.id, name: 'FastQue Demo Hiring Salon', slug: 'fastque-demo-hiring-salon', cityId: city.id, addressLine: '14 Market Road, Sector 18', localityText: 'Sector 18', lat: 28.5708, lng: 77.3261, status: 'ACTIVE', timezone: 'Asia/Kolkata', currency: 'INR' } }));
  await role(owner.id, 'SALON_OWNER', salon.id);
  if (!(await prisma.operatingHours.count({ where: { salonId: salon.id } })))
    await prisma.operatingHours.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ salonId: salon.id, dayOfWeek: d, openTime: '10:00', closeTime: '20:00', isClosed: d === 1 })) });

  const job = async (title: string, employmentType: string, payMin: number, payMax: number, payUnit: string, hours: string, description: string) =>
    (await prisma.connectJobPost.findFirst({ where: { salonId: salon.id, title } })) ??
    prisma.connectJobPost.create({ data: { salonId: salon.id, title, profession: 'HAIR_STYLIST', employmentType, description, payMinPaise: payMin * 100, payMaxPaise: payMax * 100, payUnit, hours, vacancies: 2, skills: ['Haircut', 'Colour'], createdById: owner.id } });
  const weekend = await job('Weekend stylist (shift)', 'SHIFT', 900, 1300, 'SHIFT', '10 AM – 3 PM', 'Busy Saturday and Sunday mornings. Cuts, blow-dries and basic colour.');
  await job('Senior hair stylist', 'FULL_TIME', 22000, 32000, 'MONTH', '10 AM – 8 PM, Tue–Sun', 'Full-time senior stylist. Two years of salon experience, colour and keratin.');

  const pro = async (email: string, phone: string, name: string, discoverable: boolean, availability: string) => {
    const u = await user(email, phone);
    await role(u.id, 'CUSTOMER');
    await prisma.connectProProfile.upsert({
      where: { userId: u.id },
      create: { userId: u.id, displayName: name, profession: 'HAIR_STYLIST', skills: ['Haircut', 'Colour', 'Blow-dry'], experienceYears: 4, city: 'Noida', locality: 'Sector 62', lat: 28.62, lng: 77.36, expectedPayPaise: 120000, expectedPayUnit: 'SHIFT', openToPartTime: true, openToFullTime: !discoverable, discoverable, availability, availabilitySetAt: new Date() },
      update: { discoverable, availability, availabilitySetAt: new Date() },
    });
    return u;
  };
  const asha = await pro('recruit-demo-asha@example.test', '+919000000101', 'Asha Verma', true, 'THIS_WEEKEND');
  await pro('recruit-demo-ravi@example.test', '+919000000102', 'Ravi Kumar', true, 'AVAILABLE_NOW');

  // A conversation in progress: Asha asked, the owner replied, offered 10–3 for ₹1,000; Asha countered 11–4 for ₹1,250.
  const key = `${salon.id}:${asha.id}`;
  if (!(await prisma.connectConversation.findUnique({ where: { recruitmentKey: key } }))) {
    const date = istDate(4);
    const conv = await prisma.connectConversation.create({ data: { kind: 'RECRUITMENT', salonId: salon.id, customerId: asha.id, recruitmentKey: key, category: 'INSTANT_HIRING', jobPostId: weekend.id, lastMessageAt: new Date(), awaiting: 'SALON', firstCustomerMsgAt: new Date(), firstSalonReplyAt: new Date() } });
    await prisma.connectParticipant.create({ data: { conversationId: conv.id, userId: asha.id, side: 'CUSTOMER' } });
    const shift = await prisma.connectShift.create({ data: { salonId: salon.id, jobPostId: weekend.id, title: 'Saturday cover', startsAt: at(date, '10:00'), endsAt: at(date, '15:00'), terms: { kind: 'SHIFT', date, startTime: '10:00', endTime: '15:00', breakMinutes: 0, totalPaise: 100000 }, vacancies: 2, expiresAt: at(date, '09:00'), createdById: owner.id } });
    const offer = await prisma.connectOffer.create({ data: { conversationId: conv.id, salonId: salon.id, professionalId: asha.id, shiftId: shift.id, jobPostId: weekend.id, kind: 'SHIFT', currentVersion: 2, proAcceptedVersion: 2, expiresAt: at(date, '09:00'), createdById: owner.id } });
    await prisma.connectOfferRevision.createMany({ data: [
      { offerId: offer.id, version: 1, proposedBySide: 'SALON', proposedById: owner.id, terms: { kind: 'SHIFT', date, startTime: '10:00', endTime: '15:00', breakMinutes: 0, totalPaise: 100000 } },
      { offerId: offer.id, version: 2, proposedBySide: 'PROFESSIONAL', proposedById: asha.id, terms: { kind: 'SHIFT', date, startTime: '11:00', endTime: '16:00', breakMinutes: 0, totalPaise: 125000 } },
    ] });
    const msgs: { senderKind: 'SYSTEM' | 'CUSTOMER' | 'SALON'; senderUserId?: string; kind: 'SYSTEM' | 'TEXT' | 'RECRUITMENT_CARD'; body: string; meta?: Prisma.InputJsonValue }[] = [
      { senderKind: 'SYSTEM', kind: 'SYSTEM', body: 'Asha Verma started a conversation about "Weekend stylist (shift)".', meta: { event: 'opened', recruitment: true } },
      { senderKind: 'SYSTEM', kind: 'RECRUITMENT_CARD', body: 'About the job: Weekend stylist (shift)', meta: { card: { type: 'JOB', id: weekend.id, systemType: null } } },
      { senderKind: 'CUSTOMER', senderUserId: asha.id, kind: 'TEXT', body: 'Is this job still available?' },
      { senderKind: 'SALON', senderUserId: owner.id, kind: 'TEXT', body: 'Yes! Are you free this Saturday?' },
      { senderKind: 'SYSTEM', kind: 'RECRUITMENT_CARD', body: `Shift offer: ${date}, 10 AM – 3 PM (5 h) · ₹1,000 guaranteed`, meta: { card: { type: 'SHIFT_OFFER', id: offer.id, systemType: 'SHIFT_OFFER' } } },
      { senderKind: 'CUSTOMER', senderUserId: asha.id, kind: 'TEXT', body: 'Could we do 11 to 4 for 1250? I have a class in the morning.' },
      { senderKind: 'SYSTEM', kind: 'RECRUITMENT_CARD', body: `The professional proposed different timing and pay (version 2): ${date}, 11 AM – 4 PM (5 h) · ₹1,250 guaranteed`, meta: { card: { type: 'SHIFT_OFFER', id: offer.id, systemType: null } } },
    ];
    let seq = 0;
    for (const m of msgs) await prisma.connectMessage.create({ data: { conversationId: conv.id, seq: ++seq, ...m } });
    await prisma.connectConversation.update({ where: { id: conv.id }, data: { lastMessageSeq: seq } });
  }
  console.log('Seeded FastQue Demo Hiring Salon, 2 jobs, 2 professionals and one negotiation in progress.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
