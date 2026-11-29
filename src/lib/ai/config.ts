export type AIProviderName = 'groq' | 'gemini' | 'openai' | 'anthropic' | 'mock';

export interface AIConfig {
  provider: AIProviderName;
  fallbackProvider?: AIProviderName;
  model: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  retryCount: number;
  groqApiKey?: string;
  groqModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
}

// Values copied verbatim from .env.example (e.g. "gsk_your_groq_api_key_here") are not real keys.
const PLACEHOLDER_KEY = /your[_-]|_here$|placeholder|changeme|^x+$/i;

/** First env var among `names` holding a real-looking API key; empty and placeholder values count as unset. */
export function readApiKey(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value && !PLACEHOLDER_KEY.test(value)) return value;
  }
  return undefined;
}

export function getAIConfig(): AIConfig {
  const envProvider = (
    process.env.AI_PROVIDER ||
    process.env.DEFAULT_LLM_PROVIDER ||
    ''
  ).toLowerCase();

  const groqApiKey = readApiKey('GROQ_API_KEY');
  const geminiApiKey = readApiKey('GEMINI_API_KEY', 'GOOGLE_AI_API_KEY');
  const openaiApiKey = readApiKey('OPENAI_API_KEY');
  const anthropicApiKey = readApiKey('ANTHROPIC_API_KEY');

  let provider: AIProviderName = 'mock';

  if (process.env.NODE_ENV === 'test') {
    provider = (envProvider as AIProviderName) || 'mock';
  } else if (
    envProvider === 'mock' ||
    envProvider === 'groq' ||
    envProvider === 'gemini' ||
    envProvider === 'openai' ||
    envProvider === 'anthropic'
  ) {
    provider = envProvider as AIProviderName;
  } else if (groqApiKey) {
    provider = 'groq';
  } else if (geminiApiKey) {
    provider = 'gemini';
  } else if (openaiApiKey) {
    provider = 'openai';
  } else if (anthropicApiKey) {
    provider = 'anthropic';
  } else {
    provider = 'mock';
  }

  const fallbackProvider = (
    process.env.AI_FALLBACK_PROVIDER || ''
  ).toLowerCase() as AIProviderName | undefined;

  const defaultModels: Record<AIProviderName, string> = {
    groq: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    gemini: process.env.GEMINI_MODEL || 'gemini-1.5-flash',
    openai: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    anthropic: process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-20241022',
    mock: 'mock-deterministic-v1',
  };

  return {
    provider,
    fallbackProvider: fallbackProvider || (provider === 'groq' && geminiApiKey ? 'gemini' : undefined),
    model: process.env.LLM_MODEL || defaultModels[provider] || 'llama-3.3-70b-versatile',
    temperature: parseFloat(process.env.LLM_TEMPERATURE || '0.2'),
    maxOutputTokens: parseInt(process.env.LLM_MAX_TOKENS || '4096', 10),
    timeoutMs: parseInt(process.env.LLM_TIMEOUT_MS || '30000', 10),
    retryCount: parseInt(process.env.LLM_RETRY_COUNT || '2', 10),
    groqApiKey,
    groqModel: process.env.GROQ_MODEL || defaultModels.groq,
    geminiApiKey,
    geminiModel: process.env.GEMINI_MODEL || defaultModels.gemini,
    openaiApiKey,
    anthropicApiKey,
  };
}
