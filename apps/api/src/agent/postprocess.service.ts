import { Injectable } from '@nestjs/common';
import { ToolsService } from '../tools/tools.service';
import { nameSimilarity } from '../common/fuzzy';
import { detectInjection } from '../common/injection';
import { findDayMonthDates, normalizeCnic, normalizeIsoDate, normalizePhone, normalizePlotId, parseAmountPKR, toLac } from '../common/normalize';
import { COMPLAINT_CATEGORIES, DepartmentKey, isEmpty, missingRequired, recordTypeDef, RECORD_TYPES, RecordTypeKey } from '../domain/record-types';
import type { Availability, PlotOption } from '../common/replies';
import type { SubmitResult } from './schema';
import type { SenderContext } from './prompt';

export type CheckLevel = 'ok' | 'info' | 'warn' | 'error';
export interface Check {
  level: CheckLevel;
  label: string;
  detail?: string;
  source?: 'db' | 'rule' | 'message' | 'sender';
}

export interface Draft {
  department: DepartmentKey;
  recordType: RecordTypeKey;
  data: Record<string, any>;
  confidence: number;
  evidence: string[];
  checks: Check[];
  flags: string[];
  missingFields: string[];
  /** Lead only: available plots matching the enquiry, used for the chat reply (not saved) */
  availability?: Availability;
}

export interface PostResult {
  drafts: Draft[];
  followUp: { question: string; missingFields: string[] } | null;
  messageFlags: string[];
  injection: { detected: boolean; notes: string[] };
}

export interface PostContext {
  channel: string;
  receivedAt: Date;
  sender: SenderContext;
  rawText: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const money = (n: number) => (n >= 100_000 ? `PKR ${n.toLocaleString("en-PK")} (${toLac(n)})` : `PKR ${n.toLocaleString("en-PK")}`);

/** "75" with max "80 lac" → apply the max's unit to the min. */
function amountWithUnitFallback(text: string | undefined, sibling: string | undefined): number | null {
  const v = parseAmountPKR(text);
  if (v === null) return null;
  if (v < 1000 && sibling) {
    const s = parseAmountPKR(sibling);
    const sNum = parseFloat(String(sibling).replace(/[^\d.]/g, ''));
    if (s && sNum && s / sNum >= 1000) return Math.round(v * (s / sNum));
  }
  return v;
}

/** Key that identifies "the same real-world record" — two drafts with the same key are merged. */
function draftKey(d: Draft): string | null {
  const p = d.data.plotId;
  switch (d.recordType) {
    case 'RecoveryCase':
    case 'Booking':
    case 'TransferRequest':
    case 'PossessionRequest':
      return p ? `${d.recordType}:${p}` : null;
    case 'FinanceQuery':
      return p ? `${d.recordType}:${p}:${d.data.queryType}` : null;
    case 'Complaint':
      return `${d.recordType}:${p ?? d.data.location ?? ''}:${d.data.category}`;
    case 'PaymentRecord':
      return d.data.reference ? `${d.recordType}:ref:${String(d.data.reference).toLowerCase()}` : d.data.amount && d.data.depositDate ? `${d.recordType}:${p ?? ''}:${d.data.amount}:${d.data.depositDate}` : null;
    case 'Lead':
      return d.data.phone ? `${d.recordType}:${d.data.phone}` : null;
    default:
      return null;
  }
}

/** The model occasionally emits the same record twice (e.g. once with promises, once without). Merge them. */
export function mergeDuplicateDrafts(drafts: Draft[]): Draft[] {
  const out: Draft[] = [];
  const byKey = new Map<string, Draft>();
  for (const d of drafts) {
    const key = draftKey(d);
    const prev = key ? byKey.get(key) : undefined;
    if (!prev) {
      out.push(d);
      if (key) byKey.set(key, d);
      continue;
    }
    for (const [k, v] of Object.entries(d.data)) {
      const cur = prev.data[k];
      if (Array.isArray(v) && (!Array.isArray(cur) || v.length > cur.length)) prev.data[k] = v;
      else if (isEmpty(cur) && !isEmpty(v)) prev.data[k] = v;
    }
    prev.confidence = Math.max(prev.confidence, d.confidence);
    prev.evidence = [...new Set([...prev.evidence, ...d.evidence])];
    const seen = new Set(prev.checks.map((c) => c.label));
    prev.checks.push(...d.checks.filter((c) => !seen.has(c.label)));
    prev.flags = [...new Set([...prev.flags, ...d.flags])];
    prev.missingFields = prev.missingFields.filter((f) => isEmpty(prev.data[f]));
  }
  return out;
}

@Injectable()
export class PostprocessService {
  constructor(private readonly tools: ToolsService) {}

