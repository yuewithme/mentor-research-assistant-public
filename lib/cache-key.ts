export function createResultCacheKey(options: {
  purpose: string;
  inputHash: string;
  modelName: string;
  promptVersion: string;
}) {
  return [
    options.purpose,
    options.inputHash.toLowerCase(),
    options.modelName,
    options.promptVersion,
  ].join(":");
}
