/* eslint-disable @typescript-eslint/no-explicit-any */
// `any` is intentional here: the ENTITY_CONFIG maps each module to a union of
// concrete Prisma delegates, and Prisma 7's strict client types forbid calling
// methods directly on that union. We route through a permissive structural type.
import { VoteType, Prisma } from '@prisma/client'
import prisma from './db'
import { resolveCommentDeletePermission } from './deletion'
import { isUserAdmin } from './auth'
import { hideCommentActivity } from './activity'
import { getEntityDisplayTitle } from './entityTitle'
import type { CommentEntityType } from '@/types/comments'

// Permissive delegate shape.
type AnyDelegate = {
  findUnique: (args: any) => Promise<any>
  findFirst: (args: any) => Promise<any>
  findMany: (args: any) => Promise<any>
  create: (args: any) => Promise<any>
  update: (args: any) => Promise<any>
  delete: (args: any) => Promise<any>
  upsert: (args: any) => Promise<any>
  updateMany: (args: any) => Promise<any>
}

function formatCommentActivityTitle(
  entityTitle: string,
  content: string,
  parentCommentContent?: string,
) {
  const title = entityTitle.replace(/\s+/g, ' ').trim() || 'Untitled'
  const snippet = content.replace(/\s+/g, ' ').trim()

  if (parentCommentContent) {
    const parentSnippet = parentCommentContent.replace(/\s+/g, ' ').trim()
    return `${title}|||${snippet}|||${parentSnippet}`
  }
  if (!snippet) return title
  return `${title}|||${snippet}`
}

function clipNotificationTitle(value: string): string {
  const title = value.replace(/\s+/g, ' ').trim()
  if (title.length <= 120) return title
  return `${title.slice(0, 117).trimEnd()}…`
}

// Transaction options to avoid request latency timeouts
export const TRANSACTION_OPTIONS = {
  maxWait: 5000,
  timeout: 15000,
}

