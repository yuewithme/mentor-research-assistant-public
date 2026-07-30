export const D1_IN_QUERY_BATCH_SIZE = 90;

export function chunkForD1<T>(
  values: T[],
  batchSize = D1_IN_QUERY_BATCH_SIZE,
) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += batchSize) {
    chunks.push(values.slice(index, index + batchSize));
  }
  return chunks;
}
