/* eslint-disable no-console */
/**
 * Seed data for the AI Inbox demo.
 *
 * Deterministic (seeded PRNG) so the eval set always sees the same world.
 * Key demo scenarios (see REQUIREMENTS.md §8.1):
 *   - A-118 : 5 marla, AVAILABLE, list price 44 lac            (example 1 — dealer booking)
 *   - A-133 : owned by Farhan Malik; Dec-2026 installment deposited 5 Dec (inside grace)
 *             but posted 9 Dec → late fee WRONGLY applied      (example 2 — dispute)
 *   - B-117 : owned by Zubair Ahmed, 3 installments overdue     (example 3 — recovery)
 *   - Block D : several AVAILABLE 10 marla plots @ 75–80 lac     (example 5 — lead)
 */
import { PrismaClient, PlotStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient();

// ── deterministic PRNG ──
let s = 20261218;
const rand = () => {
  s = (s * 1664525 + 1013904223) % 4294967296;
  return s / 4294967296;
};
const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
const round = (n: number, to: number) => Math.round(n / to) * to;

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);
const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1));

const GRACE_DAYS = 7;
const lateFeeFor = (amount: number) => Math.max(1000, Math.round(amount * 0.02));

const FIRST = ['Ali', 'Ahmed', 'Bilal', 'Hamza', 'Usman', 'Hassan', 'Imran', 'Kashif', 'Nadia', 'Sana', 'Ayesha', 'Fatima', 'Zainab', 'Omar', 'Saad', 'Faisal', 'Waqas', 'Rizwan', 'Adnan', 'Shahid', 'Asma', 'Hina', 'Rabia', 'Naveed', 'Junaid', 'Kamran', 'Sohail', 'Tahir', 'Yasir', 'Noman'];
const LAST = ['Khan', 'Malik', 'Sheikh', 'Chaudhry', 'Butt', 'Qureshi', 'Siddiqui', 'Raza', 'Hussain', 'Javed', 'Iqbal', 'Aslam', 'Mirza', 'Anwar', 'Rana', 'Bhatti', 'Awan', 'Abbasi', 'Gill', 'Cheema'];

function phone(i: number) {
  const prefixes = ['300', '301', '302', '303', '321', '322', '331', '333', '345', '312'];
  return `+92${prefixes[i % prefixes.length]}${String(1000000 + ((i * 7919) % 8999999)).padStart(7, '0')}`;
}