// ============================================
// UNIFIED ENTITY CONFIG
// ============================================
export const ENTITY_CONFIG = {
  SOCIAL_POST: {
    model: 'socialPost' as const,
    voteModel: 'socialVote' as const,
    bookmarkModel: 'socialPostBookmark' as const,
    commentModel: 'socialComment' as const,
    commentVoteModel: 'socialCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'content',
    parentFk: 'socialPostId',
    commentFk: 'socialPostId',
  },
  ARTICLE: {
    model: 'article' as const,
    voteModel: 'articleVote' as const,
    bookmarkModel: 'articleBookmark' as const,
    commentModel: 'articleComment' as const,
    commentVoteModel: 'articleCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'articleId',
    commentFk: 'articleId',
  },
  HELP_POST: {
    model: 'helpPost' as const,
    voteModel: 'helpPostVote' as const,
    bookmarkModel: 'helpPostBookmark' as const,
    commentModel: 'helpPostComment' as const,
    commentVoteModel: 'helpPostCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'helpPostId',
    commentFk: 'helpPostId',
  },
  CONTRIBUTION: {
    model: 'contribution' as const,
    voteModel: 'contributionVote' as const,
    bookmarkModel: 'contributionBookmark' as const,
    commentModel: 'contributionComment' as const,
    commentVoteModel: 'contributionCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'contributionId',
    commentFk: 'contributionId',
  },
  RESEARCH_TOOL: {
    model: 'researchTool' as const,
    voteModel: 'researchToolVote' as const,
    bookmarkModel: 'researchToolBookmark' as const,
    commentModel: 'researchToolComment' as const,
    commentVoteModel: 'researchToolCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'name',
    parentFk: 'researchToolId',
    commentFk: 'researchToolId',
  },
  RESEARCH_GRANT: {
    model: 'researchGrant' as const,
    voteModel: 'researchGrantVote' as const,
    bookmarkModel: 'researchGrantBookmark' as const,
    commentModel: 'researchGrantComment' as const,
    commentVoteModel: 'researchGrantCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'researchGrantId',
    commentFk: 'researchGrantId',
  },
  COURSE: {
    model: 'course' as const,
    voteModel: 'courseVote' as const,
    bookmarkModel: 'courseBookmark' as const,
    commentModel: 'courseComment' as const,
    commentVoteModel: 'courseCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'courseId',
    commentFk: 'courseId',
  },
  JOURNAL: {
    model: 'journal' as const,
    voteModel: 'journalVote' as const,
    bookmarkModel: 'journalBookmark' as const,
    commentModel: 'journalComment' as const,
    commentVoteModel: 'journalCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'journalId',
    commentFk: 'journalId',
  },
  EXAM: {
    model: 'exam' as const,
    voteModel: 'examVote' as const,
    bookmarkModel: 'examBookmark' as const,
    commentModel: 'examComment' as const,
    commentVoteModel: 'examCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'examId',
    commentFk: 'examId',
  },
  EXAM_QUESTION: {
    model: 'examQuestion' as const,
    voteModel: 'examQuestionVote' as const,
    bookmarkModel: 'examQuestionBookmark' as const,
    commentModel: 'examQuestionComment' as const,
    commentVoteModel: 'examQuestionCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'stem',
    parentFk: 'questionId',
    commentFk: 'questionId',
  },
  RESEARCH_SURVEY: {
    model: 'researchSurvey' as const,
    voteModel: 'surveyVote' as const,
    bookmarkModel: 'surveyBookmark' as const,
    commentModel: 'surveyComment' as const,
    commentVoteModel: 'surveyCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'surveyId',
    commentFk: 'surveyId',
  },
  CALL_FOR_PAPER: {
    model: 'callForPaper' as const,
    voteModel: 'callForPaperVote' as const,
    bookmarkModel: 'callForPaperBookmark' as const,
    commentModel: 'callForPaperComment' as const,
    commentVoteModel: 'callForPaperCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'callForPaperId',
    commentFk: 'callForPaperId',
  },
  ADMISSION: {
    model: 'admission' as const,
    voteModel: 'admissionVote' as const,
    bookmarkModel: 'admissionBookmark' as const,
    commentModel: 'admissionComment' as const,
    commentVoteModel: 'admissionCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'university',
    parentFk: 'admissionId',
    commentFk: 'admissionId',
  },
  ACADEMIC_POSITION: {
    model: 'academicPosition' as const,
    voteModel: 'academicPositionVote' as const,
    bookmarkModel: 'academicPositionBookmark' as const,
    commentModel: 'academicPositionComment' as const,
    commentVoteModel: 'academicPositionCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'title',
    parentFk: 'academicPositionId',
    commentFk: 'academicPositionId',
  },
  SUPERVISOR: {
    model: 'supervisor' as const,
    voteModel: 'supervisorVote' as const,
    bookmarkModel: 'supervisorBookmark' as const,
    commentModel: 'supervisorComment' as const,
    commentVoteModel: 'supervisorCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'name',
    parentFk: 'supervisorId',
    commentFk: 'supervisorId',
  },
  RECOMMENDATION: {
    model: 'recommendation' as const,
    voteModel: 'recommendationVote' as const,
    bookmarkModel: 'recommendationBookmark' as const,
    commentModel: 'recommendationComment' as const,
    commentVoteModel: 'recommendationCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'feedback',
    parentFk: 'recommendationId',
    commentFk: 'recommendationId',
  },
  JOURNAL_REVIEW: {
    model: 'journalReview' as const,
    voteModel: 'journalReviewVote' as const,
    bookmarkModel: 'journalReviewBookmark' as const,
    commentModel: 'journalReviewComment' as const,
    commentVoteModel: 'journalReviewCommentVote' as const,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return (prisma as any)[this.commentModel] },
    get commentVote() { return (prisma as any)[this.commentVoteModel] },
    titleField: 'feedback',
    parentFk: 'journalReviewId',
    commentFk: 'journalReviewId',
  },
  EXAM_QUESTION_ANSWER: {
    model: 'examQuestionAnswer' as const,
    voteModel: 'examQuestionAnswerVote' as const,
    bookmarkModel: null,
    commentModel: null,
    commentVoteModel: null,
    get parent() { return (prisma as any)[this.model] },
    get vote() { return (prisma as any)[this.voteModel] },
    get comment() { return undefined },
    get commentVote() { return undefined },
    titleField: 'content',
    parentFk: 'answerId',
    commentFk: 'answerId',
  },
} as const

export const VOTE_CONFIG = ENTITY_CONFIG
export type ModuleKey = keyof typeof ENTITY_CONFIG

