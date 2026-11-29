import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getAIConfig, readApiKey } from '@/lib/ai/config';
import { generateApiFlowInvestigation } from '@/lib/investigation/generators/api-flow-investigator';

const KEYS = ['NODE_ENV', 'AI_PROVIDER', 'DEFAULT_LLM_PROVIDER', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'];

describe('AI provider config', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
    (process.env as any).NODE_ENV = 'production';
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('treats .env.example placeholder keys as unset', () => {
    process.env.GROQ_API_KEY = 'gsk_your_groq_api_key_here';
    process.env.GEMINI_API_KEY = 'your_gemini_api_key_here';
    expect(readApiKey('GROQ_API_KEY')).toBeUndefined();
    const config = getAIConfig();
    expect(config.provider).toBe('mock');
    expect(config.groqApiKey).toBeUndefined();
    expect(config.geminiApiKey).toBeUndefined();
  });

  it('honors AI_PROVIDER=mock even when a real-looking key is present', () => {
    process.env.AI_PROVIDER = 'mock';
    process.env.GROQ_API_KEY = 'gsk_abc123realisticKeyValue';
    expect(getAIConfig().provider).toBe('mock');
  });

  it('still auto-selects a provider from a real key', () => {
    process.env.GROQ_API_KEY = 'gsk_abc123realisticKeyValue';
    expect(getAIConfig().provider).toBe('groq');
  });
});

describe('API flow investigation', () => {
  it('does not crash on endpoints without a handlerName (Next.js route handlers)', () => {
    const result = generateApiFlowInvestigation('p1', 'upload', {
      endpoints: [{ method: 'POST', path: '/api/upload', line: 14, fileId: 'f1' } as any],
      files: [{ id: 'f1', path: 'src/app/api/upload/route.ts' }],
      symbols: [{ id: 's1', name: 'POST', fileId: 'f1', startLine: 14 }],
      callEdges: [{ callerId: 's1', calleeName: 'runZipIngestionPipeline', line: 90 }],
    });
    expect(result.confidence).not.toBe('UNKNOWN');
    expect(result.steps.some((s) => s.targetEntity.name === 'runZipIngestionPipeline')).toBe(true);
  });

  it('does not crash when no target is given', () => {
    expect(() =>
      generateApiFlowInvestigation('p1', undefined as any, { endpoints: [], files: [], symbols: [], callEdges: [] })
    ).not.toThrow();
  });
});
