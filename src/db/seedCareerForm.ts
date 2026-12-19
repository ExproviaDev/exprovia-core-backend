import { eq } from 'drizzle-orm';
import { db } from '../config/db';
import { DEFAULT_FORM_FIELDS, replaceFormFields } from '../services/careerForm.service';
import { replaceQuestions } from '../services/careerJobRows.service';
import { careerConsentVersions, careerFormSettings } from './schema';

/*
 * The application form of one website, with demo text (dev, test, staging). Runs only for a website
 * that has no form yet.
 */

export async function seedCareerForm(siteId: string) {
  const [have] = await db
    .select({ id: careerFormSettings.siteId })
    .from(careerFormSettings)
    .where(eq(careerFormSettings.siteId, siteId));
  if (have) return false;
  await db.transaction(async (tx) => {
    await tx.insert(careerFormSettings).values({
      siteId,
      cvLabel: 'Your CV',
      cvHint: 'PDF or Word, up to 5 MB',
      successTitle: 'Thanks, we got your application',
      successText: 'We sent a confirmation to your email. We reply to everyone within two weeks.',
      openApplications: true,
    });
    await replaceFormFields(tx, siteId, DEFAULT_FORM_FIELDS);
    await replaceQuestions(tx, { siteId }, [
      {
        key: 'how-heard',
        label: 'How did you hear about us?',
        type: 'select',
        required: false,
        maxLength: null,
        options: ['LinkedIn', 'A friend', 'Our website', 'Other'],
      },
    ]);
    await tx.insert(careerConsentVersions).values({
      siteId,
      version: 1,
      text: 'I agree that Exprovia keeps my application and CV to consider me for this and future roles.',
    });
  });
  return true;
}