// Helper to resolve delegates dynamically on any client (PrismaClient or TransactionClient)
export function getDelegates(moduleKey: ModuleKey, client: any) {
  const config = ENTITY_CONFIG[moduleKey]
  return {
    parent: client[config.model] as AnyDelegate,
    vote: client[config.voteModel] as AnyDelegate,
    bookmark: (config.bookmarkModel ? client[config.bookmarkModel] : undefined) as AnyDelegate,
    comment: (config.commentModel ? client[config.commentModel] : undefined) as AnyDelegate,
    commentVote: (config.commentVoteModel ? client[config.commentVoteModel] : undefined) as AnyDelegate,
    config,
  }
}

const MODULE_VOTE_TARGET_TYPE: Record<ModuleKey, string> = {
  SOCIAL_POST: 'post',
  ARTICLE: 'article',
  HELP_POST: 'help',
  CONTRIBUTION: 'contribution',
  RESEARCH_TOOL: 'researchTool',
  RESEARCH_GRANT: 'researchGrant',
  COURSE: 'course',
  JOURNAL: 'journal',
  EXAM: 'exam',
  EXAM_QUESTION: 'examQuestion',
  EXAM_QUESTION_ANSWER: 'examQuestionAnswer',
  RESEARCH_SURVEY: 'survey',
  CALL_FOR_PAPER: 'callForPaper',
  ADMISSION: 'admission',
  ACADEMIC_POSITION: 'academicPosition',
  SUPERVISOR: 'supervisor',
  RECOMMENDATION: 'recommendation',
  JOURNAL_REVIEW: 'journalReview',
}

const getVoteValue = (current: VoteType | null, next: VoteType): number => {
  if (current === next) return next === 'UPVOTE' ? -1 : 1
  if (current === null) return next === 'UPVOTE' ? 1 : -1
  return next === 'UPVOTE' ? 2 : -2
}

export type VoteResult = {
  totalVotes: number
  userVote: VoteType | null
  notification?: {
    recipientId: string
    targetType: string
    targetId: string
    body: string
  }
}

export type BookmarkResult = {
  totalBookmarks: number
  isBookmarked: boolean
}

// ============================================
// FOLLOW TRANSACTION
// ============================================
export async function handleFollowTransaction(followerId: string, followingId: string) {
  return prisma.$transaction(async (tx) => {
    const existingFollow = await tx.follows.findUnique({
      where: { followerId_followingId: { followerId, followingId } },
    })

    if (existingFollow) {
      await tx.follows.delete({
        where: { followerId_followingId: { followerId, followingId } },
      })
      await tx.user.update({
        where: { id: followerId },
        data: { followingCount: { decrement: 1 } },
      })
      await tx.user.update({
        where: { id: followingId },
        data: { followersCount: { decrement: 1 } },
      })
      return { wasFollowing: true }
    }

    await tx.follows.create({ data: { followerId, followingId } })
    await tx.user.update({
      where: { id: followerId },
      data: { followingCount: { increment: 1 } },
    })
    await tx.user.update({
      where: { id: followingId },
      data: { followersCount: { increment: 1 } },
    })
    const followedUser = await tx.user.findUnique({
      where: { id: followingId },
      select: { name: true },
    })
    await tx.userActivity.create({
      data: {
        userId: followerId,
        action: 'FOLLOWED',
        moduleType: 'USER',
        entityId: followingId,
        entityTitle: followedUser?.name ?? '',
      },
    })
    return { wasFollowing: false }
  }, TRANSACTION_OPTIONS)
}

