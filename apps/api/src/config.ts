import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const uploadDir = process.env.UPLOAD_DIR ?? './uploads';

/** A random secret generated once and kept on the uploads volume, so hosted deploys never need one typed in. */
function persistedSecret(name: string): string {
  const file = path.join(uploadDir, '.secrets.json');
  let store: Record<string, string> = {};
  try {
    store = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* first start */
  }
  if (!store[name]) {
    store[name] = crypto.randomBytes(24).toString('hex');
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(store), { mode: 0o600 });
    } catch {
      /* read-only disk: the secret lasts until the next restart */
    }
  }
  return store[name];
}

const jwtEnv = process.env.JWT_SECRET;

const list = (v: string | undefined, d: string) => (v ?? d).split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: parseInt(process.env.PORT ?? '4000', 10),
  /** Missing, "auto" or a placeholder value → generated and persisted (never a guessable default). */
  jwtSecret: !jwtEnv || jwtEnv === 'auto' || /change-me/.test(jwtEnv) ? persistedSecret('jwtSecret') : jwtEnv,
  uploadDir,
  googleApiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY ?? '',
  /** Tried in order; on 429 / 404 / 5xx the next model is used. */
  geminiModels: list(process.env.GEMINI_MODELS, 'gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite'),
  temperature: process.env.LLM_TEMPERATURE ? parseFloat(process.env.LLM_TEMPERATURE) : undefined,
  maxAgentSteps: parseInt(process.env.MAX_AGENT_STEPS ?? '6', 10),
  /** Whole agent run per model; on timeout the next model is tried. */
  llmTimeoutMs: parseInt(process.env.LLM_TIMEOUT_MS ?? '120000', 10),
  /** Empty = no auth (local only). "auto" = generated, persisted, and shown to signed-in staff on the MCP page. */
  mcpToken: process.env.MCP_TOKEN === 'auto' ? persistedSecret('mcpToken') : (process.env.MCP_TOKEN ?? ''),
  promptVersion: 'v1.5',
};
