import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { evaluateDues } from '../common/rules';
import { normalizeCnic, normalizeIsoDate, normalizePhone, normalizePlotId } from '../common/normalize';
import { isEmpty, missingRequired, recordTypeDef } from '../domain/record-types';

type Tx = Prisma.TransactionClient;

/**
 * Approval = the ONLY place department tables are written.
 * Re-validates the (possibly staff-edited) data server-side and commits it in one transaction.
 */
@Injectable()
export class CommitService {
  constructor(private readonly prisma: PrismaService) {}

  /** Coerce + validate data according to the record type's field definitions. */
  validate(recordType: string, raw: Record<string, any>) {
    const def = recordTypeDef(recordType);
    if (!def) throw new BadRequestException(`Unknown record type ${recordType}`);
    const data: Record<string, any> = {};
    const errors: string[] = [];
    for (const f of def.fields) {
      const v = raw[f.key];
      if (isEmpty(v)) continue;
      switch (f.type) {
        case 'money':
        case 'int': {
          const n = typeof v === 'number' ? v : Number(String(v).replace(/[, ]/g, ''));
          if (!Number.isFinite(n) || n < 0) errors.push(`${f.label} must be a positive number`);
          else data[f.key] = Math.round(n);
          break;
        }
        case 'phone': {
          const p = normalizePhone(v);
          if (!p) errors.push(`${f.label} is not a valid phone number`);
          else data[f.key] = p;
          break;
        }
        case 'cnic': {
          const c = normalizeCnic(v);
          if (!c) errors.push(`${f.label} must be 13 digits`);
          else data[f.key] = c;
          break;
        }
        case 'date': {
          const dt = normalizeIsoDate(v).date;
          if (!dt) errors.push(`${f.label} is not a valid date`);
          else data[f.key] = dt;
          break;
        }
        case 'plot': {
          const id = normalizePlotId(v);
          if (!id) errors.push(`${f.label} must look like A-118`);
          else data[f.key] = id;
          break;
        }
        case 'boolean':
          data[f.key] = v === true || v === 'true';
          break;
        case 'select':
          if (f.options && !f.options.includes(String(v))) errors.push(`${f.label} must be one of ${f.options.join(', ')}`);
          else data[f.key] = String(v);
          break;
        case 'promises':
          data[f.key] = Array.isArray(v)
            ? v.map((p: any) => ({
                amount: p.amount === '' || p.amount === null || p.amount === undefined ? undefined : Math.round(Number(p.amount)),
                dueDate: normalizeIsoDate(p.dueDate).date ?? undefined,
                isApproximate: !!p.isApproximate,
                description: p.description || undefined,
              }))
            : [];
          break;
        default:
          data[f.key] = String(v).trim();
      }
    }
    const missing = missingRequired(recordType, data);
    if (missing.length) errors.push(`Missing required: ${missing.map((m) => def.fields.find((f) => f.key === m)?.label ?? m).join(', ')}`);
    return { data, errors };
  }

  /**
   * Validate and write the department record. `onCommitted` runs inside the SAME transaction
   * (mark the proposal approved, write the audit log) so approval is all-or-nothing.
   */
  async commit(
    proposal: { id: string; recordType: string; inboxMessageId: string },
    rawData: Record<string, any>,
    userId: string,
    onCommitted?: (tx: Tx, committedId: string, data: Record<string, any>) => Promise<void>,
  ) {
    const { data, errors } = this.validate(proposal.recordType, rawData);
    if (errors.length) throw new BadRequestException({ message: 'Validation failed', errors });

    return this.prisma.$transaction(async (tx) => {
      if (data.plotId) {
        const plot = await tx.plot.findUnique({ where: { id: data.plotId } });
        if (!plot) throw new BadRequestException({ message: 'Validation failed', errors: [`Plot ${data.plotId} does not exist`] });
      }
      const src = { sourceMessageId: proposal.inboxMessageId, approvedById: userId };
      let committedId: string;
      switch (proposal.recordType) {
        case 'Booking':
          committedId = await this.commitBooking(tx, data, src);
          break;
        case 'PaymentRecord':
          committedId = await this.commitPayment(tx, data, src);
          break;
        case 'FinanceQuery':
          committedId = await this.commitFinanceQuery(tx, data, src);
          break;
        case 'RecoveryCase': {
          const rc = await tx.recoveryCase.create({
            data: {
              plotId: data.plotId,
              ownerName: data.ownerName,
              overdueCount: data.overdueCount,
              overdueAmount: data.overdueAmount,
              notes: data.notes,
              ...src,
              promises: { create: (data.promises ?? []).map((p: any) => ({ amount: p.amount, dueDate: p.dueDate ? new Date(p.dueDate) : null, isApproximate: p.isApproximate, description: p.description })) },
            },
          });
          committedId = rc.id;
          break;
        }
        case 'Complaint': {
          const c = await tx.complaint.create({
            data: { plotId: data.plotId, location: data.location, category: data.category, description: data.description, reportedSince: data.reportedSince ? new Date(data.reportedSince) : null, priority: data.priority ?? 'medium', ...src },
          });
          committedId = c.id;
          break;
        }
        case 'Lead': {
          const l = await tx.lead.create({
            data: { name: data.name, phone: data.phone, source: data.source, sizeMarla: data.sizeMarla, blockPreference: data.blockPreference, budgetMin: data.budgetMin, budgetMax: data.budgetMax, callbackRequested: data.callbackRequested ?? false, notes: data.notes, ...src },
          });
          committedId = l.id;
          break;
        }
        case 'TransferRequest': {
          const t = await tx.transferRequest.create({
            data: { plotId: data.plotId, fromOwnerName: data.fromOwnerName, toPersonName: data.toPersonName, toPersonCnic: data.toPersonCnic, toPersonPhone: data.toPersonPhone, reason: data.reason, notes: data.notes, ...src },
          });
          committedId = t.id;
          break;
        }
        case 'PossessionRequest': {
          const p = await tx.possessionRequest.create({
            data: { plotId: data.plotId, ownerName: data.ownerName, requestedDate: data.requestedDate ? new Date(data.requestedDate) : null, duesCleared: data.duesCleared, notes: data.notes, ...src },
          });
          committedId = p.id;
          break;
        }
        default:
          throw new BadRequestException(`Unsupported record type ${proposal.recordType}`);
      }
      if (onCommitted) await onCommitted(tx, committedId, data);
      return { committedId, data };
    });
  }