  async build(r: SubmitResult, ctx: PostContext): Promise<PostResult> {
    let drafts: Draft[] = [];
    const ownPlots = ctx.sender.knownPerson?.plots ?? [];
    const singleOwnPlot = ownPlots.length === 1 ? ownPlots[0] : null;

    for (const x of r.bookings ?? []) drafts.push(await this.booking(x, ctx));
    for (const x of r.payments ?? []) drafts.push(await this.payment(x, ctx, singleOwnPlot));
    for (const x of r.financeQueries ?? []) drafts.push(await this.financeQuery(x, ctx, singleOwnPlot));
    for (const x of r.recoveryUpdates ?? []) drafts.push(await this.recovery(x));
    for (const x of r.complaints ?? []) drafts.push(await this.complaint(x, ctx, singleOwnPlot));
    for (const x of r.leads ?? []) drafts.push(await this.lead(x, ctx));
    for (const x of r.transferRequests ?? []) drafts.push(await this.transfer(x));
    for (const x of r.possessionRequests ?? []) drafts.push(await this.possession(x));

    drafts = mergeDuplicateDrafts(drafts);

    // confidence adjustment from checks
    for (const d of drafts) {
      const warns = d.checks.filter((c) => c.level === 'warn').length;
      const errs = d.checks.filter((c) => c.level === 'error').length;
      d.confidence = Math.max(0.05, Math.min(1, +(d.confidence - warns * 0.1 - errs * 0.25 - d.missingFields.length * 0.1).toFixed(2)));
    }

    // ── injection: LLM verdict + heuristic layer ──
    const heuristics = detectInjection(ctx.rawText);
    const injectionNotes = [...(r.injectionNotes ? [r.injectionNotes] : []), ...heuristics.map((h) => `${h.pattern}: “${h.match}”`)];
    const injectionDetected = r.injectionDetected || heuristics.length > 0;
    const messageFlags: string[] = [];
    if (injectionDetected) messageFlags.push('possible_prompt_injection');
    for (const d of drafts) for (const f of d.flags) if (!messageFlags.includes(f)) messageFlags.push(f);

    // ── follow-up ──
    const allMissing = drafts.flatMap((d) => d.missingFields.map((m) => `${d.recordType}.${m}`));
    let followUp: PostResult['followUp'] = null;
    if (r.followUp?.needed && r.followUp.question) {
      followUp = { question: r.followUp.question.trim(), missingFields: [...new Set([...(r.followUp.missingFields ?? []), ...allMissing])] };
    } else if (allMissing.length) {
      followUp = { question: this.templateQuestion(drafts, r.language), missingFields: allMissing };
    }
    // a follow-up that asks about nothing missing (all drafts complete) is still allowed when the LLM flagged ambiguity
    return { drafts, followUp, messageFlags, injection: { detected: injectionDetected, notes: injectionNotes } };
  }

  templateQuestion(drafts: Draft[], language: string): string {
    const urdu = language !== 'english';
    const asks: string[] = [];
    for (const d of drafts) {
      const def = recordTypeDef(d.recordType)!;
      for (const m of d.missingFields) {
        const f = def.fields.find((x) => x.key === m);
        const phrase = urdu ? f?.askUr ?? f?.label ?? m : f?.askEn ?? f?.label ?? m;
        if (!asks.includes(phrase)) asks.push(phrase);
      }
    }
    if (urdu) return `Shukriya! Record mukammal karne ke liye ${asks.join(' aur ')} bata dein.`;
    return `Thank you! To complete the record, please share ${asks.join(' and ')}.`;
  }

  private base(type: RecordTypeKey, confidence: number | undefined, evidence?: string[]): Draft {
    return { department: RECORD_TYPES[type].department as DepartmentKey, recordType: type, data: {}, confidence: confidence ?? 0.7, evidence: evidence ?? [], checks: [], flags: [], missingFields: [] };
  }

  private finish(d: Draft): Draft {
    // drop empty keys
    for (const k of Object.keys(d.data)) if (d.data[k] === undefined) delete d.data[k];
    d.missingFields = [...new Set([...d.missingFields, ...missingRequired(d.recordType, d.data)])];
    return d;
  }

