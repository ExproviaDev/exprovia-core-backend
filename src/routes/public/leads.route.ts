import { Hono } from 'hono';
import { db } from '../../config/db';
import { leads } from '../../db/schema';
import { badRequest } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { clientIp } from '../../lib/clientIp';
import { rateLimit } from '../../middlewares/rateLimiter';
import { createLeadSchema } from '../../validators/lead.validator';
import { LeadDispatcher } from '../../services/leadDispatcher.service';
import { cached, siteCacheKey } from '../../services/cache.service';
import { getLeadFormOptions } from '../../services/leadFormOptions.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

r.get('/form-options', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'lead-form-options'), 300, () =>
    getLeadFormOptions(site.id),
  );
  return c.json({ success: true, data });
});

// POST /public/leads — contract 7.E. 5 per 10 minutes per site + IP (wrong bodies count too).
r.post(
  '/',
  rateLimit({
    name: 'lead',
    max: 5,
    windowMs: 10 * 60_000,
    key: (c) => `${c.get('site').id}:${clientIp(c)}`,
  }),
  validate('json', createLeadSchema),
  async (c) => {
    const site = c.get('site');
    const { website, ...body } = c.req.valid('json');

    // A bot filled the honeypot → answer as if it worked, save nothing
    if (website) {
      return c.json(
        { success: true, message: 'Lead submitted successfully', leadId: crypto.randomUUID() },
        201,
      );
    }

    const options = await getLeadFormOptions(site.id);
    if (!body.email && options.emailRequired)
      throw badRequest('Email is required', [{ path: 'email', message: 'Enter your email' }]);
    const selectedService = body.serviceInterest
      ? options.serviceOptions.find((option) => option.value === body.serviceInterest)
      : undefined;
    if (body.serviceInterest && !selectedService)
      throw badRequest('Select a service from the available options');
    if (body.budget && !options.budgetOptions.includes(body.budget))
      throw badRequest('Select a budget from the available options');
    if (body.projectType && !options.projectTypes.includes(body.projectType))
      throw badRequest('Select a project type from the available options', [
        { path: 'projectType', message: 'Select a project type from the available options' },
      ]);
    // no address, nothing to agree to
    const marketingConsent = !!body.email && !!body.marketingConsent;

    const [lead] = await db
      .insert(leads)
      .values({
        sourceSiteId: site.id,
        sourcePageUrl: body.sourcePageUrl,
        fullName: body.fullName,
        email: body.email ?? null,
        phone: body.phone ?? null,
        message: body.message,
        extraFields: body.extraFields ?? null,
        company: body.company ?? null,
        serviceInterest: selectedService?.label ?? null,
        goal: body.goal ?? null,
        budget: body.budget ?? null,
        projectType: body.projectType ?? null,
        marketingConsent,
        consentAt: marketingConsent ? new Date() : null,
        utmSource: body.utmSource ?? null,
        utmMedium: body.utmMedium ?? null,
        utmCampaign: body.utmCampaign ?? null,
        referrer: body.referrer ?? null,
        ipAddress: clientIp(c),
        userAgent: c.req.header('user-agent')?.slice(0, 500) ?? null,
      })
      .returning({ id: leads.id });

    LeadDispatcher.dispatch(lead!.id); // email + CRM after the response
    return c.json({ success: true, message: 'Lead submitted successfully', leadId: lead!.id }, 201);
  },
);

export default r;
