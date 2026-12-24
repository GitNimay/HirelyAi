/** Speech recognition hints for the live interview (Phonic boosted_keywords). Pure, so the ranking can be tested. */

const CS_TERMS = [
  "idempotency",
  "idempotent",
  "exponential backoff",
  "dead letter queue",
  "NoSQL",
  "PostgreSQL",
  "Redis",
  "Kafka",
  "Kubernetes",
  "gRPC",
  "GraphQL",
  "memoization",
  "dynamic programming",
  "two pointers",
  "sliding window",
  "binary search",
  "hashmap",
  "hash set",
  "deque",
  "heap",
  "trie",
  "BFS",
  "DFS",
  "O of n log n",
];
/** Words any recogniser already gets right: they only take a place when there's room left. */
const COMMON = new Set(
  "java javascript python html css sql git github linux react angular docker aws azure api apis rest json agile scrum communication teamwork leadership".split(
    " ",
  ),
);
export const MAX_KEYWORDS = 50;
const MAX_CHARS = 50; // Phonic's limit per keyword

/** Names written like technology: a capital or a digit after the first character (JetStream, NoSQL, DLQ, S3, gRPC). */
const techWords = (text: string) => text.match(/\b[A-Za-z][A-Za-z+#.]*[A-Z0-9][A-Za-z0-9+#]*/g) ?? [];

/**
 * Most useful first, deduped ignoring case and capped: the problem on screen, the company, the candidate's project
 * names and technologies, their skills, then interview terms. Generic words and code identifiers go last.
 */
export function boostedKeywords(o: {
  problem: string[];
  identifiers: string[];
  company: string;
  projects: string[];
  tech: string[];
  prose: string[]; // experience and project descriptions
  skills: string[];
}): string[] {
  // "Name: tagline" or "Name (year)" → the name, which is what they say
  const projects = o.projects.map((p) => p.split(/[:|(–—]| - /)[0]);
  const specific = (list: string[]) => list.filter((k) => !COMMON.has(k.trim().toLowerCase()));
  const seen = new Set<string>();
  return [
    ...o.problem,
    o.company,
    ...projects.slice(0, 8),
    ...specific(o.tech).slice(0, 16),
    ...specific(o.prose.flatMap(techWords)).slice(0, 12),
    ...specific(o.skills).slice(0, 12),
    ...CS_TERMS,
    ...specific(o.skills),
    ...o.skills,
    ...o.tech,
    ...o.identifiers,
  ]
    .map((k) => k.trim().slice(0, MAX_CHARS).trim())
    .filter((k) => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()))
    .slice(0, MAX_KEYWORDS);
}