  /** Resolve a plot id against the DB, adding checks. Returns the plot lookup. */
  private async resolvePlot(d: Draft, raw: string | undefined, opts: { fallback?: string | null; fallbackLabel?: string } = {}) {
    let plotId = normalizePlotId(raw);
    if (!plotId && opts.fallback) {
      plotId = opts.fallback;
      d.checks.push({ level: 'info', label: `Plot ${plotId} taken from ${opts.fallbackLabel ?? 'sender profile'}`, source: 'sender' });
    }
    if (!plotId) return null;
    const plot: any = await this.tools.getPlot(plotId);
    if (!plot.found) {
      d.checks.push({ level: 'error', label: `Plot ${plotId} not found`, detail: plot.error, source: 'db' });
      d.flags.push('plot_not_found');
      d.missingFields.push('plotId');
      d.data.plotId = plotId;
      return null;
    }
    d.data.plotId = plot.plotId;
    return plot;
  }

  // ───────────────────────── Sales ─────────────────────────
  private async booking(x: NonNullable<SubmitResult['bookings']>[number], ctx: PostContext): Promise<Draft> {
    const d = this.base('Booking', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId);
    if (plot) {
      if (plot.status === 'available') d.checks.push({ level: 'ok', label: `Plot ${plot.plotId} is available`, detail: `${plot.sizeMarla} marla · list price ${money(plot.listPrice)}`, source: 'db' });
      else {
        d.checks.push({ level: 'error', label: `Plot ${plot.plotId} is already ${plot.status}`, detail: plot.owner ? `Owner: ${plot.owner.name}` : undefined, source: 'db' });
        d.flags.push('plot_not_available');
      }
      if (x.sizeMarla && x.sizeMarla !== plot.sizeMarla) {
        d.checks.push({ level: 'warn', label: `Size mismatch: message says ${x.sizeMarla} marla, plot is ${plot.sizeMarla} marla`, source: 'db' });
        d.flags.push('size_mismatch');
      } else if (x.sizeMarla) d.checks.push({ level: 'ok', label: `Size ${plot.sizeMarla} marla matches`, source: 'db' });
      d.data.sizeMarla = plot.sizeMarla;
    } else if (x.sizeMarla) d.data.sizeMarla = x.sizeMarla;

    d.data.clientName = x.clientName?.trim() || undefined;
    const phone = normalizePhone(x.clientPhone);
    if (x.clientPhone && !phone) d.checks.push({ level: 'warn', label: `Phone "${x.clientPhone}" is not a valid Pakistani number`, source: 'rule' });
    d.data.clientPhone = phone ?? undefined;
    if (phone) {
      const dup: any = await this.tools.checkDuplicates({ phone });
      if (dup.existingPerson) {
        const sim = nameSimilarity(dup.existingPerson.name, d.data.clientName);
        d.checks.push({ level: sim >= 0.8 || !d.data.clientName ? 'info' : 'warn', label: `Existing client on file: ${dup.existingPerson.name}`, detail: dup.existingPerson.plots.length ? `Owns ${dup.existingPerson.plots.join(', ')}` : 'No plots yet', source: 'db' });
      }
    }

    const total = parseAmountPKR(x.totalPriceText);
    const token = parseAmountPKR(x.tokenAmountText);
    d.data.totalPrice = total ?? undefined;
    d.data.tokenAmount = token ?? undefined;
    d.data.tokenMethod = x.tokenMethod;
    if (total && plot?.listPrice) {
      const dev = (total - plot.listPrice) / plot.listPrice;
      if (Math.abs(dev) > 0.1) d.checks.push({ level: 'warn', label: `Agreed price ${toLac(total)} differs from list price ${toLac(plot.listPrice)} by ${Math.round(dev * 100)}%`, source: 'db' });
      else d.checks.push({ level: 'ok', label: `Price ${toLac(total)} is in line with list price ${toLac(plot.listPrice)}`, source: 'db' });
    }
    if (total && token && token >= total) d.checks.push({ level: 'error', label: 'Token amount is not less than the total price', source: 'rule' });
    if (x.planMonths) d.data.planMonths = x.planMonths;
    if (total && token && x.planMonths) {
      d.data.monthlyInstallment = Math.round((total - token) / x.planMonths);
      d.checks.push({ level: 'info', label: `Monthly installment ≈ ${money(d.data.monthlyInstallment)}`, detail: `(${toLac(total)} − ${toLac(token)}) ÷ ${x.planMonths} months — derived`, source: 'rule' });
    }

    // dealer
    let dealerName = x.dealerName?.trim();
    let agent = x.dealerAgentName?.trim();
    if (!dealerName && ctx.sender.dealer) {
      dealerName = ctx.sender.dealer.name;
      d.checks.push({ level: 'info', label: `Dealer taken from sender profile: ${dealerName}`, source: 'sender' });
    }
    if (dealerName || agent) {
      const res: any = await this.tools.findDealer(dealerName || agent!);
      const best = res.matches[0];
      if (best && best.score >= 0.75) {
        d.data.dealerName = best.name;
        const agentOk = agent ? best.agents.some((a: string) => nameSimilarity(a, agent) >= 0.8) : true;
        d.checks.push({ level: agentOk ? 'ok' : 'warn', label: `Registered dealer: ${best.name}`, detail: agent ? (agentOk ? `Agent ${agent} ✓` : `Agent "${agent}" is not listed for ${best.name} (${best.agents.join(', ')})`) : undefined, source: 'db' });
      } else {
        d.data.dealerName = dealerName;
        d.checks.push({ level: 'warn', label: `Dealer "${dealerName ?? agent}" is not registered`, source: 'db' });
        d.flags.push('unknown_dealer');
      }
    }
    d.data.dealerAgentName = agent;
    d.data.notes = x.notes;

    if (d.data.plotId) {
      const dup: any = await this.tools.checkDuplicates({ plotId: d.data.plotId, recordType: 'Booking' });
      if (dup.recentRecordsForPlot?.length) d.checks.push({ level: 'warn', label: `Another booking draft for ${d.data.plotId} exists`, detail: dup.recentRecordsForPlot.map((r: any) => `${r.status} · ${r.createdAt}`).join('; '), source: 'db' });
    }
    return this.finish(d);
  }

