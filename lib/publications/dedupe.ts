const VERSION_WORDS =
  /\b(preprint|arxiv|conference|journal|extended|revised|version|v\d+)\b/gi;

export function normalizeDoi(value?: string | null) {
  if (!value) return null;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "")
    .replace(/[)\].,;]+$/, "");
  return normalized || null;
}

export function titleFingerprint(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(VERSION_WORDS, " ")
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .trim();
}

export function mergeStringLists(...lists: Array<string[] | undefined>) {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const list of lists) {
    for (const value of list ?? []) {
      const normalized = value.trim();
      const key = normalized.toLocaleLowerCase();
      if (normalized && !seen.has(key)) {
        seen.add(key);
        merged.push(normalized);
      }
    }
  }

  return merged;
}

export function determineAttributionStatus(confidence: number) {
  return confidence >= 90 ? "confirmed" : "pending";
}

export function chooseVersionType(value?: string) {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "journal") return "journal";
  if (normalized === "conference") return "conference";
  if (normalized === "preprint") return "preprint";
  return "unknown";
}
