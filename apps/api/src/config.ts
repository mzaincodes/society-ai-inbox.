import 'dotenv/config';

const list = (v: string | undefined, d: string) => (v ?? d).split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: parseInt(process.env.PORT ?? '4000', 10),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',
  googleApiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY ?? '',
  /** Tried in order; on 429 / 404 / 5xx the next model is used. */
  geminiModels: list(process.env.GEMINI_MODELS, 'gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite'),
  temperature: process.env.LLM_TEMPERATURE ? parseFloat(process.env.LLM_TEMPERATURE) : undefined,
  maxAgentSteps: parseInt(process.env.MAX_AGENT_STEPS ?? '6', 10),
  /** Whole agent run per model; on timeout the next model is tried. */
  llmTimeoutMs: parseInt(process.env.LLM_TIMEOUT_MS ?? '120000', 10),
  mcpToken: process.env.MCP_TOKEN ?? '',
  promptVersion: 'v1.5',
};
