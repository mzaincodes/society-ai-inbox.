import { Global, Injectable, Module } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { evaluateDues, RULES } from '../common/rules';
import { nameSimilarity } from '../common/fuzzy';
import { normalizePhone, normalizePlotId } from '../common/normalize';
import { COMPLAINT_CATEGORIES } from '../domain/record-types';

/**
 * The tool registry — ONE implementation shared by:
 *   - the AI agent (wrapped as Vercel AI SDK tools)
 *   - the MCP server (stdio + Streamable HTTP)
 * All tools here are READ-ONLY lookups. The only write the agent can do is to submit
 * drafts (handled by the agent itself), and MCP's create_draft_record also only creates a draft.
 */
export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  description: string;
  shape: S;
  handler: (input: any) => Promise<unknown>;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class ToolsService {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────── individual lookups (also used directly by the verifier) ─────────────

  async getPlot(plotIdRaw: string) {
    const plotId = normalizePlotId(plotIdRaw);
    if (!plotId) return { found: false, error: `"${plotIdRaw}" is not a valid plot id. Format is Block-Number, e.g. A-118.` };
    const plot = await this.prisma.plot.findUnique({
      where: { id: plotId },
      include: { ownerships: { where: { toDate: null }, include: { person: true } }, installments: true },
    });
    if (!plot) {
      const block = plotId.split('-')[0];
      const exists = await this.prisma.plot.count({ where: { block } });
      return { found: false, plotId, error: exists ? `Plot ${plotId} does not exist in block ${block}.` : `Block ${block} does not exist.` };
    }
    const owner = plot.ownerships[0]?.person;
    const dues = plot.installments.length ? evaluateDues(plot.installments) : null;
    return {
      found: true,
      plotId: plot.id,
      block: plot.block,
      number: plot.number,
      sizeMarla: plot.sizeMarla,
      category: plot.category,
      status: plot.status,
      listPrice: plot.price,
      street: plot.street,
      owner: owner ? { personId: owner.id, name: owner.name, phone: owner.phone, cnic: owner.cnic } : null,
      dues: dues
        ? { overdueCount: dues.overdueCount, overdueAmount: dues.overdueAmount, lateFeesOutstanding: dues.lateFeesOutstanding, isDefaulter: dues.isDefaulter, nextDue: dues.nextDue }
        : null,
    };
  }

  async searchPlots(q: { block?: string; sizeMarla?: number; status?: string; minPrice?: number; maxPrice?: number; limit?: number }) {
    const where: Record<string, unknown> = {};
    if (q.block) where.block = q.block.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
    if (q.sizeMarla) where.sizeMarla = q.sizeMarla;
    if (q.status) where.status = q.status;
    if (q.minPrice || q.maxPrice) where.price = { ...(q.minPrice ? { gte: q.minPrice } : {}), ...(q.maxPrice ? { lte: q.maxPrice } : {}) };
    const rows = await this.prisma.plot.findMany({ where, orderBy: [{ block: 'asc' }, { number: 'asc' }], take: Math.min(q.limit ?? 10, 25) });
    const total = await this.prisma.plot.count({ where });
    return { total, plots: rows.map((p) => ({ plotId: p.id, sizeMarla: p.sizeMarla, status: p.status, listPrice: p.price, category: p.category, street: p.street })) };
  }

  async findPerson(q: { name?: string; phone?: string }) {
    const phone = normalizePhone(q.phone);
    const results: Array<{ personId: string; name: string; phone: string | null; cnic: string | null; score: number; plots: string[]; isLead?: boolean }> = [];
    if (phone) {
      const p = await this.prisma.person.findUnique({ where: { phone }, include: { ownerships: { where: { toDate: null } } } });
      if (p) results.push({ personId: p.id, name: p.name, phone: p.phone, cnic: p.cnic, score: 1, plots: p.ownerships.map((o) => o.plotId) });
      const leads = await this.prisma.lead.findMany({ where: { phone } });
      for (const l of leads) results.push({ personId: `lead:${l.id}`, name: l.name, phone: l.phone, cnic: null, score: 1, plots: [], isLead: true });
    }
    if (q.name) {
      const people = await this.prisma.person.findMany({ include: { ownerships: { where: { toDate: null } } } });
      for (const p of people) {
        const score = nameSimilarity(q.name, p.name);
        if (score >= 0.72 && !results.find((r) => r.personId === p.id)) {
          results.push({ personId: p.id, name: p.name, phone: p.phone, cnic: p.cnic, score: +score.toFixed(2), plots: p.ownerships.map((o) => o.plotId) });
        }
      }
    }
    results.sort((a, b) => b.score - a.score);
    return { matches: results.slice(0, 8), normalizedPhone: phone };
  }

  async getOwner(plotIdRaw: string) {
    const plotId = normalizePlotId(plotIdRaw);
    if (!plotId) return { found: false, error: 'invalid plot id' };
    const ownerships = await this.prisma.ownership.findMany({ where: { plotId }, include: { person: true }, orderBy: { fromDate: 'desc' } });
    const current = ownerships.find((o) => !o.toDate);
    return {
      found: !!current,
      plotId,
      currentOwner: current ? { personId: current.person.id, name: current.person.name, phone: current.person.phone, cnic: current.person.cnic, since: iso(current.fromDate) } : null,
      history: ownerships.map((o) => ({ name: o.person.name, from: iso(o.fromDate), to: iso(o.toDate) })),
    };
  }

  async findDealer(query: string) {
    const dealers = await this.prisma.dealer.findMany();
    const scored = dealers
      .map((d) => {
        const byName = Math.max(nameSimilarity(query, d.name), d.name.toLowerCase().includes(query.toLowerCase()) ? 0.95 : 0);
        const byAgent = Math.max(0, ...d.agents.map((a) => nameSimilarity(query, a)));
        // "Rehmat Estate - Imran" style
        const combined = query
          .split(/[-–,/]| from | se /i)
          .map((part) => part.trim())
          .filter(Boolean)
          .reduce((best, part) => Math.max(best, nameSimilarity(part, d.name)), 0);
        return { dealerId: d.id, name: d.name, agents: d.agents, phone: d.phone, score: +Math.max(byName, combined, byAgent * 0.9).toFixed(2) };
      })
      .filter((d) => d.score >= 0.6)
      .sort((a, b) => b.score - a.score);
    return { matches: scored.slice(0, 5) };
  }

  async getDues(plotIdRaw: string) {
    const plotId = normalizePlotId(plotIdRaw);
    if (!plotId) return { found: false, error: 'invalid plot id' };
    const installments = await this.prisma.installment.findMany({ where: { plotId }, orderBy: { seq: 'asc' } });
    if (!installments.length) return { found: false, plotId, error: 'No installment plan for this plot.' };
    const owner = await this.getOwner(plotId);
    const ev = evaluateDues(installments);
    const recent = installments
      .filter((i) => i.dueDate <= new Date(Date.now() + 40 * 86400000))
      .slice(-6)
      .map((i) => ({ seq: i.seq, dueDate: iso(i.dueDate), amount: i.amount, paid: i.paidAmount >= i.amount, depositDate: iso(i.paidOn), postedDate: iso(i.postedOn), lateFee: i.lateFee, lateFeeWaived: i.lateFeeWaived }));
    return { found: true, plotId, owner: owner.currentOwner?.name ?? null, monthlyInstallment: installments[0].amount, ...ev, recentInstallments: recent };
  }

  async getPayments(plotIdRaw: string, limit = 8) {
    const plotId = normalizePlotId(plotIdRaw);
    if (!plotId) return { found: false, error: 'invalid plot id' };
    const rows = await this.prisma.payment.findMany({ where: { plotId }, orderBy: { depositDate: 'desc' }, take: limit, include: { installment: true } });
    return {
      plotId,
      payments: rows.map((p) => ({ amount: p.amount, depositDate: iso(p.depositDate), postedDate: iso(p.postedDate), method: p.method, bank: p.bank, reference: p.reference, forInstallmentDue: iso(p.installment?.dueDate) })),
    };
  }

  async findPaymentByReference(reference: string) {
    const ref = reference.trim();
    const p = await this.prisma.payment.findFirst({ where: { reference: { equals: ref, mode: 'insensitive' } } });
    const pr = await this.prisma.paymentRecord.findFirst({ where: { reference: { equals: ref, mode: 'insensitive' } } });
    return {
      reference: ref,
      alreadyRecorded: !!(p || pr),
      ledgerPayment: p ? { plotId: p.plotId, amount: p.amount, depositDate: iso(p.depositDate), postedDate: iso(p.postedDate) } : null,
      approvedRecord: pr ? { id: pr.id, plotId: pr.plotId, amount: pr.amount } : null,
    };
  }

  async checkDuplicates(q: { phone?: string; plotId?: string; reference?: string; recordType?: string }) {
    const out: Record<string, unknown> = {};
    const phone = normalizePhone(q.phone);
    if (phone) {
      out.existingLeads = (await this.prisma.lead.findMany({ where: { phone } })).map((l) => ({ id: l.id, name: l.name, status: l.status, createdAt: iso(l.createdAt) }));
      const person = await this.prisma.person.findUnique({ where: { phone }, include: { ownerships: { where: { toDate: null } } } });
      out.existingPerson = person ? { name: person.name, plots: person.ownerships.map((o) => o.plotId) } : null;
    }
    const plotId = normalizePlotId(q.plotId);
    if (plotId) {
      const since = new Date(Date.now() - 14 * 86400000);
      const pending = await this.prisma.proposedRecord.findMany({
        where: { createdAt: { gte: since }, status: { in: ['draft', 'needs_info', 'approved'] }, ...(q.recordType ? { recordType: q.recordType } : {}) },
        include: { inboxMessage: true },
      });
      out.recentRecordsForPlot = pending
        .filter((r) => (r.data as Record<string, unknown>)?.plotId === plotId)
        .map((r) => ({ id: r.id, recordType: r.recordType, status: r.status, createdAt: iso(r.createdAt) }));
      out.existingBookings = (await this.prisma.booking.findMany({ where: { plotId } })).map((b) => ({ id: b.id, clientName: b.clientName, createdAt: iso(b.createdAt) }));
    }
    if (q.reference) out.reference = await this.findPaymentByReference(q.reference);
    return out;
  }

  // ───────────── registry (agent + MCP) ─────────────

  definitions(): ToolDef[] {
    const defs: ToolDef<any>[] = [
      {
        name: 'get_plot',
        description: 'Look up ONE plot by id (format Block-Number, e.g. "A-118"). Returns size (marla), status (available/booked/sold), list price, current owner and a dues summary.',
        shape: { plotId: z.string().describe('Plot id, e.g. "A-118"') },
        handler: async ({ plotId }: { plotId: string }) => this.getPlot(plotId),
      },
      {
        name: 'search_plots',
        description: 'Search plots by block, size and status — e.g. available 10 marla plots in block D under 80 lac. Prices are whole PKR (1 lac = 100,000).',
        shape: {
          block: z.string().optional().describe('Block letter A–E'),
          sizeMarla: z.number().int().optional().describe('Size in marla (1 kanal = 20 marla)'),
          status: z.enum(['available', 'booked', 'sold']).optional(),
          minPrice: z.number().optional().describe('PKR'),
          maxPrice: z.number().optional().describe('PKR'),
          limit: z.number().int().optional(),
        },
        handler: async (q: any) => this.searchPlots(q),
      },
      {
        name: 'find_person',
        description: 'Find owners / clients / existing leads by phone number and/or name (fuzzy). Returns matches with the plots they own.',
        shape: { name: z.string().optional(), phone: z.string().optional().describe('Any format, e.g. 0321-4455667') },
        handler: async (q: any) => this.findPerson(q),
      },
      {
        name: 'get_owner',
        description: 'Current owner (name, phone, CNIC) and ownership history of a plot.',
        shape: { plotId: z.string() },
        handler: async ({ plotId }: { plotId: string }) => this.getOwner(plotId),
      },
      {
        name: 'find_dealer',
        description: 'Find a registered dealer/agency by agency name or agent name (e.g. "Rehmat Estate", "Imran").',
        shape: { query: z.string() },
        handler: async ({ query }: { query: string }) => this.findDealer(query),
      },
      {
        name: 'get_dues',
        description: `Installment ledger for a plot: overdue count & amount, late fees, next due, and any late fees charged by mistake. Rules: due on day ${RULES.dueDayOfMonth}, ${RULES.graceDays}-day grace, late fee ${RULES.lateFeePercent}% (min PKR ${RULES.lateFeeMinimum}); the DEPOSIT date counts.`,
        shape: { plotId: z.string() },
        handler: async ({ plotId }: { plotId: string }) => this.getDues(plotId),
      },
      {
        name: 'get_payments',
        description: 'Recent payments recorded for a plot (deposit date, posted date, amount, bank, reference).',
        shape: { plotId: z.string(), limit: z.number().int().optional() },
        handler: async ({ plotId, limit }: { plotId: string; limit?: number }) => this.getPayments(plotId, limit),
      },
      {
        name: 'find_payment_by_reference',
        description: 'Check whether a deposit slip / transaction reference number is already recorded (duplicate slip detection).',
        shape: { reference: z.string() },
        handler: async ({ reference }: { reference: string }) => this.findPaymentByReference(reference),
      },
      {
        name: 'check_duplicates',
        description: 'Check for duplicates: existing leads/people with this phone, recent records for this plot, or an already-used payment reference.',
        shape: { phone: z.string().optional(), plotId: z.string().optional(), reference: z.string().optional(), recordType: z.string().optional() },
        handler: async (q: any) => this.checkDuplicates(q),
      },
      {
        name: 'list_complaint_categories',
        description: 'Valid complaint categories for Customer Service.',
        shape: {},
        handler: async () => ({ categories: COMPLAINT_CATEGORIES }),
      },
    ];
    return defs as ToolDef[];
  }
}

@Global()
@Module({ providers: [ToolsService], exports: [ToolsService] })
export class ToolsModule {}