// ============================================
// BOOKMARK TRANSACTION (top-level content)
// ============================================
export async function handleBookmarkTransaction(
  module: string,
  entityId: string,
  userId: string,
): Promise<BookmarkResult> {
  const moduleKey = module as ModuleKey
  const config = ENTITY_CONFIG[moduleKey]
  if (!config) throw new Error(`Invalid module for bookmarking: ${module}`)

  return prisma.$transaction(async (tx) => {
    const { parent, bookmark } = getDelegates(moduleKey, tx)
    if (!bookmark) {
      throw new Error(`Bookmarks are not enabled for module: ${module}`)
    }

    // Sequential, not `Promise.all`: every `tx` query runs on the single
    // connection the transaction checked out, so `pg` cannot execute two at
    // once — it queues the second and emits a deprecation warning (pg@9 will
    // reject it). Two small indexed reads cost nothing serialized.
    const entity = await parent.findUnique({
      where: { id: entityId },
      select: { id: true, isFrozen: true },
    })
    // Find by fields instead of the generated compound-unique name: each
    // bookmark model declares `@@unique` in a different order
    // (`[userId, questionId]` for exam questions, `[postId, userId]` elsewhere),
    // so a hardcoded `<parentFk>_userId` key silently throws for some modules.
    const existingBookmark = await bookmark.findFirst({
      where: { [config.parentFk]: entityId, userId },
      select: { id: true },
    })

    if (!entity) throw new Error("The content you're trying to bookmark does not exist.")
    if (entity.isFrozen) throw new Error('This content is frozen by moderators and cannot be bookmarked.')

    if (existingBookmark) {
      await bookmark.delete({ where: { id: existingBookmark.id } })
      const updatedEntity = await parent.update({
        where: { id: entityId },
        data: { totalBookmarks: { decrement: 1 } },
        select: { totalBookmarks: true },
      })
      return {
        totalBookmarks: updatedEntity.totalBookmarks as number,
        isBookmarked: false,
      }
    }

    await bookmark.create({
      data: { [config.parentFk]: entityId, userId },
    })
    const updatedEntity = await parent.update({
      where: { id: entityId },
      data: { totalBookmarks: { increment: 1 } },
      select: { totalBookmarks: true },
    })

    return {
      totalBookmarks: updatedEntity.totalBookmarks as number,
      isBookmarked: true,
    }
  }, TRANSACTION_OPTIONS)
}

// ============================================
// VOTE TRANSACTION (top-level content)
// ============================================
export async function handleVoteTransaction(
  module: string,
  entityId: string,
  userId: string,
  newVote: VoteType,
): Promise<VoteResult> {
  const moduleKey = module as ModuleKey
  const config = ENTITY_CONFIG[moduleKey]
  if (!config) throw new Error(`Invalid module for voting: ${module}`)

  const voteWhere = {
    [`${config.parentFk}_userId`]: { [config.parentFk]: entityId, userId },
  }

  return prisma.$transaction(async (tx) => {
    // Dynamically bind delegates to the transaction context (tx)
    const { parent, vote } = getDelegates(moduleKey, tx)

    // Sequential for the same reason as the bookmark path: one transaction
    // holds one pooled client, so parallel `tx` queries only queue.
    const entity = await parent.findUnique({
      where: { id: entityId },
      select: { [config.titleField]: true, totalVotes: true, authorId: true, isFrozen: true },
    })
    const existingVote = await vote.findUnique({
      where: voteWhere,
      select: { voteType: true },
    })

    if (!entity) throw new Error("The content you're trying to vote on does not exist.")
    if (entity.isFrozen) throw new Error('This content is frozen by moderators and cannot be voted on.')
    if (entity.authorId && entity.authorId === userId) {
      throw new Error('You cannot vote on your own content.')
    }

    const currentVote = existingVote?.voteType || null
    const voteValue = getVoteValue(currentVote, newVote)
    const entityTitle = (entity[config.titleField] as string) || 'Untitled'
    // Notification copy is a single line: strip TipTap markup and clip the
    // feedback-style fields (recommendations, journal reviews) so a vote on a
    // long review does not paste the whole review into the inbox.
    const notificationBody = clipNotificationTitle(
      getEntityDisplayTitle({ [config.titleField]: entity[config.titleField] }),
    )
    if (currentVote === newVote) {
      await vote.delete({ where: voteWhere })
    } else {
      await vote.upsert({
        where: voteWhere,
        create: { [config.parentFk]: entityId, userId, voteType: newVote },
        update: { voteType: newVote },
      })
    }

    const updatedEntity = await parent.update({
      where: { id: entityId },
      data: { totalVotes: { increment: voteValue } },
      select: { totalVotes: true },
    })
    const totalVotes = updatedEntity.totalVotes as number

    if (voteValue !== 0 && entity.authorId) {
      await tx.user.update({
        where: { id: entity.authorId },
        data: { reputation: { increment: voteValue } },
      })
    }

    // Reviews and recommendations are nested under a parent, so their activity
    // row and their vote notification both need the composite
    // `parentId/childId` to link at the real route. One indexed primary-key
    // lookup, shared by both.
    let nestedTargetId: string | null = null
    if (module === 'RECOMMENDATION') {
      const rec = await (tx.recommendation as unknown as AnyDelegate).findUnique({
        where: { id: entityId },
        select: { supervisorId: true },
      })
      if (rec?.supervisorId) {
        nestedTargetId = `${rec.supervisorId}/${entityId}`
      }
    } else if (module === 'JOURNAL_REVIEW') {
      // Journal reviews have no page of their own: the parent journal id is
      // needed to link the activity row to its `#reviews` section.
      const review = await (tx.journalReview as unknown as AnyDelegate).findUnique({
        where: { id: entityId },
        select: { journalId: true },
      })
      if (review?.journalId) {
        nestedTargetId = `${review.journalId}/${entityId}`
      }
    } else if (module === 'EXAM_QUESTION_ANSWER') {
      const answer = await (tx.examQuestionAnswer as unknown as AnyDelegate).findUnique({
        where: { id: entityId },
        select: { question: { select: { slug: true } } },
      })
      const qSlug = (answer as { question?: { slug?: string } } | null)?.question?.slug
      if (qSlug) {
        nestedTargetId = `${qSlug}/${entityId}`
      }
    }

    await tx.userActivity.create({
      data: {
        userId,
        action: 'VOTED',
        moduleType: module,
        entityId: nestedTargetId ?? entityId,
        entityTitle,
      },
    })

    if (newVote === 'UPVOTE' && voteValue > 0 && entity.authorId && entity.authorId !== userId) {
      const targetType = MODULE_VOTE_TARGET_TYPE[moduleKey]
      if (targetType) {
        return {
          totalVotes,
          userVote: newVote === currentVote ? null : newVote,
          notification: {
            recipientId: entity.authorId,
            targetType,
            targetId: nestedTargetId ?? entityId,
            body: notificationBody,
          },
        }
      }
    }

    return { totalVotes, userVote: newVote === currentVote ? null : newVote }
  }, TRANSACTION_OPTIONS)
}

