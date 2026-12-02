const DEFAULT_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

/** Models visitors may pick, from the MODELS env var. The first is the default. */
export function allowedModels(): string[] {
  const list = (process.env.MODELS ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return list.length ? list : DEFAULT_MODELS;
}
