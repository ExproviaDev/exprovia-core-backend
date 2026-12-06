import { Hono } from 'hono';
import { db } from '../../config/db';
import { leads } from '../../db/schema';
import { validate } from '../../lib/validate';
import { clientIp } from '../../lib/clientIp';
import { rateLimit } from '../../middlewares/rateLimiter';
import { createLeadSchema } from '../../validators/lead.validator';
import { LeadDispatcher } from '../../services/leadDispatcher.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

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

    const [lead] = await db
      .insert(leads)
      .values({
        sourceSiteId: site.id,
        sourcePageUrl: body.sourcePageUrl,
        fullName: body.fullName,
        email: body.email,
        phone: body.phone ?? null,
        message: body.message,
        extraFields: body.extraFields ?? null,
        company: body.company ?? null,
        serviceInterest: body.serviceInterest ?? null,
        marketingConsent: body.marketingConsent ?? false,
        consentAt: body.marketingConsent ? new Date() : null,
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
