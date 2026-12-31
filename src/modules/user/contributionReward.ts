import { database } from '../../config/database';
import logger from '../../config/logger';
import { EVENT_CONTRIBUTION_SCORE } from '../event/event.interface';

/**
 * Contribution rule (client spec 12-30):
 *   creating an event = +3, updating an event (one edit log row) = +1.
 * The stored `users.contributionScore` column is always recomputed from
 * those counts so every screen (profile, connections, invitations,
 * contribution list) shows the same number.
 */
export async function recomputeContributionScore(userId: string): Promise<number> {
  const [createdCount, editedCount] = await Promise.all([
    database.event.count({ where: { creatorId: userId, isDeleted: false } }),
    database.editLog.count({ where: { editorId: userId } }),
  ]);
  const score =
    createdCount * EVENT_CONTRIBUTION_SCORE.CREATE + editedCount * EVENT_CONTRIBUTION_SCORE.UPDATE;
  await database.user.updateMany({ where: { id: userId }, data: { contributionScore: score } });
  return score;
}

/** Kept for existing call sites: the score is recomputed, the points argument is ignored. */
export async function rewardUserContribution(userId: string, _points: number): Promise<void> {
  try {
    await recomputeContributionScore(userId);
  } catch (error) {
    logger.warn(`Contribution recompute failed for ${userId}: ${String(error)}`);
  }
}

/** Startup sync: recompute every user's stored score with one idempotent SQL statement. */
export async function syncAllContributionScores(): Promise<void> {
  await database.$executeRawUnsafe(`
    UPDATE "users" u SET "contributionScore" =
      ${EVENT_CONTRIBUTION_SCORE.CREATE} * (SELECT COUNT(*) FROM "events" e WHERE e."creatorId" = u."id" AND e."isDeleted" = false)
      + ${EVENT_CONTRIBUTION_SCORE.UPDATE} * (SELECT COUNT(*) FROM "edit_logs" l WHERE l."editorId" = u."id")
  `);
}
