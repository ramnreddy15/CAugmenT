import { Anomaly } from '@/types/inspection';

type RawCatalogPart = {
  category?: string;
  category_slug?: string;
  part_number?: string;
  url?: string;
  short_desc?: string;
};

export type HydraulicPartMatch = {
  partNumber: string;
  description: string;
  url: string | null;
  source: 'cat_parts_all.json';
};

const rawCatalog = (require('../../cat_parts_all.json') as RawCatalogPart[]) ?? [];

const hydraulicParts: HydraulicPartMatch[] = rawCatalog
  .filter((item) => {
    const category = String(item.category ?? '').toLowerCase();
    const slug = String(item.category_slug ?? '').toLowerCase();
    return category === 'hydraulic' || slug === 'hydraulic';
  })
  .map((item) => ({
    partNumber: String(item.part_number ?? '').trim(),
    description: String(item.short_desc ?? '').trim(),
    url: item.url ? String(item.url) : null,
    source: 'cat_parts_all.json' as const,
  }))
  .filter((item) => item.partNumber.length > 0);

const dedupedHydraulicParts = Array.from(
  new Map(hydraulicParts.map((item) => [item.partNumber.toLowerCase(), item])).values()
);

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length >= 4);
}

export function findHydraulicPartForAnomaly(anomaly: Anomaly): HydraulicPartMatch | null {
  const evidence = [
    anomaly.component,
    anomaly.reason,
    anomaly.description,
    anomaly.detailedDescription,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!evidence.trim()) return null;

  const explicitPart = dedupedHydraulicParts.find(
    (part) => evidence.includes(part.partNumber.toLowerCase())
  );
  if (explicitPart) return explicitPart;

  const tokens = tokenize(evidence);
  if (tokens.length === 0) return dedupedHydraulicParts[0] ?? null;

  let best: HydraulicPartMatch | null = null;
  let bestScore = 0;

  for (const candidate of dedupedHydraulicParts) {
    const desc = candidate.description.toLowerCase();
    const score = tokens.reduce((sum, token) => (desc.includes(token) ? sum + 1 : sum), 0);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  if (best && bestScore >= 1) return best;

  const hintKeywords = ['hydraulic', 'fluid', 'hose', 'pump', 'oil', 'leak', 'pressure', 'filter'];
  const hasHydraulicHint = hintKeywords.some((keyword) => evidence.includes(keyword));
  if (hasHydraulicHint) {
    return dedupedHydraulicParts[0] ?? null;
  }

  return dedupedHydraulicParts[0] ?? null;
}