  // ───────────────────────── Finance ─────────────────────────
  private async payment(x: NonNullable<SubmitResult['payments']>[number], ctx: PostContext, ownPlot: string | null): Promise<Draft> {
    const d = this.base('PaymentRecord', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId, { fallback: ownPlot });
    d.data.payerName = x.payerName ?? (plot?.owner?.name || undefined);
    d.data.amount = parseAmountPKR(x.amountText) ?? undefined;
    const dd = normalizeIsoDate(x.depositDate);
    d.data.depositDate = dd.date ?? undefined;
    d.data.method = x.method;
    d.data.bank = x.bank;
    d.data.reference = x.reference?.trim() || undefined;
    d.data.accountLast4 = x.accountLast4;
    d.data.notes = x.notes;
    if (dd.date && new Date(dd.date) > new Date(ctx.receivedAt.getTime() + 86400000)) d.checks.push({ level: 'warn', label: `Deposit date ${dd.date} is in the future`, source: 'rule' });
    if (d.data.reference) {
      const ref: any = await this.tools.findPaymentByReference(d.data.reference);
      if (ref.alreadyRecorded) {
        d.checks.push({ level: 'error', label: `Duplicate slip: reference ${d.data.reference} is already recorded`, detail: ref.ledgerPayment ? `Plot ${ref.ledgerPayment.plotId}, ${money(ref.ledgerPayment.amount)}, deposited ${ref.ledgerPayment.depositDate}` : 'Approved earlier', source: 'db' });
        d.flags.push('duplicate_payment');
      } else d.checks.push({ level: 'ok', label: `Reference ${d.data.reference} not used before`, source: 'db' });
    }
    if (plot && d.data.amount) {
      const dues: any = await this.tools.getDues(plot.plotId);
      if (dues.found) {
        const monthly = dues.monthlyInstallment;
        if (Math.abs(d.data.amount - monthly) <= 1) d.checks.push({ level: 'ok', label: `Amount matches the monthly installment of ${plot.plotId}`, detail: money(monthly), source: 'db' });
        else if (d.data.amount % monthly === 0) d.checks.push({ level: 'info', label: `Amount covers ${d.data.amount / monthly} installments of ${money(monthly)}`, source: 'db' });
        else d.checks.push({ level: 'info', label: `Monthly installment for ${plot.plotId} is ${money(monthly)}`, detail: dues.overdueCount ? `${dues.overdueCount} overdue (${money(dues.overdueAmount)})` : 'No overdue installments', source: 'db' });
      }
    }
    if (!d.data.plotId && ctx.channel === 'sms') d.checks.push({ level: 'info', label: 'Bank SMS does not name a plot — staff to match the payment', source: 'rule' });
    return this.finish(d);
  }