// ============================================
// COMMENT VOTE TRANSACTION
// ============================================
export async function handleCommentVoteTransaction(
  commentId: string,
  userId: string,
  newVote: VoteType,
  commentType: CommentEntityType,
): Promise<{ totalVotes: number; userVote: VoteType | null }> {
  const moduleKey = COMMENT_TYPE_TO_MODULE[commentType]
  if (!moduleKey) throw new Error(`Invalid module for comment voting: ${commentType}`)

  const config = ENTITY_CONFIG[moduleKey]
  const voteWhere = {
    commentId_userId: { commentId, userId },
  }

  return prisma.$transaction(async (tx) => {
    // Dynamically bind delegates to the transaction context (tx)
    const { parent, comment: commentModel, commentVote } = getDelegates(moduleKey, tx)
    if (!commentModel || !commentVote) {
      throw new Error(`Comments are not enabled for module: ${moduleKey}`)
    }

    // Sequential for the same reason as the vote path: one transaction holds
    // one pooled client, so parallel `tx` queries only queue.
    const comment = await commentModel.findUnique({
      where: { id: commentId },
      select: { totalVotes: true, [config.commentFk]: true, content: true, authorId: true, isFrozen: true },
    })
    const existingVote = await commentVote.findUnique({
      where: voteWhere,
      select: { voteType: true },
    })

    if (!comment) throw new Error("Comment not found.")
    if (comment.isFrozen) throw new Error("This comment is frozen by moderators and cannot be voted on.")
    if (comment.authorId && comment.authorId === userId) {
      throw new Error('You cannot vote on your own comment.')
    }

    // Votes on a comment are also blocked when its parent content is frozen.
    const parentEntity = await parent.findUnique({
      where: { id: (comment as any)[config.commentFk] },
      select: { isFrozen: true },
    })
    if (parentEntity?.isFrozen) throw new Error("This discussion is frozen by moderators and cannot be voted on.")

    const currentVote = existingVote?.voteType || null
    const voteValue = getVoteValue(currentVote, newVote)
    const entityTitle = ((comment as any).content as string) || 'Untitled'
    if (currentVote === newVote) {
      await commentVote.delete({ where: voteWhere })
    } else {
      await commentVote.upsert({
        where: voteWhere,
        create: { commentId, userId, voteType: newVote },
        update: { voteType: newVote },
      })
    }

    const updatedComment = await commentModel.update({
      where: { id: commentId },
      data: { totalVotes: { increment: voteValue } },
      select: { totalVotes: true },
    })
    const totalVotes = updatedComment.totalVotes as number

    // Route-ready parent for the activity link. For nested content
    // (recommendation / journal review) the URL needs the supervisor / journal
    // id too, so resolve it here rather than leaving a bare id that 404s.
    let parentEntityId: string | null = (comment as any)[config.commentFk] ?? null
    if (parentEntityId && (moduleKey === 'RECOMMENDATION' || moduleKey === 'JOURNAL_REVIEW')) {
      const nestedParent = await (tx as any)[
        moduleKey === 'RECOMMENDATION' ? 'recommendation' : 'journalReview'
      ].findUnique({
        where: { id: parentEntityId },
        select: { supervisorId: true, journalId: true },
      })
      const sup = (nestedParent as { supervisorId?: string; journalId?: string } | null)?.supervisorId
      const jid = (nestedParent as { supervisorId?: string; journalId?: string } | null)?.journalId
      if (moduleKey === 'RECOMMENDATION' && sup) parentEntityId = `${sup}/${parentEntityId}`
      if (moduleKey === 'JOURNAL_REVIEW' && jid) parentEntityId = `${jid}/${parentEntityId}`
    }

    if (voteValue !== 0 && comment.authorId) {
      await tx.user.update({
        where: { id: comment.authorId },
        data: { reputation: { increment: voteValue } },
      })
    }

    await tx.userActivity.create({
      data: {
        userId,
        action: 'VOTED',
        moduleType: `${moduleKey}_COMMENT`,
        entityId: commentId,
        parentEntityId,
        entityChildId: commentId,
        entityTitle: entityTitle.substring(0, 50),
      },
    })

    return { totalVotes, userVote: newVote === currentVote ? null : newVote }
  }, TRANSACTION_OPTIONS)
}

