import 'dotenv/config';
import { database } from '../../src/config/database';
(async () => {
  const e = await database.event.findFirst({ where: { eventName: { startsWith: 'QA-Portal-Test-Event' } }, select: { id: true, eventName: true, organizer: true, eventPortal: true, registrationPortal: true, description: true, note: true, coverImage: true, isDeleted: true } });
  console.log(JSON.stringify(e, null, 1));
  process.exit(0);
})();