  private async financeQuery(x: NonNullable<SubmitResult['financeQueries']>[number], ctx: PostContext, ownPlot: string | null): Promise<Draft> {
    const d = this.base('FinanceQuery', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId, { fallback: ownPlot });
    d.data.queryType = x.queryType;
    d.data.description = x.description;
    let cd = normalizeIsoDate(x.claimedPaymentDate);
    if (!cd.date && (x.queryType === 'late_fee_dispute' || x.queryType === 'payment_not_reflected')) {
      // the model sometimes leaves the date only in the description — recover it deterministically
      const found = findDayMonthDates(`${x.description ?? ''}\n${ctx.rawText}`, ctx.receivedAt, { past: true });
      if (found.length) {
        cd = { date: found[0], approximate: false };
        d.checks.push({ level: 'info', label: `Payment date read from the message: ${found[0]}`, source: 'message' });
      }
    }
    d.data.claimedPaymentDate = cd.date ?? undefined;
    d.data.claimedAmount = parseAmountPKR(x.claimedAmountText) ?? undefined;

    if (plot && (x.queryType === 'late_fee_dispute' || x.queryType === 'payment_not_reflected')) {
      const dues: any = await this.tools.getDues(plot.plotId);
      const pays: any = await this.tools.getPayments(plot.plotId, 12);
      const claimed = cd.date ? new Date(cd.date) : null;
      const near = claimed ? pays.payments.find((p: any) => Math.abs(new Date(p.depositDate).getTime() - claimed.getTime()) <= 3 * 86400000) : null;
      if (near) d.checks.push({ level: 'ok', label: `Payment found: ${money(near.amount)} deposited ${near.depositDate}`, detail: `Posted by bank ${near.postedDate ?? '—'} · ${near.bank ?? near.method} · ref ${near.reference ?? '—'}`, source: 'db' });
      else if (claimed) {
        d.checks.push({ level: 'warn', label: `No payment found near ${cd.date}`, detail: 'Ask the sender for the deposit slip', source: 'db' });
        d.flags.push('payment_not_found');
      }
      const wrong = (dues.wronglyChargedLateFees ?? []) as any[];
      // Only propose a waiver for a late-fee dispute, and only for the installment the sender is talking about
      // (without a date: only if there is exactly one mistaken late fee on the plot).
      const relevant =
        x.queryType !== 'late_fee_dispute'
          ? []
          : claimed
            ? wrong.filter((w) => Math.abs(new Date(w.depositDate).getTime() - claimed.getTime()) <= 3 * 86400000)
            : wrong.length === 1
              ? wrong
              : [];
      if (relevant.length) {
        const w = relevant[0];
        d.data.resolution = `${w.reason} Recommend waiving the late fee of ${money(w.lateFee)} on installment #${w.seq} (due ${w.dueDate}).`;
        d.data.waiveLateFee = true;
        d.data.claimedAmount = d.data.claimedAmount ?? undefined;
        d.checks.push({ level: 'ok', label: `Late fee charged by mistake — recommend waiver of ${money(w.lateFee)}`, detail: w.reason, source: 'rule' });
      } else if (near) {
        const inst = (dues.recentInstallments ?? []).find((i: any) => i.depositDate === near.depositDate);
        if (inst && inst.lateFee > 0) {
          d.data.resolution = `Late fee of ${money(inst.lateFee)} is valid: deposit ${near.depositDate} was after the grace period for the installment due ${inst.dueDate}.`;
          d.data.waiveLateFee = false;
          d.checks.push({ level: 'info', label: 'Late fee appears valid under the rules', detail: d.data.resolution, source: 'rule' });
        } else {
          d.checks.push({ level: 'info', label: 'No late fee found on the matching installment', source: 'db' });
        }
      }
    } else if (plot) {
      d.checks.push({ level: 'ok', label: `Plot ${plot.plotId} found`, detail: plot.owner ? `Owner ${plot.owner.name}` : undefined, source: 'db' });
    }
    if (plot?.owner && ctx.sender.knownPerson && nameSimilarity(plot.owner.name, ctx.sender.knownPerson.name) < 0.8) {
      d.checks.push({ level: 'warn', label: `Sender (${ctx.sender.knownPerson.name}) is not the registered owner of ${plot.plotId} (${plot.owner.name})`, source: 'db' });
    }
    return this.finish(d);
  }

