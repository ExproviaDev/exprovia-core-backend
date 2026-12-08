import { Hono } from 'hono';
import { db } from '../../config/db';
import { solutionDefaultProcess, solutionDefaultProcessSteps } from '../../db/schema';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { defaultProcessSchema } from '../../validators/solution.validator';
import { Revalidation } from '../../services/revalidation.service';
import { loadDefaultProcess } from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

// The process every solution page shows while "Use the default process" is on
const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

r.get('/', async (c) => c.json({ success: true, data: await loadDefaultProcess() }));

// PUT /admin/solution-default-process { eyebrow, heading, intro, steps } — the whole thing each time
r.put('/', validate('json', defaultProcessSchema), async (c) => {
  const b = c.req.valid('json');
  const head = { eyebrow: b.eyebrow ?? null, heading: b.heading ?? null, intro: b.intro ?? null };
  await db.transaction(async (tx) => {
    await tx
      .insert(solutionDefaultProcess)
      .values({ id: 1, ...head })
      .onConflictDoUpdate({ target: solutionDefaultProcess.id, set: { ...head, updatedAt: new Date() } });
    await tx.delete(solutionDefaultProcessSteps);
    if (b.steps.length)
      await tx.insert(solutionDefaultProcessSteps).values(
        b.steps.map((s, position) => ({
          position,
          title: s.title,
          description: s.description,
          duration: s.duration ?? null,
        })),
      );
  });
  Revalidation.dispatch(await Revalidation.collectDefaultProcess(), 'solution.default-process');
  return c.json({ success: true, data: await loadDefaultProcess() });
});

export default r;