  private async commitBooking(tx: Tx, data: Record<string, any>, src: { sourceMessageId: string; approvedById: string }) {
    const plot = await tx.plot.findUniqueOrThrow({ where: { id: data.plotId } });
    if (plot.status !== 'available') throw new ConflictException(`Plot ${plot.id} is ${plot.status} — it cannot be booked.`);
    const dealer = data.dealerName ? await tx.dealer.findFirst({ where: { name: { equals: data.dealerName, mode: 'insensitive' } } }) : null;
    const booking = await tx.booking.create({
      data: {
        plotId: data.plotId,
        clientName: data.clientName,
        clientPhone: data.clientPhone,
        totalPrice: data.totalPrice,
        tokenAmount: data.tokenAmount,
        tokenMethod: data.tokenMethod,
        planMonths: data.planMonths,
        monthlyInstallment: data.monthlyInstallment ?? (data.planMonths ? Math.round((data.totalPrice - data.tokenAmount) / data.planMonths) : null),
        dealerId: dealer?.id,
        dealerAgentName: data.dealerAgentName,
        notes: data.notes,
        ...src,
      },
    });
    await tx.plot.update({ where: { id: plot.id }, data: { status: 'booked' } });
    const person = await tx.person.upsert({
      where: { phone: data.clientPhone },
      update: {},
      create: { name: data.clientName, phone: data.clientPhone },
    });
    await tx.ownership.create({ data: { plotId: plot.id, personId: person.id, fromDate: new Date() } });
    return booking.id;
  }

  private async commitPayment(tx: Tx, data: Record<string, any>, src: { sourceMessageId: string; approvedById: string }) {
    if (data.reference) {
      const dup = await tx.payment.findFirst({ where: { reference: { equals: data.reference, mode: 'insensitive' } } });
      if (dup) throw new ConflictException(`Reference ${data.reference} is already recorded (plot ${dup.plotId}).`);
    }
    const rec = await tx.paymentRecord.create({
      data: { plotId: data.plotId, payerName: data.payerName, amount: data.amount, depositDate: data.depositDate ? new Date(data.depositDate) : null, method: data.method, bank: data.bank, reference: data.reference, accountLast4: data.accountLast4, notes: data.notes, ...src },
    });
    if (data.plotId) {
      // apply to the oldest unpaid installment
      const inst = await tx.installment.findFirst({ where: { plotId: data.plotId, paidOn: null }, orderBy: { seq: 'asc' } });
      await tx.payment.create({
        data: {
          plotId: data.plotId,
          installmentId: inst?.id,
          amount: data.amount,
          depositDate: data.depositDate ? new Date(data.depositDate) : new Date(),
          postedDate: new Date(),
          method: data.method ?? 'bank',
          bank: data.bank,
          reference: data.reference,
          source: 'inbox',
        },
      });
      if (inst && data.amount >= inst.amount) {
        await tx.installment.update({ where: { id: inst.id }, data: { paidAmount: inst.amount, paidOn: data.depositDate ? new Date(data.depositDate) : new Date(), postedOn: new Date() } });
      }
    }
    return rec.id;
  }

  private async commitFinanceQuery(tx: Tx, data: Record<string, any>, src: { sourceMessageId: string; approvedById: string }) {
    let waived = false;
    if (data.waiveLateFee) {
      const insts = await tx.installment.findMany({ where: { plotId: data.plotId } });
      const ev = evaluateDues(insts);
      const claimed = data.claimedPaymentDate ? new Date(data.claimedPaymentDate) : null;
      const target =
        ev.wronglyChargedLateFees.find((w) => claimed && w.depositDate && Math.abs(new Date(w.depositDate).getTime() - claimed.getTime()) <= 3 * 86400000) ??
        ev.wronglyChargedLateFees[0];
      if (target) {
        await tx.installment.update({ where: { id: target.installmentId }, data: { lateFeeWaived: true } });
        waived = true;
      }
    }
    const q = await tx.financeQuery.create({
      data: {
        plotId: data.plotId,
        queryType: data.queryType,
        claimedPaymentDate: data.claimedPaymentDate ? new Date(data.claimedPaymentDate) : null,
        claimedAmount: data.claimedAmount,
        description: data.description,
        resolution: data.resolution,
        lateFeeWaived: waived,
        ...src,
      },
    });
    return q.id;
  }
}
