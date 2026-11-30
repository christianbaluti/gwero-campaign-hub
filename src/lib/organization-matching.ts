import { companyKey } from "./contact-normalization";

export type OrganizationCandidate = {
  id: string;
  name?: string | null;
  company?: string | null;
};

type ScoredMatch = { candidate: OrganizationCandidate; score: number };

function scoreKeys(incomingKey: string, candidateKey: string, candidateIsAbbreviation: boolean) {
  if (!incomingKey || !candidateKey) return 0;
  if (incomingKey === candidateKey) return 1_000;

  const incoming = incomingKey.split(" ").filter(Boolean);
  const candidate = candidateKey.split(" ").filter(Boolean);
  const incomingSet = new Set(incoming);
  const candidateSet = new Set(candidate);
  const shorter = incoming.length <= candidate.length ? incoming : candidate;
  const longer = incoming.length <= candidate.length ? candidate : incoming;
  const longerSet = incoming.length <= candidate.length ? candidateSet : incomingSet;
  if (!shorter.every((token) => longerSet.has(token))) return 0;

  // A single-token match is only trustworthy for an abbreviation such as ESCOM or PPDA.
  if (shorter.length === 1) {
    const abbreviation = shorter[0] ?? "";
    return candidateIsAbbreviation && abbreviation.length >= 3 && longer.includes(abbreviation)
      ? 700 - longer.length
      : 0;
  }

  // Extended names commonly append a branch, project, programme or office description.
  // Requiring every token of the shorter name prevents loose, typo-prone fuzzy matching.
  const usefulLength = shorter.join("").length;
  if (usefulLength < 8) return 0;
  return 800 + shorter.length * 10 - (longer.length - shorter.length);
}

function candidateKeys(candidate: OrganizationCandidate) {
  return [candidate.company, candidate.name]
    .filter((value): value is string => Boolean(value))
    .map((value) => ({
      key: companyKey(value),
      isAbbreviation: /(?:^|\W)[A-Z][A-Z0-9]{2,}(?:\W|$)/.test(value),
    }))
    .filter(
      (entry, index, entries) =>
        entry.key &&
        entries.findIndex((candidateEntry) => candidateEntry.key === entry.key) === index,
    );
}

export function findOrganizationMatch(
  incomingName: string,
  candidates: OrganizationCandidate[],
): OrganizationCandidate | null {
  const incomingKey = companyKey(incomingName);
  if (!incomingKey) return null;
  const scored: ScoredMatch[] = [];
  for (const candidate of candidates) {
    const score = Math.max(
      0,
      ...candidateKeys(candidate).map((entry) =>
        scoreKeys(incomingKey, entry.key, entry.isAbbreviation),
      ),
    );
    if (score) scored.push({ candidate, score });
  }
  scored.sort((left, right) => right.score - left.score);
  const best = scored[0];
  if (!best) return null;
  if (best.score === 1_000) return best.candidate;

  // Do not guess when two different clients are equally plausible.
  if (scored[1] && best.score === scored[1].score) return null;
  return best.candidate;
}
