/**
 * Logic to route tasks to the most appropriate model.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

export const MODEL_POLICIES = {
  LITE: DEFAULT_GEMINI_MODEL,
  BALANCED: DEFAULT_GEMINI_MODEL,
  SRE: DEFAULT_GEMINI_MODEL,
  DEEPSEEK: "deepseek-chat", 
} as const;

export type ModelPolicy = typeof MODEL_POLICIES[keyof typeof MODEL_POLICIES];

export const TASK_ROUTING: Record<string, string> = {
  extract_contact: MODEL_POLICIES.LITE,
  summarize_thread: MODEL_POLICIES.LITE,
  rfq_analysis: MODEL_POLICIES.BALANCED,
  complex_reasoning: MODEL_POLICIES.SRE,
  whatsapp_extraction: MODEL_POLICIES.DEEPSEEK, 
  whatsapp_batch_extraction: MODEL_POLICIES.DEEPSEEK, 
  default: MODEL_POLICIES.DEEPSEEK,
};

interface RouteOptions {
  forceModel?: string;
}

/**
 * Selects the best model for a given task.
 */
export function routeTask(taskType: string, options: RouteOptions = {}): string {
  if (options.forceModel) return options.forceModel;
  
  return TASK_ROUTING[taskType] || TASK_ROUTING.default;
}

export interface Pricing {
  inputUsdPer1M: number;
  outputUsdPer1M: number;
  cachedInputUsdPer1M?: number;
  currency: "USD";
  source: "provider_catalog_estimate";
  priceVersion: string;
}

/**
 * Returns model-specific pricing (Example prices in USD per 1M tokens)
 */
export function getModelPricing(model: string, audio = false): Pricing {
  const catalog: Record<string, Pricing> = {
    [DEFAULT_GEMINI_MODEL]: { inputUsdPer1M: audio ? 0.5 : 0.25, outputUsdPer1M: 1.5, cachedInputUsdPer1M: audio ? 0.05 : 0.025, currency: "USD", source: "provider_catalog_estimate", priceVersion: "2026-12" },
    "gemini-2.0-flash": { inputUsdPer1M: 0.15, outputUsdPer1M: 0.6, currency: "USD", source: "provider_catalog_estimate", priceVersion: "2026-01" },
    "gemini-1.5-flash": { inputUsdPer1M: 0.075, outputUsdPer1M: 0.3, currency: "USD", source: "provider_catalog_estimate", priceVersion: "2026-01" },
    "gemini-2.0-flash-thinking": { inputUsdPer1M: 0.15, outputUsdPer1M: 0.6, currency: "USD", source: "provider_catalog_estimate", priceVersion: "2026-01" },
    "deepseek-chat": { inputUsdPer1M: 0.1, outputUsdPer1M: 0.2, currency: "USD", source: "provider_catalog_estimate", priceVersion: "2026-01" },
  };
  
  return catalog[model] || catalog[DEFAULT_GEMINI_MODEL];
}
