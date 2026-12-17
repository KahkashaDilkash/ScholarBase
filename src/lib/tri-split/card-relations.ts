/**
 * The relation half of every content-card projection.
 *
 * The All tab uses an explicit `select` while Trending uses `include` (all
 * scalars), so a relation-backed chip has two chances to disappear: missing
 * from a list `select`, or missing from the Trending `include`. Defining the
 * relations once, keyed by `ENTITY_CONFIG` module, and merging them in both
 * builders means the two tabs cannot drift apart.
 *
 * Only relations a card actually renders belong here. Everything else a card
 * shows is either a scalar column or a materialized counter.
 */
import type { ModuleKey } from "@/lib/transactions";

/** The author projection every content card renders. */
export const CARD_AUTHOR_SELECT = {
  id: true,
  name: true,
  handle: true,
  avatarUrl: true,
  institutionVerifiedAt: true,
} as const;

/**
 * The viewer-agnostic scholar projection shared by the directory and scholars
 * Trending. A scholar row IS its own follow target, so it has no `author`
 * relation and deliberately no follower filter (that is viewer state).
 */
export const CARD_SCHOLAR_SELECT = {
  id: true,
  name: true,
  handle: true,
  avatarUrl: true,
  institutionVerifiedAt: true,
  bio: true,
  reputation: true,
  createdAt: true,
  // RULE 6: materialized counters, not a live COUNT(*) subquery.
  followersCount: true,
  followingCount: true,
} as const;

/**
 * Relations beyond the author, keyed by `ENTITY_CONFIG` module.
 *
 * Exhaustive on purpose: a new module has to make an explicit decision here
 * (usually `{}`), instead of silently getting no relations. `author` is not
 * repeated because every content card renders it and `cardRelationsFor` adds
 * it once.
 */
const CARD_RELATIONS_BY_MODULE = {
  SOCIAL_POST: {},
  ARTICLE: {},
  HELP_POST: {},
  CONTRIBUTION: {},
  RESEARCH_TOOL: {},
  RESEARCH_GRANT: {},
  COURSE: {},
  JOURNAL: {},
  EXAM: {},
  EXAM_QUESTION: {
    subject: { select: { id: true, name: true, slug: true, code: true } },
    unit: {
      select: {
        id: true,
        unitNumber: true,
        code: true,
        title: true,
        slug: true,
      },
    },
    paper: {
      select: {
        id: true,
        title: true,
        slug: true,
        year: true,
        session: true,
        shift: true,
        cycleKey: true,
      },
    },
    questionGroup: {
      select: {
        id: true,
        title: true,
        stimulusText: true,
        imageUrl: true,
        imageAlt: true,
      },
    },
  },
  RESEARCH_SURVEY: {},
  CALL_FOR_PAPER: {
    journal: { select: { id: true, title: true } },
  },
  ADMISSION: {},
  ACADEMIC_POSITION: {},
  SUPERVISOR: {},
  RECOMMENDATION: {},
  JOURNAL_REVIEW: {
    journal: { select: { id: true, title: true } },
  },
  EXAM_QUESTION_ANSWER: {},
} as const satisfies Record<ModuleKey, Record<string, unknown>>;

type CardRelationsFor<M extends ModuleKey> = {
  author: { select: typeof CARD_AUTHOR_SELECT };
} & (typeof CARD_RELATIONS_BY_MODULE)[M];

/**
 * The complete relation projection for a content module: the shared author
 * block plus any module-specific relations.
 *
 * Spread this *before* a module's own projection so an explicit entry still
 * wins (the feed, for example, declares its own author block).
 */
export function cardRelationsFor<M extends ModuleKey>(
  module: M,
): CardRelationsFor<M> {
  return {
    author: { select: CARD_AUTHOR_SELECT },
    ...CARD_RELATIONS_BY_MODULE[module],
  } as CardRelationsFor<M>;
}