  // ───────────────────────── Recovery ─────────────────────────
  private async recovery(x: NonNullable<SubmitResult['recoveryUpdates']>[number]): Promise<Draft> {
    const d = this.base('RecoveryCase', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId);
    let overdueTotal = 0;
    if (plot) {
      if (x.ownerName && plot.owner) {
        const sim = nameSimilarity(x.ownerName, plot.owner.name);
        if (sim >= 0.8) d.checks.push({ level: 'ok', label: `Owner verified: ${plot.owner.name}`, source: 'db' });
        else {
          d.checks.push({ level: 'warn', label: `Owner mismatch: message says "${x.ownerName}", ledger says "${plot.owner.name}"`, source: 'db' });
          d.flags.push('owner_mismatch');
        }
      }
      d.data.ownerName = plot.owner?.name ?? x.ownerName;
      const dues: any = await this.tools.getDues(plot.plotId);
      if (dues.found) {
        d.data.overdueCount = dues.overdueCount;
        d.data.overdueAmount = dues.overdueAmount;
        overdueTotal = dues.overdueAmount + (dues.overdueLateFees ?? 0);
        if (x.overdueInstallmentsStated !== undefined && x.overdueInstallmentsStated !== dues.overdueCount) {
          d.checks.push({ level: 'warn', label: `Message says ${x.overdueInstallmentsStated} installments due; ledger shows ${dues.overdueCount}`, source: 'db' });
        } else {
          d.checks.push({ level: 'ok', label: `${dues.overdueCount} overdue installments confirmed`, detail: `${money(dues.overdueAmount)} + late fees ${money(dues.overdueLateFees ?? 0)}`, source: 'db' });
        }
        if (dues.isDefaulter) d.checks.push({ level: 'info', label: 'Defaulter (3+ overdue installments)', source: 'rule' });
      }
    } else {
      d.data.ownerName = x.ownerName;
      d.data.overdueCount = x.overdueInstallmentsStated;
    }
    const promises = (x.promises ?? []).map((p) => {
      const dt = normalizeIsoDate(p.dueDate);
      return { amount: parseAmountPKR(p.amountText) ?? undefined, isRemainder: !!p.isRemainder, dueDate: dt.date ?? undefined, isApproximate: p.isApproximate || dt.approximate, description: p.description };
    });
    const fixed = promises.filter((p) => !p.isRemainder).reduce((s, p) => s + (p.amount ?? 0), 0);
    for (const p of promises) {
      if (p.isRemainder && !p.amount && overdueTotal) {
        p.amount = Math.max(0, overdueTotal - fixed);
        p.description = p.description ?? 'Remaining balance';
        d.checks.push({ level: 'info', label: `Remaining balance computed: ${money(p.amount)}`, detail: `Overdue incl. late fees ${money(overdueTotal)} − promised ${money(fixed)}`, source: 'rule' });
      }
    }
    if (promises.length) d.data.promises = promises.map(({ isRemainder, ...rest }) => ({ ...rest, description: rest.description ?? (isRemainder ? 'Remaining balance' : undefined) }));
    d.data.notes = x.notes;
    return this.finish(d);
  }

  // ───────────────────────── Customer service ─────────────────────────
  private async complaint(x: NonNullable<SubmitResult['complaints']>[number], ctx: PostContext, ownPlot: string | null): Promise<Draft> {
    const d = this.base('Complaint', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId, { fallback: x.location ? null : ownPlot });
    // a missing plot on a complaint is not fatal if we have a location
    if (!plot && d.flags.includes('plot_not_found') && x.location) d.missingFields = d.missingFields.filter((m) => m !== 'plotId');
    d.data.category = COMPLAINT_CATEGORIES.includes(x.category) ? x.category : 'other';
    d.data.description = x.description;
    d.data.location = x.location ?? (plot ? `Street of plot ${plot.plotId}${plot.street ? ` (${plot.street}, Block ${plot.block})` : ''}` : undefined);
    const rs = normalizeIsoDate(x.reportedSince);
    d.data.reportedSince = rs.date ?? undefined;
    d.data.priority = x.priority ?? (['security', 'sewerage', 'electricity', 'gas', 'water'].includes(d.data.category) ? 'high' : 'medium');
    if (plot) d.checks.push({ level: 'ok', label: `Location linked to plot ${plot.plotId}`, detail: plot.street ? `${plot.street}, Block ${plot.block}` : undefined, source: 'db' });
    if (rs.date) {
      const days = Math.round((ctx.receivedAt.getTime() - new Date(rs.date).getTime()) / 86400000);
      if (days >= 7) d.checks.push({ level: 'info', label: `Open for ~${days} days`, detail: 'Older than one week — consider raising priority', source: 'rule' });
    }
    return this.finish(d);
  }

