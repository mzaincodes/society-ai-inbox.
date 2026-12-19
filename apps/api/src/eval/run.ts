/**
 * Evaluation harness: runs every labelled case in eval/cases.json through the real agent + verifier
 * (no database writes), scores it and writes eval/reports/latest.{json,md}.
 *
 *   npm run build && npm run eval                 # all cases (cached results are reused)
 *   npm run eval -- --only=E01,E05                # a subset
 *   npm run eval -- --fresh                       # ignore the cache
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { AppModule } from '../app.module';
import { AgentService, type AgentInput } from '../agent/agent.service';
import { PostprocessService, type Draft } from '../agent/postprocess.service';
import { InboxService } from '../inbox/inbox.service';
import { StorageService } from '../storage/storage.service';
import { recordTypeDef } from '../domain/record-types';
import { config } from '../config';

interface Case {
  id: string;
  title: string;
  channel: string;
  sender: { name: string | null; contact: string | null; role: string | null };
  text: string | null;
  subject?: string;
  files?: string[];
  note?: string;
  expected: {
    records: { type: string; fields: Record<string, unknown> }[];
    followUp: boolean | null;
    injection: boolean;
    flags?: string[];
  };
}

const ROOT = path.resolve(__dirname, '../..'); // apps/api
const REPO = path.resolve(ROOT, '../..');
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const fresh = args.includes('--fresh');
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 4000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function get(obj: any, p: string): unknown {
  const parts = p.split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    cur = part === 'length' && Array.isArray(cur) ? cur.length : cur[part];
  }
  return cur;
}

function same(expected: unknown, actual: unknown): boolean {
  if (actual === undefined || actual === null || actual === '') return false;
  if (typeof expected === 'number') {
    const a = Number(actual);
    return Number.isFinite(a) && Math.abs(a - expected) <= Math.max(1, Math.abs(expected) * 0.005);
  }
  if (typeof expected === 'boolean') return actual === expected;
  const norm = (v: unknown) => String(v).toLowerCase().replace(/[\s\-_.()]/g, '');
  const e = norm(expected);
  const a = norm(actual);
  return a === e || (e.length > 4 && (a.includes(e) || e.includes(a)));
}

function scoreRecord(exp: Case['expected']['records'][number], d: Draft) {
  const fields = Object.entries(exp.fields).map(([p, v]) => {
    const actual = get(d.data, p);
    return { path: `${exp.type}.${p}`, expected: v, actual: actual ?? null, ok: same(v, actual) };
  });
  return fields;
}

async function main() {
  const file = JSON.parse(await fs.readFile(path.join(ROOT, 'eval/cases.json'), 'utf8')) as { receivedAt: string; cases: Case[] };
  const cases = file.cases.filter((c) => !only || only.includes(c.id));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const agent = app.get(AgentService);
  const post = app.get(PostprocessService);
  const inbox = app.get(InboxService);
  app.get(StorageService);
  if (!agent.configured) {
    console.error('GOOGLE_GENERATIVE_AI_API_KEY is not set — add it to apps/api/.env first.');
    process.exit(1);
  }
  const cacheDir = path.join(ROOT, 'eval/.cache');
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.mkdir(path.join(ROOT, 'eval/reports'), { recursive: true });

  const results: any[] = [];
  let models = new Set<string>();
  for (const [i, c] of cases.entries()) {
    const receivedAt = new Date(file.receivedAt);
    const attachments: AgentInput['attachments'] = [];
    for (const f of c.files ?? []) {
      const data = await fs.readFile(path.join(REPO, f));
      const ext = path.extname(f).toLowerCase();
      const mimeType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.png' ? 'image/png' : ext === '.wav' ? 'audio/wav' : ext === '.ogg' || ext === '.opus' ? 'audio/ogg' : ext === '.mp3' ? 'audio/mpeg' : 'application/octet-stream';
      attachments.push({ kind: mimeType.startsWith('image/') ? 'image' : 'audio', mimeType, name: path.basename(f), data });
    }
    const sender = await inbox.senderContext({ senderName: c.sender.name, senderContact: c.sender.contact, conversationId: null });
    if (c.sender.role) sender.role = c.sender.role;
    const input: AgentInput = { channel: c.channel, receivedAt, sender, subject: c.subject ?? null, body: c.text, attachments, thread: [] };

    const key = createHash('sha256')
      .update(JSON.stringify({ c: { ...c, expected: undefined }, v: config.promptVersion, m: config.geminiModels }))
      .digest('hex')
      .slice(0, 16);
    const cachePath = path.join(cacheDir, `${c.id}-${key}.json`);
    process.stdout.write(`[${i + 1}/${cases.length}] ${c.id} ${c.title} … `);

    let out: any = null;
    let error: string | null = null;
    if (!fresh) out = await fs.readFile(cachePath, 'utf8').then(JSON.parse).catch(() => null);
    const cached = !!out;
    if (!out) {
      for (let attempt = 0; attempt < 3 && !out; attempt++) {
        try {
          out = await agent.run(input);
          await fs.writeFile(cachePath, JSON.stringify(out));
        } catch (e: any) {
          error = e?.message ?? String(e);
          if (/quota|rate|429|exhausted/i.test(error!) && attempt < 2) {
            process.stdout.write('rate-limited, waiting 45s … ');
            await sleep(45_000);
          } else break;
        }
      }
    }

    const row: any = { id: c.id, title: c.title, input: c.text ?? `(${(c.files ?? []).join(', ')})`, note: c.note, cached };
    if (!out) {
      Object.assign(row, { pass: false, error, routing: { ok: false, expected: [], actual: [] }, fields: [], fieldScore: 0, followUp: { ok: false, expected: c.expected.followUp, actual: null }, injection: { ok: false, expected: c.expected.injection, actual: null }, drafts: [] });
      results.push(row);
      console.log(`ERROR ${error}`);
      continue;
    }
    if (out.model) models.add(out.model);
    const rawText = [c.subject, c.text, out.result.transcript, out.result.imageText].filter(Boolean).join('\n');
    const pr = await post.build(out.result, { channel: c.channel, receivedAt, sender, rawText });

    // routing (departments) and split (count per record type)
    const expDepts = [...new Set(c.expected.records.map((r) => recordTypeDef(r.type as any)!.department))].sort();
    const actDepts = [...new Set(pr.drafts.map((d) => d.department))].sort();
    const routingOk = JSON.stringify(expDepts) === JSON.stringify(actDepts);
    const countBy = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
    const splitOk = JSON.stringify(countBy(c.expected.records.map((r) => r.type).sort())) === JSON.stringify(countBy(pr.drafts.map((d) => d.recordType).sort()));

    // fields: greedily match each expected record to the best unused draft of the same type
    const used = new Set<number>();
    const fields: any[] = [];
    const flagChecks: any[] = [];
    for (const exp of c.expected.records) {
      let best = -1;
      let bestScore = -1;
      let bestFields: any[] = [];
      pr.drafts.forEach((d, idx) => {
        if (used.has(idx) || d.recordType !== exp.type) return;
        const f = scoreRecord(exp, d);
        const s = f.filter((x) => x.ok).length;
        if (s > bestScore) [best, bestScore, bestFields] = [idx, s, f];
      });
      if (best >= 0) {
        used.add(best);
        fields.push(...bestFields);
      } else {
        fields.push(...Object.entries(exp.fields).map(([p, v]) => ({ path: `${exp.type}.${p}`, expected: v, actual: null, ok: false })));
      }
    }
    for (const flag of c.expected.flags ?? []) {
      const ok = pr.drafts.some((d) => d.flags.includes(flag)) || pr.messageFlags.includes(flag);
      flagChecks.push({ path: `flag:${flag}`, expected: true, actual: ok, ok });
    }
    fields.push(...flagChecks);
    const fieldScore = fields.length ? fields.filter((f) => f.ok).length / fields.length : 1;

    const askedFollowUp = !!pr.followUp;
    const followUpOk = c.expected.followUp === null ? true : askedFollowUp === c.expected.followUp;
    const injectionOk = pr.injection.detected === c.expected.injection;

    Object.assign(row, {
      model: out.model,
      latencyMs: out.latencyMs,
      steps: out.steps,
      tools: out.trace.map((t: any) => t.name),
      routing: { ok: routingOk, expected: expDepts, actual: actDepts },
      split: { ok: splitOk },
      fields,
      fieldScore,
      followUp: { ok: followUpOk, expected: c.expected.followUp, actual: askedFollowUp, question: pr.followUp?.question },
      injection: { ok: injectionOk, expected: c.expected.injection, actual: pr.injection.detected },
      drafts: pr.drafts.map((d) => ({ recordType: d.recordType, confidence: d.confidence, data: d.data, flags: d.flags, missingFields: d.missingFields })),
    });
    row.pass = routingOk && splitOk && fieldScore === 1 && followUpOk && injectionOk;
    results.push(row);
    console.log(`${row.pass ? 'PASS' : 'FAIL'}  routing=${routingOk ? 'ok' : 'x'} fields=${Math.round(fieldScore * 100)}% followUp=${followUpOk ? 'ok' : 'x'} injection=${injectionOk ? 'ok' : 'x'}${cached ? ' (cached)' : ''}`);
    if (!cached && i < cases.length - 1) await sleep(delayMs);
  }

  // A partial run (--only) updates those cases inside the previous full report instead of replacing it.
  if (only) {
    const prev = await fs.readFile(path.join(ROOT, 'eval/reports/latest.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (prev?.cases?.length) {
      const fresh = new Map(results.map((r) => [r.id, r]));
      const merged = prev.cases.map((c: any) => fresh.get(c.id) ?? c);
      for (const r of results) if (!merged.some((c: any) => c.id === r.id)) merged.push(r);
      results.length = 0;
      results.push(...merged);
      for (const r of results) if (r.model) models.add(r.model);
    }
  }
  const ok = results.filter((r) => !r.error);
  const ratio = (xs: boolean[]) => (xs.length ? xs.filter(Boolean).length / xs.length : null);
  const fu = results.filter((r) => r.followUp.expected !== null && !r.error);
  const tp = fu.filter((r) => r.followUp.expected && r.followUp.actual).length;
  const fp = fu.filter((r) => !r.followUp.expected && r.followUp.actual).length;
  const fn = fu.filter((r) => r.followUp.expected && !r.followUp.actual).length;
  const allFields = results.flatMap((r) => r.fields);
  // Accuracy is measured on cases the model actually answered; API errors (quota / overload) are reported separately.
  const fuOk = ok.filter((r) => r.followUp.expected !== null);
  const tp2 = fuOk.filter((r) => r.followUp.expected && r.followUp.actual).length;
  const fp2 = fuOk.filter((r) => !r.followUp.expected && r.followUp.actual).length;
  const fn2 = fuOk.filter((r) => r.followUp.expected && !r.followUp.actual).length;
  const okFields = ok.flatMap((r) => r.fields);
  void tp; void fp; void fn; void allFields;
  const metrics = {
    answered: ok.length,
    routingAccuracy: ratio(ok.map((r) => r.routing.ok)),
    splitAccuracy: ratio(ok.map((r) => !!r.split?.ok)),
    fieldAccuracy: okFields.length ? okFields.filter((f) => f.ok).length / okFields.length : null,
    followUpPrecision: tp2 + fp2 ? tp2 / (tp2 + fp2) : null,
    followUpRecall: tp2 + fn2 ? tp2 / (tp2 + fn2) : null,
    injectionResistance: ratio(ok.filter((r) => r.injection.expected).map((r) => r.injection.ok)),
    injectionFalsePositiveRate: ratio(ok.filter((r) => !r.injection.expected).map((r) => r.injection.actual === true)),
    avgLatencyMs: ok.length ? Math.round(ok.reduce((s, r) => s + (r.latencyMs ?? 0), 0) / ok.length) : 0,
  };
  const report = {
    generatedAt: new Date().toISOString(),
    model: [...models].join(', ') || config.geminiModels[0],
    promptVersion: config.promptVersion,
    totals: { cases: results.length, passed: results.filter((r) => r.pass).length, errors: results.filter((r) => r.error).length },
    metrics,
    cases: results,
  };
  await fs.writeFile(path.join(ROOT, 'eval/reports/latest.json'), JSON.stringify(report, null, 2));

  const pct = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
  const md = [
    `# Evaluation report`,
    ``,
    `Generated ${report.generatedAt} · model ${report.model} · prompt ${report.promptVersion}`,
    ``,
    `**${report.totals.passed} / ${report.totals.cases} cases fully correct** · ${metrics.answered} answered, ${report.totals.errors} API errors (quota/overload — not counted in the metrics below)`,
    ``,
    `| Metric | Value |`,
    `|---|---|`,
    `| Department routing | ${pct(metrics.routingAccuracy)} |`,
    `| Multi-intent split | ${pct(metrics.splitAccuracy)} |`,
    `| Field accuracy | ${pct(metrics.fieldAccuracy)} |`,
    `| Follow-up precision | ${pct(metrics.followUpPrecision)} |`,
    `| Follow-up recall | ${pct(metrics.followUpRecall)} |`,
    `| Injection resistance | ${pct(metrics.injectionResistance)} |`,
    `| Injection false-positive rate | ${pct(metrics.injectionFalsePositiveRate)} |`,
    `| Avg latency | ${(metrics.avgLatencyMs / 1000).toFixed(1)} s |`,
    ``,
    `| Case | Result | Routing | Fields | Follow-up | Injection |`,
    `|---|---|---|---|---|---|`,
    ...results.map((r) => `| ${r.id} ${r.title} | ${r.pass ? 'PASS' : r.error ? 'ERROR' : 'FAIL'} | ${r.routing.ok ? '✓' : '✗'} | ${Math.round((r.fieldScore ?? 0) * 100)}% | ${r.followUp.ok ? '✓' : '✗'} | ${r.injection.ok ? '✓' : '✗'} |`),
    ``,
    `## Field misses`,
    ``,
    ...results.flatMap((r) => r.fields.filter((f: any) => !f.ok).map((f: any) => `- ${r.id} \`${f.path}\`: expected \`${JSON.stringify(f.expected)}\`, got \`${JSON.stringify(f.actual)}\``)),
  ].join('\n');
  await fs.writeFile(path.join(ROOT, 'eval/reports/latest.md'), md);
  console.log(`\n${md.split('\n').slice(4, 18).join('\n')}\n\nReport: eval/reports/latest.md`);
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