// ============================================
// COMMENT TRANSACTIONS
// ============================================
export async function createCommentTransaction(
  moduleName: ModuleKey,
  entityId: string,
  authorId: string,
  content: string,
  parentId?: string,
  mentions?: { id: string; handle: string | null }[],
) {
  const config = ENTITY_CONFIG[moduleName]
  if (!config) throw new Error(`Invalid module for comments: ${moduleName}`)

  return prisma.$transaction(async (tx) => {
    const { parent, comment: commentModel } = getDelegates(moduleName, tx)
    if (!commentModel) {
      throw new Error(`Comments are not enabled for module: ${moduleName}`)
    }

    const parentEntity = await parent.findUnique({
      where: { id: entityId },
      select: {
        [config.titleField]: true,
        isFrozen: true,
        // Nested content has no page of its own; the parent's foreign key
        // builds the activity link to its section anchor
        // (e.g. /supervisor/[id]#recommendations).
        ...(moduleName === 'RECOMMENDATION' ? { supervisorId: true } : {}),
        ...(moduleName === 'JOURNAL_REVIEW' ? { journalId: true } : {}),
      },
    })
    if (!parentEntity) throw new Error('Parent entity not found.')
    if ((parentEntity as any).isFrozen) throw new Error('This content is frozen by moderators and cannot be commented on.')
    const entityTitle = (parentEntity as any)[config.titleField] as string

    // Comments are rendered as one flat reply thread. A caller may reply to
    // an existing reply, but the persisted parent must always be the
    // top-level comment so refreshes fetch it through the normal reply query.
    // Resolve that root inside the transaction: the server, not the client,
    // is the source of truth for the thread shape.
    let replyParentId = parentId
    let parentCommentContent: string | undefined
    if (parentId) {
      const visited = new Set<string>()
      let currentId: string | undefined = parentId

      while (currentId) {
        if (visited.has(currentId)) throw new Error('Invalid comment thread.')
        visited.add(currentId)

        const currentComment = await commentModel.findUnique({
          where: { id: currentId },
          select: {
            parentId: true,
            isFrozen: true,
            isDeleted: true,
            content: true,
            [config.commentFk]: true,
          },
        })

        if (!currentComment || (currentComment as any)[config.commentFk] !== entityId) {
          throw new Error('The comment you are replying to no longer exists.')
        }
        if ((currentComment as any).isDeleted) {
          throw new Error('The comment you are replying to no longer exists.')
        }
        if ((currentComment as any).isFrozen) {
          throw new Error('This comment is frozen by moderators and cannot be replied to.')
        }

        // Preserve the selected comment's content for the activity record.
        if (currentId === parentId) parentCommentContent = (currentComment as any).content
        replyParentId = currentId
        currentId = (currentComment as any).parentId ?? undefined
      }
    }

    const createdComment = await commentModel.create({
      data: { content, authorId, [config.parentFk]: entityId, parentId: replyParentId, mentions: mentions ?? undefined },
    })

    await parent.update({
      where: { id: entityId },
      data: { totalComments: { increment: 1 } },
    })

    if (replyParentId) {

      await commentModel.update({
        where: { id: replyParentId },
        data: { totalReplies: { increment: 1 } },
      })
    }

    // Route-ready parent id for the activity link: nested content (a
    // recommendation / journal review) exposes its parent in the URL.
    const parentEntityId =
      moduleName === 'RECOMMENDATION' && (parentEntity as any)?.supervisorId
        ? `${(parentEntity as any).supervisorId}/${entityId}`
        : moduleName === 'JOURNAL_REVIEW' && (parentEntity as any)?.journalId
          ? `${(parentEntity as any).journalId}/${entityId}`
          : entityId;

    await tx.userActivity.create({
      data: {
        userId: authorId,
        action: replyParentId ? 'REPLIED' : 'COMMENTED',
        moduleType: moduleName,
        entityId,
        parentEntityId,
        entityChildId: createdComment.id,
        entityTitle: formatCommentActivityTitle(entityTitle, content, parentCommentContent),
      },
    })

    const author = await tx.user.findUnique({
      where: { id: authorId },
      select: { id: true, name: true, handle: true, avatarUrl: true, institutionVerifiedAt: true },
    })

    return {
      id: (createdComment as any).id,
      content,
      authorId,
      // Normalised to `null`, never `undefined`: Prisma stores NULL for a root
      // comment, every comment the client already holds has `parentId: null`,
      // and the delete path compares `comment.parentId === null`. Returning the
      // raw optional here made a just-posted root comment the one comment in the
      // list carrying `undefined`, so any `parentId === null` filter would drop
      // it until the next refetch.
      parentId: replyParentId ?? null,
      [config.parentFk]: entityId,
      createdAt: (createdComment as any).createdAt,
      totalVotes: 0,
      totalReplies: 0,
      mentions: mentions ?? null,
      author: author ?? null,
    }
  }, TRANSACTION_OPTIONS)
}

