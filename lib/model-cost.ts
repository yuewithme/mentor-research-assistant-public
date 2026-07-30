export function estimateModelCostUsdMicros(
  usage: { inputTokens: number; outputTokens: number },
  configuration: {
    inputCostUsdMicrosPerMillion: number;
    outputCostUsdMicrosPerMillion: number;
  },
) {
  return Math.round(
    (usage.inputTokens * configuration.inputCostUsdMicrosPerMillion +
      usage.outputTokens * configuration.outputCostUsdMicrosPerMillion) /
      1_000_000,
  );
}