  // ───────────────────────── Marketing ─────────────────────────
  private async lead(x: NonNullable<SubmitResult['leads']>[number], ctx: PostContext): Promise<Draft> {
    const d = this.base('Lead', x.confidence, x.evidence);
    d.data.name = x.name?.trim() || undefined;
    const phone = normalizePhone(x.phone);
    if (x.phone && !phone) d.checks.push({ level: 'warn', label: `Phone "${x.phone}" is not a valid Pakistani number`, source: 'rule' });
    d.data.phone = phone ?? undefined;
    d.data.source = x.source ?? (ctx.channel === 'chat' ? 'whatsapp' : undefined);
    d.data.sizeMarla = x.sizeMarla;
    d.data.blockPreference = x.blockPreference ? x.blockPreference.toUpperCase().replace(/BLOCK/i, '').trim().slice(0, 1) : undefined;
    let min = amountWithUnitFallback(x.budgetMinText, x.budgetMaxText);
    let max = amountWithUnitFallback(x.budgetMaxText, x.budgetMinText);
    if (min !== null && max === null) max = min;
    if (max !== null && min === null) min = max;
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    d.data.budgetMin = min ?? undefined;
    d.data.budgetMax = max ?? undefined;
    d.data.callbackRequested = x.callbackRequested ?? false;
    d.data.notes = [x.notes, x.budgetIsApproximate ? 'Budget is approximate' : null].filter(Boolean).join(' · ') || undefined;

    if (phone) {
      const dup: any = await this.tools.checkDuplicates({ phone });
      if (dup.existingLeads?.length) {
        d.checks.push({ level: 'warn', label: `Existing lead with this phone: ${dup.existingLeads[0].name}`, detail: `Status ${dup.existingLeads[0].status}, since ${dup.existingLeads[0].createdAt}`, source: 'db' });
        d.flags.push('duplicate_lead');
      }
      if (dup.existingPerson) d.checks.push({ level: 'info', label: `Already a customer: ${dup.existingPerson.name}`, detail: dup.existingPerson.plots.join(', ') || undefined, source: 'db' });
      if (!dup.existingLeads?.length && !dup.existingPerson) d.checks.push({ level: 'ok', label: 'New contact — no duplicate lead', source: 'db' });
    }
    if (d.data.sizeMarla || d.data.blockPreference || d.data.budgetMax) {
      const maxPrice = d.data.budgetMax ? Math.round(d.data.budgetMax * 1.05) : undefined;
      const res: any = await this.tools.searchPlots({ block: d.data.blockPreference, sizeMarla: d.data.sizeMarla, status: 'available', maxPrice, limit: 5 });
      const pick = (plots: any[]): PlotOption[] => plots.map((p) => ({ plotId: p.plotId, sizeMarla: p.sizeMarla, listPrice: p.listPrice }));
      const describe = (plots: PlotOption[]) => plots.map((p) => `${p.plotId} (${p.sizeMarla} marla, ${toLac(p.listPrice)})`).join(', ');
      if (res.plots.length) {
        d.data.suggestedPlots = res.plots.slice(0, 5).map((p: any) => p.plotId);
        d.checks.push({ level: 'info', label: `${res.total} matching available plot${res.total === 1 ? '' : 's'}`, detail: describe(pick(res.plots.slice(0, 5))), source: 'db' });
      } else d.checks.push({ level: 'info', label: 'No available plots match the size/budget right now', source: 'db' });

      // The reply to the sender uses the exact budget (staff suggestions above allow 5% over it)
      const budget = d.data.budgetMax as number | undefined;
      const exact: any = budget ? await this.tools.searchPlots({ block: d.data.blockPreference, sizeMarla: d.data.sizeMarla, status: 'available', maxPrice: budget, limit: 5 }) : res;
      d.availability = { block: d.data.blockPreference, sizeMarla: d.data.sizeMarla, budgetMax: budget, total: exact.total, plots: pick(exact.plots.slice(0, 5)) };
      if (!exact.total) {
        // nearest options: same size and budget in any block, else the cheapest above the budget
        if (d.data.blockPreference) {
          const alt: any = await this.tools.searchPlots({ sizeMarla: d.data.sizeMarla, status: 'available', maxPrice: budget, limit: 4 });
          if (alt.plots.length) d.availability.alternatives = { relaxed: 'block', plots: pick(alt.plots) };
        }
        if (!d.availability.alternatives && budget) {
          const alt: any = await this.tools.searchPlots({ block: d.data.blockPreference, sizeMarla: d.data.sizeMarla, status: 'available', minPrice: budget + 1, limit: 25 });
          const cheapest = [...alt.plots].sort((a, b) => a.listPrice - b.listPrice).slice(0, 4);
          if (cheapest.length) d.availability.alternatives = { relaxed: 'budget', plots: pick(cheapest) };
        }
        if (d.availability.alternatives && !res.plots.length) {
          d.checks.push({ level: 'info', label: d.availability.alternatives.relaxed === 'block' ? 'Nearest options in other blocks' : 'Nearest options above budget', detail: describe(d.availability.alternatives.plots), source: 'db' });
        }
      }
    }
    return this.finish(d);
  }