async function main() {
  console.log('Seeding…');
  // wipe (order matters for FKs)
  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
    prisma.toolCall.deleteMany(),
    prisma.followUp.deleteMany(),
    prisma.proposedRecord.deleteMany(),
    prisma.agentRun.deleteMany(),
    prisma.chatMessage.deleteMany(),
    prisma.attachment.deleteMany(),
    prisma.inboxMessage.deleteMany(),
    prisma.conversation.deleteMany(),
    prisma.promiseToPay.deleteMany(),
    prisma.recoveryCase.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.paymentRecord.deleteMany(),
    prisma.financeQuery.deleteMany(),
    prisma.complaint.deleteMany(),
    prisma.lead.deleteMany(),
    prisma.transferRequest.deleteMany(),
    prisma.possessionRequest.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.installment.deleteMany(),
    prisma.ownership.deleteMany(),
    prisma.person.deleteMany(),
    prisma.plot.deleteMany(),
    prisma.dealer.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  // ── staff users (any user can approve) ──
  const passwordHash = await bcrypt.hash(process.env.STAFF_PASSWORD || 'demo123', 10);
  const users = [
    { name: 'Admin', email: 'admin@etihad.demo', title: 'Administrator' },
    { name: 'Sara Javed', email: 'sara@etihad.demo', title: 'Finance Officer' },
    { name: 'Bilal Ahmed', email: 'bilal@etihad.demo', title: 'Sales Manager' },
    { name: 'Ayesha Khan', email: 'ayesha@etihad.demo', title: 'Customer Service' },
  ];
  for (const u of users) await prisma.user.create({ data: { ...u, passwordHash } });

  // ── dealers ──
  const dealers = [
    { name: 'Rehmat Estate', agents: ['Imran', 'Kashif'], phone: '+923001112233' },
    { name: 'Al-Noor Properties', agents: ['Shahid'], phone: '+923214567890' },
    { name: 'Prime Marketing', agents: ['Usman', 'Danish'], phone: '+923334445566' },
    { name: 'Faisal Real Estate', agents: ['Faisal', 'Nadeem'], phone: '+923456667788' },
    { name: 'Capital Associates', agents: ['Hamza'], phone: '+923018889900' },
    { name: 'Gulberg Estate', agents: ['Rizwan'], phone: '+923217778899' },
    { name: 'Star Marketing', agents: ['Adeel', 'Saqib'], phone: '+923335556677' },
    { name: 'Royal Estate & Builders', agents: ['Waqas'], phone: '+923009990011' },
  ];
  for (const dl of dealers) await prisma.dealer.create({ data: dl });

  // ── plots ──
  type P = { id: string; block: string; number: number; sizeMarla: number; price: number; status: PlotStatus; street: string; category: string };
  const plots: P[] = [];
  const addRange = (block: string, from: number, to: number, size: (n: number) => number) => {
    for (let n = from; n <= to; n++) {
      const sizeMarla = size(n);
      const base = sizeMarla === 5 ? 4_200_000 : sizeMarla === 10 ? 7_400_000 : sizeMarla === 20 ? 15_000_000 : sizeMarla * 850_000;
      const price = round(base * (1 + rand() * 0.1), 100_000);
      const r = rand();
      const status: PlotStatus = r < 0.5 ? 'sold' : r < 0.65 ? 'booked' : 'available';
      plots.push({ id: `${block}-${n}`, block, number: n, sizeMarla, price, status, street: `Street ${Math.ceil((n % 100 || 100) / 10)}`, category: 'residential' });
    }
  };
  addRange('A', 101, 160, () => 5);
  addRange('B', 101, 150, (n) => (n % 3 === 0 ? 10 : 5));
  addRange('C', 1, 40, (n) => (n % 4 === 0 ? 20 : 10));
  addRange('D', 1, 50, (n) => (n % 5 === 0 ? 20 : 10));
  addRange('E', 1, 12, () => 8);
  // commercial plots in block E
  plots.filter((p) => p.block === 'E').forEach((p) => (p.category = 'commercial'));

  const set = (id: string, patch: Partial<P>) => Object.assign(plots.find((p) => p.id === id)!, patch);
  // Example scenarios
  set('A-118', { status: 'available', sizeMarla: 5, price: 4_400_000 });
  set('A-119', { status: 'sold' });
  set('A-120', { status: 'booked' });
  set('A-133', { status: 'sold', sizeMarla: 5, price: 4_300_000, street: 'Street 4' });
  set('B-117', { status: 'sold', sizeMarla: 5, price: 4_250_000 });
  // Block D — available 10 marla plots in the 75–80 lac range
  for (const [id, price] of [['D-7', 7_600_000], ['D-12', 7_750_000], ['D-18', 7_900_000], ['D-23', 8_000_000], ['D-31', 7_500_000]] as const) {
    set(id, { status: 'available', sizeMarla: 10, price });
  }
  // a few block-A 5 marla available around 40 lac (example 4 lead suggestions)
  for (const [id, price] of [['A-141', 4_000_000], ['A-147', 4_100_000], ['A-152', 3_950_000]] as const) {
    set(id, { status: 'available', sizeMarla: 5, price });
  }
  // a sold plot with a pending transfer story
  set('C-14', { status: 'sold', sizeMarla: 10 });
  set('D-40', { status: 'sold', sizeMarla: 20 });
  set('C-20', { status: 'available', sizeMarla: 20, price: 15_500_000 });
  set('A-125', { status: 'sold' }); // recovery multi-case
  set('B-140', { status: 'sold' });

  await prisma.plot.createMany({ data: plots });

  // ── persons + ownerships + installments + payments ──
  const named: Record<string, { name: string; phone: string; cnic?: string }> = {
    'A-133': { name: 'Farhan Malik', phone: '+923004567123', cnic: '35202-1234567-1' },
    'B-117': { name: 'Zubair Ahmed', phone: '+923217654321', cnic: '35201-7654321-3' },
    'C-14': { name: 'Nasreen Akhtar', phone: '+923335551234', cnic: '35202-9988776-4' },
    'D-40': { name: 'Khalid Mehmood', phone: '+923451112244', cnic: '35201-4455667-7' },
    'A-119': { name: 'Rashid Mehmood', phone: '+923009876543' },
  };
  const now = new Date();
  let personIdx = 10;
  let refCounter = 40000;
  const personRows: { id: string; plotId: string }[] = [];

  for (const p of plots.filter((x) => x.status !== 'available')) {
    const info = named[p.id] ?? { name: `${pick(FIRST)} ${pick(LAST)}`, phone: phone(personIdx++) };
    const person = await prisma.person.create({ data: { name: info.name, phone: info.phone, cnic: info.cnic } });
    personRows.push({ id: person.id, plotId: p.id });
    const startMonth = p.id === 'A-133' || p.id === 'B-117' ? 0 : Math.floor(rand() * 10); // Jan–Oct 2026
    const fromDate = monthStart(2026, startMonth - 1 < 0 ? 0 : startMonth - 1);
    await prisma.ownership.create({ data: { plotId: p.id, personId: person.id, fromDate } });

    // 36 month plan, 25% down payment
    const down = round(p.price * 0.25, 10_000);
    const monthly = Math.round((p.price - down) / 36);
    const instRows: any[] = [];
    const payRows: any[] = [];
    for (let i = 0; i < 36; i++) {
      const due = monthStart(2026, startMonth + i);
      const graceEnd = addDays(due, GRACE_DAYS);
      let paidOn: Date | null = null;
      let postedOn: Date | null = null;
      let lateFee = 0;

      // default behaviour: installments already due are paid, mostly on time
      if (due <= now) {
        const delay = rand() < 0.88 ? Math.floor(rand() * 6) : 8 + Math.floor(rand() * 10);
        paidOn = addDays(due, delay);
        postedOn = addDays(paidOn, Math.floor(rand() * 3));
        if (paidOn > graceEnd) lateFee = lateFeeFor(monthly);
      }

      // scenario overrides
      if (p.id === 'B-117') {
        if (due >= monthStart(2026, 9)) {
          // Oct, Nov, Dec 2026 (and later) unpaid → overdue once grace has passed
          paidOn = null; postedOn = null;
          lateFee = graceEnd < now ? lateFeeFor(monthly) : 0;
        } else {
          paidOn = addDays(due, 2); postedOn = addDays(due, 3); lateFee = 0;
        }
      }
      if (p.id === 'A-133') {
        if (due.getTime() === monthStart(2026, 11).getTime()) {
          // Dec-2026: deposited 5 Dec (inside 7-day grace) but bank posted 9 Dec → late fee charged by mistake
          paidOn = d('2026-12-05'); postedOn = d('2026-12-09'); lateFee = lateFeeFor(monthly);
        } else if (due < monthStart(2026, 11)) {
          paidOn = addDays(due, 3); postedOn = addDays(due, 4); lateFee = 0;
        }
      }
      if (paidOn && paidOn > now) { paidOn = null; postedOn = null; lateFee = 0; }

      const id = randomUUID();
      instRows.push({ id, plotId: p.id, seq: i + 1, dueDate: due, amount: monthly, paidAmount: paidOn ? monthly : 0, paidOn, postedOn, lateFee });
      if (paidOn) {
        payRows.push({
          plotId: p.id,
          installmentId: id,
          amount: monthly,
          depositDate: paidOn,
          postedDate: postedOn,
          method: rand() < 0.7 ? 'bank' : 'cash',
          bank: pick(['HBL', 'Meezan Bank', 'UBL', 'MCB', 'Bank Alfalah', 'Allied Bank']),
          reference: `DS-${paidOn.getUTCFullYear()}-${refCounter++}`,
          source: 'seed',
        });
      }
    }
    await prisma.installment.createMany({ data: instRows });
    await prisma.payment.createMany({ data: payRows });
  }
  // Specific reference for duplicate-slip demo (A-133 Dec payment)
  const a133Dec = await prisma.payment.findFirst({ where: { plotId: 'A-133', depositDate: d('2026-12-05') } });
  if (a133Dec) await prisma.payment.update({ where: { id: a133Dec.id }, data: { reference: 'PB-778812', bank: 'Prime Bank', method: 'bank' } });

  // A few extra people (existing clients without plots) for duplicate-lead checks
  await prisma.person.create({ data: { name: 'Usman Tariq', phone: '+923214455667' } });

  // ── chat personas (the chatbox simulator) ──
  const convs = [
    { senderName: 'Imran (Rehmat Estate)', senderPhone: '+923001112233', senderRole: 'dealer' },
    { senderName: 'Farhan Malik (A-133)', senderPhone: '+923004567123', senderRole: 'resident' },
    { senderName: 'Tariq — Recovery Officer', senderPhone: '+923009998877', senderRole: 'staff' },
    { senderName: 'Ahmed Raza', senderPhone: '+923129988776', senderRole: 'public' },
    { senderName: 'Shahid (Al-Noor Properties)', senderPhone: '+923214567890', senderRole: 'dealer' },
    { senderName: 'Nasreen Akhtar (C-14)', senderPhone: '+923335551234', senderRole: 'resident' },
  ];
  for (const c of convs) await prisma.conversation.create({ data: c });

  // ── a few historic approved records so department views aren't empty ──
  await prisma.lead.createMany({
    data: [
      { name: 'Saima Bibi', phone: '+923331234567', source: 'facebook_ad', sizeMarla: 10, budgetMin: 7_000_000, budgetMax: 7_500_000, callbackRequested: true, sourceMessageId: 'seed', approvedById: 'seed', notes: 'Historic lead (seed)' },
      { name: 'Kamran Aslam', phone: '+923451239876', source: 'walk_in', sizeMarla: 5, budgetMin: 4_000_000, budgetMax: 4_500_000, sourceMessageId: 'seed', approvedById: 'seed', status: 'contacted', notes: 'Historic lead (seed)' },
    ],
  });
  await prisma.complaint.create({
    data: { plotId: 'C-22', location: 'Block C park', category: 'parks', description: 'Park grass not maintained (historic, seed)', priority: 'low', status: 'resolved', sourceMessageId: 'seed', approvedById: 'seed' },
  });

  const counts = {
    plots: await prisma.plot.count(),
    persons: await prisma.person.count(),
    installments: await prisma.installment.count(),
    payments: await prisma.payment.count(),
    dealers: await prisma.dealer.count(),
  };
  console.log('Seed complete', counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