export async function deleteCommentTransaction(
  moduleName: ModuleKey,
  commentId: string,
  userId: string,
) {
  const config = ENTITY_CONFIG[moduleName]
  if (!config) throw new Error(`Invalid module for comments: ${moduleName}`)

  // RULE 1 / single-connection pool: resolve the caller's admin status HERE on
  // the global client, BEFORE the interactive transaction opens, so the in-tx
  // permission check can reuse it instead of checking out a SECOND pooled
  // connection mid-transaction (would deadlock under `max: 1` -> Prisma P2028).
  const isAdmin = await isUserAdmin(userId)

  return prisma.$transaction(async (tx) => {
    const { parent, comment: commentModel } = getDelegates(moduleName, tx)
    if (!commentModel) {
      throw new Error(`Comments are not enabled for module: ${moduleName}`)
    }

    const comment = await commentModel.findUnique({
      where: { id: commentId },
      select: {
        authorId: true,
        parentId: true,
        isDeleted: true,
        [config.parentFk]: true,
        totalVotes: true,
        totalReplies: true,
        content: true,
      },
    })

    if (!comment) throw new Error('Comment not found.')
    if ((comment as any).isDeleted) {
      throw new Error('Comment already deleted.')
    }

    const parentEntityId = (comment as any)[config.parentFk] as string
    const rootPost = await parent.findUnique({
      where: { id: parentEntityId },
      select: { authorId: true },
    })
    const parentComment = comment.parentId
      ? await commentModel.findUnique({
          where: { id: (comment as any).parentId as string },
          select: { authorId: true },
        })
      : null

    const deletedByType = await resolveCommentDeletePermission(userId, {
      commentAuthorId: (comment as any).authorId,
      rootPostAuthorId: (rootPost as any)?.authorId ?? null,
      parentCommentAuthorId: (parentComment as any)?.authorId ?? null,
      isReply: (comment as any).parentId !== null,
    }, isAdmin)

    const shouldReverseRep = comment.authorId !== null && comment.totalVotes !== 0

    await commentModel.update({
      where: { id: commentId },
      data: { isDeleted: true, deletedByType, deletedById: userId },
    })

    // Hide this comment's activity (its own COMMENTED/REPLIED row and any
    // comment-vote rows) so a deleted comment stops showing in the activity
    // feed exactly once the row is tombstoned.
    await hideCommentActivity(tx, moduleName, commentId, {
      userId: (comment as any).authorId,
      content: (comment as any).content,
    })

    await parent.update({
      where: { id: parentEntityId },
      data: { totalComments: { decrement: 1 } },
    })

    if (comment.parentId) {
      await commentModel.update({
        where: { id: comment.parentId },
        data: { totalReplies: { decrement: 1 } },
      })
    }

    if (shouldReverseRep) {
      await tx.user.update({
        where: { id: comment.authorId },
        data: { reputation: { decrement: comment.totalVotes } },
      })
    }

    // Delete this comment's notifications (mentions + parent-author alert).
    // targetId is `<parentTargetId>::comment::<commentId>`.
    const parentNotificationTargetId = await resolveNestedNotificationTargetId(
      tx,
      moduleName,
      parentEntityId,
    )
    await deleteNotificationsForContent(tx, [
      `${parentNotificationTargetId}::comment::${commentId}`,
    ])

    const showTombstone = comment.parentId === null && comment.totalReplies > 0

    return { showTombstone, parentId: comment.parentId, authorId: comment.authorId, deletedByType }
  }, TRANSACTION_OPTIONS)
}

