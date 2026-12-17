import { eq } from 'drizzle-orm';
import { db } from '../config/db';
import { replaceQuestions } from '../services/careerJobRows.service';
import { DEFAULT_FORM_FIELDS, replaceFormFields, replacePageList } from '../services/careerPage.service';
import { careerConsentVersions, careerFormSettings, careerPages } from './schema';

/*
 * The careers page and application form of one website, with made-up demo text (dev, test, staging).
 * indexable stays false: search engines are asked not to index /careers until the jobs are real.
 * Runs only for a website that has no careers page yet.
 */

const ICON_CARDS = (rows: [string, string, string, 'p' | 's' | 't'][]) =>
  rows.map(([title, text, icon, tone]) => ({ title, text, icon, tone }));

export async function seedCareerPage(siteId: string) {
  const [have] = await db
    .select({ id: careerPages.siteId })
    .from(careerPages)
    .where(eq(careerPages.siteId, siteId));
  if (have) return false;
  await db.transaction(async (tx) => {
    await tx.insert(careerPages).values({
      siteId,
      seoTitle: 'Careers at Exprovia',
      seoDescription:
        'Build AI products and software with a small remote team. See our open roles and how we hire.',
      indexable: false,
      heroKickHiring: "We're hiring: {count} open roles",
      heroKickNone: 'No open roles right now',
      heroTitle: 'Build what comes next,',
      heroTitleHighlight: 'with us',
      heroText:
        'A small team that ships AI products and software for clients around the world. Remote first, kind and curious.',
      statsLinkSmall: 'Rated by our clients',
      statsLinkLabel: 'Read the reviews',
      openingsKick: 'Open roles',
      openingsTitle: 'Find your place on the team',
      openingsText: 'Every role is remote unless it says otherwise.',
      openAppEnabled: true,
      openAppTitle: "Don't see your role?",
      openAppText: 'Send us your CV anyway. We read every application and keep it for future roles.',
      openAppButtonLabel: 'Apply anyway',
      openAppEmail: '',
      benefitsKick: 'Benefits',
      benefitsTitle: 'What we offer',
      benefitsText: 'The basics done well, and a few extras.',
      whyKick: 'Why us',
      whyTitle: 'Small team, real work',
      whyText: 'You work on products people use, with people who care about doing it right.',
      whyImageUrl: '/images/careers/why.webp',
      whyImageAlt: 'The team at a whiteboard',
      whyImageWidth: 1200,
      whyImageHeight: 1500,
      whyCaptionTitle: 'Remote first',
      whyCaptionText: 'Teammates in many time zones, meeting in person once a year.',
      valuesKick: 'Our values',
      valuesTitle: 'How we work',
      valuesText: 'Six ideas we come back to every week.',
      processKick: 'How we hire',
      processTitle: 'Four steps, about three weeks',
      processText: 'We keep it short and tell you where you stand after every step.',
      processFinishTitle: 'Offer',
      processFinishText: 'We call you first, then send the offer in writing.',
      faqKick: 'FAQ',
      faqTitle: 'Questions people ask',
      faqText: '',
      jpAbout: 'About the role',
      jpResponsibilities: "What you'll do",
      jpRequirements: "What you'll bring",
      jpNiceToHave: 'Nice to have',
      jpSkills: 'Skills and tools',
      jpOffer: 'What we offer',
      jpOverview: 'Job overview',
      jpProcess: 'How we hire',
      jpOthers: 'Other open positions',
      applyKick: 'Apply',
      applyTitle: 'Apply for {job}',
      applyText: 'It takes about five minutes. We reply to everyone within two weeks.',
      applyEmailNote: 'Trouble with the form? Email {email}.',
      retentionMonths: 12,
    });
    await replacePageList(tx, siteId, 'gallery', [
      {
        imageUrl: '/images/careers/team-1.webp',
        imageAlt: 'Two teammates pairing on a laptop',
        imageWidth: 1600,
        imageHeight: 1067,
        chipIcon: 'LuSparkles',
        chipText: 'AI products',
      },
      {
        imageUrl: '/images/careers/team-2.webp',
        imageAlt: 'A video call with the team',
        imageWidth: 1600,
        imageHeight: 1067,
        chipIcon: 'LuGlobe',
        chipText: 'Remote first',
      },
      {
        imageUrl: '/images/careers/team-3.webp',
        imageAlt: 'The team at the yearly meetup',
        imageWidth: 1600,
        imageHeight: 1067,
        chipIcon: null,
        chipText: null,
      },
    ]);
    await replacePageList(
      tx,
      siteId,
      'benefits',
      ICON_CARDS([
        ['Work from anywhere', 'Pick your place and your hours, around a few shared ones.', 'LuGlobe', 'p'],
        ['Learning budget', 'Books, courses and conferences, paid by us.', 'LuGraduationCap', 's'],
        ['Health cover', 'Health insurance for you and your family.', 'LuHeartPulse', 't'],
        ['Paid time off', '25 days a year, plus public holidays where you live.', 'LuPlane', 'p'],
        ['New laptop', 'The laptop and gear you need to do your best work.', 'LuLaptop', 's'],
        ['Yearly meetup', 'A week together somewhere nice, once a year.', 'LuUsers', 't'],
        ['Flexible hours', 'Start early or late: we care about the work.', 'LuClock', 'p'],
        ['Fair pay', 'Pay bands we share with everyone on the team.', 'LuWallet', 's'],
      ]),
    );
    await replacePageList(
      tx,
      siteId,
      'reasons',
      ICON_CARDS([
        ['Real products', 'Your work goes live and people use it.', 'LuRocket', 'p'],
        ['Modern AI work', 'LLMs, agents and automation, not just slides.', 'LuBrain', 's'],
        ['Room to grow', 'Lead projects early, with help when you need it.', 'LuTrendingUp', 't'],
      ]),
    );
    await replacePageList(
      tx,
      siteId,
      'values',
      ICON_CARDS([
        ['Ship it', 'Small steps, often, in front of real users.', 'LuRocket', 'p'],
        ['Say it plainly', 'Clear words, in code and with clients.', 'LuMessageCircle', 's'],
        ['Own the result', 'We finish what we start.', 'LuTarget', 't'],
        ['Stay curious', 'Try the new thing, keep what works.', 'LuLightbulb', 'p'],
        ['Be kind', 'Assume good intent; help each other.', 'LuHeart', 's'],
        ['Earn trust', 'Do what we said, when we said it.', 'LuShieldCheck', 't'],
      ]),
    );
    await replacePageList(tx, siteId, 'process-steps', [
      {
        title: 'Apply',
        text: 'Send your CV and a few lines about you.',
        focus: 'Your experience',
        icon: 'LuFileText',
        tone: 'p',
      },
      {
        title: 'Intro call',
        text: 'A 30-minute call with the hiring lead.',
        focus: 'Your goals',
        icon: 'LuVideo',
        tone: 's',
      },
      {
        title: 'Skills chat',
        text: 'Talk through real work with two teammates.',
        focus: 'How you think',
        icon: 'LuCode',
        tone: 't',
      },
      {
        title: 'Meet the team',
        text: 'Meet the people you would work with.',
        focus: 'Working together',
        icon: 'LuHandshake',
        tone: 'p',
      },
    ]);
    await replacePageList(tx, siteId, 'faqs', [
      {
        question: 'Do I need to live in a certain country?',
        answer: 'Most roles are remote. A job page lists the countries a remote role is open to.',
      },
      {
        question: 'How long does hiring take?',
        answer: 'About three weeks from your application to an offer.',
      },
      {
        question: 'Can I apply to more than one role?',
        answer: 'Yes. Apply to each role that fits; we look at every application.',
      },
      {
        question: 'Will I hear back if I am not picked?',
        answer: 'Yes. We reply to every application, whatever the answer.',
      },
    ]);
    await replacePageList(tx, siteId, 'checklist', [
      { title: 'Your CV', text: 'PDF or Word, up to 5 MB.', icon: 'LuFileText' },
      { title: 'A few lines about you', text: 'Why this role, in your own words.', icon: 'LuMessageCircle' },
      { title: 'Links', text: 'LinkedIn, GitHub or a portfolio, if you have them.', icon: 'LuGlobe' },
    ]);

    await tx.insert(careerFormSettings).values({
      siteId,
      cvLabel: 'Your CV',
      cvHint: 'PDF or Word, up to 5 MB',
      successTitle: 'Thanks, we got your application',
      successText: 'We sent a confirmation to your email. We reply to everyone within two weeks.',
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
      text: 'I agree that Exprovia keeps my application and CV for 12 months to consider me for this and future roles, and then deletes them.',
    });
  });
  return true;
}