  // ───────────────────────── Transfer & possession ─────────────────────────
  private async transfer(x: NonNullable<SubmitResult['transferRequests']>[number]): Promise<Draft> {
    const d = this.base('TransferRequest', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId);
    d.data.fromOwnerName = plot?.owner?.name ?? x.fromOwnerName;
    if (plot?.owner && x.fromOwnerName && nameSimilarity(plot.owner.name, x.fromOwnerName) < 0.8) {
      d.checks.push({ level: 'warn', label: `Current owner on file is ${plot.owner.name}, message says ${x.fromOwnerName}`, source: 'db' });
      d.flags.push('owner_mismatch');
    } else if (plot?.owner) d.checks.push({ level: 'ok', label: `Current owner: ${plot.owner.name}`, source: 'db' });
    d.data.toPersonName = x.toPersonName;
    const cnic = normalizeCnic(x.toPersonCnic);
    if (x.toPersonCnic && !cnic) d.checks.push({ level: 'warn', label: `CNIC "${x.toPersonCnic}" is not 13 digits`, source: 'rule' });
    d.data.toPersonCnic = cnic ?? undefined;
    d.data.toPersonPhone = normalizePhone(x.toPersonPhone) ?? undefined;
    d.data.reason = x.reason;
    d.data.notes = x.notes;
    if (plot) {
      const dues: any = await this.tools.getDues(plot.plotId);
      if (dues.found && dues.overdueCount > 0) {
        d.checks.push({ level: 'warn', label: `${dues.overdueCount} overdue installments (${money(dues.overdueAmount)}) — must be cleared before transfer`, source: 'rule' });
        d.flags.push('dues_outstanding');
      } else if (dues.found) d.checks.push({ level: 'ok', label: 'No overdue installments', source: 'db' });
    }
    return this.finish(d);
  }

  private async possession(x: NonNullable<SubmitResult['possessionRequests']>[number]): Promise<Draft> {
    const d = this.base('PossessionRequest', x.confidence, x.evidence);
    const plot = await this.resolvePlot(d, x.plotId);
    d.data.ownerName = plot?.owner?.name ?? x.ownerName;
    d.data.requestedDate = normalizeIsoDate(x.requestedDate).date ?? undefined;
    d.data.notes = x.notes;
    if (plot) {
      const dues: any = await this.tools.getDues(plot.plotId);
      if (dues.found) {
        const remaining = dues.totalInstallments - dues.paidCount;
        d.data.duesCleared = dues.overdueCount === 0 && remaining === 0;
        d.checks.push({
          level: dues.overdueCount ? 'warn' : remaining ? 'info' : 'ok',
          label: dues.overdueCount ? `${dues.overdueCount} overdue installments` : remaining ? `${remaining} future installments remaining` : 'All dues cleared',
          detail: 'Possession is normally handed over after full payment',
          source: 'db',
        });
      }
    }
    return this.finish(d);
  }
}

export { isEmpty, iso };