// ============================================
// COMMENT TYPE MAPPING
// ============================================
export const COMMENT_TYPE_TO_MODULE: Record<string, ModuleKey> = {
  post: 'SOCIAL_POST',
  article: 'ARTICLE',
  academicPosition: 'ACADEMIC_POSITION',
  admission: 'ADMISSION',
  callForPaper: 'CALL_FOR_PAPER',
  supervisor: 'SUPERVISOR',
  recommendation: 'RECOMMENDATION',
  journalReview: 'JOURNAL_REVIEW',
  help: 'HELP_POST',
  journal: 'JOURNAL',
  researchTool: 'RESEARCH_TOOL',
  researchGrant: 'RESEARCH_GRANT',
  course: 'COURSE',
  exam: 'EXAM',
  examQuestion: 'EXAM_QUESTION',
  result: 'EXAM',
  contribution: 'CONTRIBUTION',
  survey: 'RESEARCH_SURVEY',
}

/** Build the notification target id for a parent entity: the bare id, or the
 * nested `parentId/childId` composite for recommendations and journal reviews.
 * Tx-aware so it can run inside an existing transaction (no second pool
 * checkout). Mirrors the shape used at comment-creation time. */
export async function resolveNestedNotificationTargetId(
  tx: Prisma.TransactionClient,
  moduleKey: ModuleKey,
  targetId: string,
): Promise<string> {
  if (targetId.includes("/")) return targetId;
  if (moduleKey === "RECOMMENDATION") {
    const rec = await (tx as any).recommendation.findUnique({
      where: { id: targetId },
      select: { supervisorId: true },
    });
    if (rec?.supervisorId) return `${rec.supervisorId}/${targetId}`;
  } else if (moduleKey === "JOURNAL_REVIEW") {
    const review = await (tx as any).journalReview.findUnique({
      where: { id: targetId },
      select: { journalId: true },
    });
    if (review?.journalId) return `${review.journalId}/${targetId}`;
  } else if (moduleKey === "EXAM_QUESTION_ANSWER") {
    const answer = await (tx as any).examQuestionAnswer.findUnique({
      where: { id: targetId },
      select: { question: { select: { slug: true } } },
    });
    if (answer?.question?.slug) return `${answer.question.slug}/${targetId}`;
  }
  return targetId;
}

/** Delete every notification (read or unread) owned by these content ids.
 *
 * contentId removes notifications for the exact item; contentRootId removes
 * descendants when a parent is deleted. The targetId fallback keeps cleanup
 * correct for rows written before the cleanup-key migration. */
export async function deleteNotificationsForContent(
  tx: Prisma.TransactionClient,
  targetIds: string[],
): Promise<number> {
  if (targetIds.length === 0) return 0;
  const deleted = await tx.notification.deleteMany({
    where: {
      OR: [
        { contentId: { in: targetIds } },
        { contentParentId: { in: targetIds } },
        { contentRootId: { in: targetIds } },
        { targetId: { in: targetIds } },
      ],
    },
  });
  return deleted.count;
}
