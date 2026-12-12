// Seed data for the solution tables, copied from the website mock
// (exprovia-web-frontend, branch ashish, src/mocks/solutions.mock.ts). Icons are left out:
// the tables take Cloudinary SVG links (iconUrl), set later in the dashboard.
// Every page gets its own copy of the same delivery process (SEED_PROCESS).

export type SeedStat = { value: string; label: string };
export type SeedPage = {
  slug: string;
  name: string;
  group: string;
  tone?: 'p' | 's' | 't';
  summary: string;
  featured?: boolean;
  hero: { eyebrow?: string; heading: string; intro: string; highlights?: string[]; stats?: SeedStat[] };
  challenges?: { items: { title: string; description: string }[] };
  capabilities?: { items: { title: string; description: string }[] };
  results?: { heading?: string; items: SeedStat[]; note?: string };
  serviceIds?: string[];
  faqs?: { items: { question: string; answer: string }[] };
  related?: string[];
  cta: { heading: string; text: string; primary?: { label: string; href: string }; highlights?: string[] };
};

export const SEED_SOLUTION_GROUPS = [
  {
    id: 'industry',
    anchor: 'industries',
    label: 'By industry',
    title: 'Built for how your industry works.',
    intro: 'Proven patterns for the workflows, systems and customers in your sector.',
    tone: 'p',
    statLabel: 'industries',
    badge: 'Industry solution',
  },
  {
    id: 'goal',
    anchor: 'goals',
    label: 'By business goal',
    title: 'Start with what you want to change.',
    intro:
      'Pick the outcome that matters most. We work back from it to the right mix of AI, automation and software.',
    tone: 's',
    statLabel: 'business goals',
    badge: 'Business goal',
  },
  {
    id: 'popular',
    anchor: 'popular',
    label: 'Popular',
    title: 'Our most requested solutions.',
    intro: 'Focused builds with a clear scope, a fast launch and results you can measure in weeks.',
    tone: 't',
    badge: 'Popular solution',
  },
] as const;

/** The delivery process each seeded page starts with (its own steps, editable per page) */
export const SEED_PROCESS = {
  eyebrow: 'How we deliver',
  heading: 'From first call to a live system.',
  intro: 'A fixed scope, weekly demos and a clear handover, so you always know what happens next.',
  steps: [
    {
      title: 'Discovery',
      description:
        'We map the workflow, agree a baseline and pick the first use case with the clearest return.',
      duration: 'Week 1',
    },
    {
      title: 'Prototype',
      description:
        'A working prototype on your real data, so you can try it before committing to the full build.',
      duration: 'Weeks 2–3',
    },
    {
      title: 'Build & integrate',
      description: 'We connect your systems, add guardrails and test on real work with a small pilot group.',
      duration: 'Weeks 3–8',
    },
    {
      title: 'Launch & improve',
      description: 'We roll out, measure against the baseline and keep tuning accuracy and running costs.',
      duration: 'Ongoing',
    },
  ],
};

export const SEED_SOLUTIONS: SeedPage[] = [
  {
    slug: 'ecommerce-retail',
    name: 'E-commerce & Retail',
    group: 'industry',
    tone: 'p',
    summary:
      'Shopping assistants, smart search, order tracking and returns help for WooCommerce and Shopify stores.',
    hero: {
      eyebrow: 'AI for e-commerce & retail',
      heading: 'Sell more and answer every shopper, around the clock.',
      intro:
        'AI shopping assistants, smart product search and automated order help for WooCommerce and Shopify stores, connected to your live catalogue, stock and orders.',
      highlights: ['WooCommerce & Shopify', 'Live stock & prices', 'Order tracking & returns'],
      stats: [
        { value: '24/7', label: 'shopper support' },
        { value: '< 5 sec', label: 'typical reply time' },
        { value: '2–6 wks', label: 'to launch' },
        { value: '100%', label: 'answers from your catalogue' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Shoppers can’t find the right product',
          description: 'Keyword search misses synonyms, sizes and intent, so visitors leave without buying.',
        },
        {
          title: 'Support is flooded with “where is my order?”',
          description:
            'Your team spends hours on tracking, returns and delivery questions instead of selling.',
        },
        {
          title: 'Average order value has stalled',
          description:
            'Generic recommendations ignore what each shopper actually needs, so add-ons rarely land.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'AI shopping assistant',
          description:
            'Helps visitors compare products, check sizes and find the right fit, using only your real catalogue.',
        },
        {
          title: 'Smart product search',
          description:
            'Understands natural language like “waterproof jacket under £150” and returns relevant results.',
        },
        {
          title: 'Order & returns help',
          description:
            'Secure order lookups, tracking updates and return eligibility checks without a ticket.',
        },
        {
          title: 'Upsell & cross-sell',
          description:
            'Recommendations based on what is in stock and what the shopper is buying, measured against a baseline.',
        },
      ],
    },
    results: {
      heading: 'What changes for your store.',
      items: [
        { value: '24/7', label: 'answers on every product page' },
        { value: 'Minutes', label: 'not hours, to resolve order questions' },
        { value: 'A/B', label: 'tested impact on conversion and order value' },
      ],
      note: 'We agree a baseline before launch and report results from your own store data.',
    },
    serviceIds: [
      'shopping-assistant',
      'smart-product-search',
      'upsell-cross-sell',
      'wordpress-woocommerce',
      'shopify-development',
    ],
    faqs: {
      items: [
        {
          question: 'Do we need to rebuild our store?',
          answer:
            'No. We connect to WooCommerce or Shopify through their APIs and add the assistant to your existing theme.',
        },
        {
          question: 'Can the assistant recommend products that are out of stock?',
          answer:
            'No. Stock and prices are fetched live, and recommendations are limited to available products in code, not just in the prompt.',
        },
        {
          question: 'How do we know it is working?',
          answer:
            'We launch to a share of visitors first and compare conversion, order value and support volume against those who don’t see it.',
        },
      ],
    },
    related: ['ai-for-woocommerce', 'grow-online-sales', 'support-agent-24-7'],
    cta: {
      heading: 'Ready to turn more visitors into buyers?',
      text: 'Tell us about your store and we’ll show you where AI will move revenue first.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'real-estate-hospitality',
    name: 'Real Estate & Hospitality',
    group: 'industry',
    tone: 's',
    summary:
      'Inquiry and voice agents that answer calls, qualify buyers and book viewings or stays around the clock.',
    hero: {
      eyebrow: 'AI for real estate & hospitality',
      heading: 'Never miss an inquiry, a viewing or a booking again.',
      intro:
        'Chat and voice agents that answer every call and message, qualify buyers, renters and guests, and book viewings or stays straight into your calendar.',
      highlights: ['Chat & voice agents', 'Calendar booking', 'CRM & PMS sync'],
      stats: [
        { value: '24/7', label: 'call and chat answering' },
        { value: '< 1 min', label: 'first response' },
        { value: '3–6 wks', label: 'to launch' },
        { value: '0', label: 'missed after-hours leads' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Inquiries arrive after hours',
          description:
            'Buyers and guests contact you in the evening and at weekends, then book with whoever answers first.',
        },
        {
          title: 'Agents chase unqualified leads',
          description:
            'Time goes on calls with people who can’t afford, aren’t ready or want something else.',
        },
        {
          title: 'Bookings live in too many places',
          description: 'Portals, email, phone and spreadsheets make double bookings and slow replies common.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Inquiry agent',
          description:
            'Answers questions about listings, rooms, prices and availability across web chat and WhatsApp.',
        },
        {
          title: 'AI voice receptionist',
          description:
            'Picks up calls, answers common questions and transfers urgent ones to the right person.',
        },
        {
          title: 'Lead qualification',
          description:
            'Asks about budget, timing and needs, scores each lead and routes it to the right agent.',
        },
        {
          title: 'Viewing & stay booking',
          description:
            'Books viewings and reservations into your calendar or property system with automatic reminders.',
        },
      ],
    },
    results: {
      items: [
        { value: '24/7', label: 'coverage for calls and messages' },
        { value: 'Seconds', label: 'to reply to new inquiries' },
        { value: 'Fewer', label: 'no-shows with automatic reminders' },
      ],
      note: 'We measure response times, qualified leads and bookings against your current baseline.',
    },
    serviceIds: ['ai-voice-agents', 'ai-chatbots', 'lead-scoring', 'crm-erp-automation'],
    faqs: {
      items: [
        {
          question: 'Can the voice agent sound natural?',
          answer:
            'Yes. Modern voice models speak naturally, and we script greetings, tone and hand-off rules with you.',
        },
        {
          question: 'Will it work with our CRM or property system?',
          answer:
            'We integrate with common CRMs and property management systems through their APIs, or build a connector if needed.',
        },
      ],
    },
    related: ['ai-lead-qualification', 'lead-generation', 'support-agent-24-7'],
    cta: {
      heading: 'Answer every inquiry, even at 2am.',
      text: 'Let’s look at where leads slip through today and how an agent can catch them.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'education-edtech',
    name: 'Education & EdTech',
    group: 'industry',
    tone: 't',
    summary: 'Exam platforms, learning portals and tutoring assistants that scale to thousands of students.',
    hero: {
      eyebrow: 'AI for education & EdTech',
      heading: 'Learning platforms that scale to every student.',
      intro:
        'Exam platforms, learning portals and AI tutoring assistants built to handle thousands of students, with the safeguards schools and parents expect.',
      highlights: ['Exam & LMS platforms', 'AI tutoring', 'Safe by design'],
      stats: [
        { value: '1,000s', label: 'of concurrent students' },
        { value: '24/7', label: 'study support' },
        { value: '6–12 wks', label: 'to a live platform' },
        { value: 'Role-based', label: 'access for staff & students' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Platforms slow down at exam time',
          description:
            'Traffic spikes during tests and deadlines expose systems that were never built to scale.',
        },
        {
          title: 'Teachers answer the same questions',
          description:
            'Routine questions about content, deadlines and policies take time away from teaching.',
        },
        {
          title: 'Marking and admin pile up',
          description: 'Manual grading, reporting and enrolment work grows with every new cohort.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Exam & learning platforms',
          description:
            'Scalable web apps for courses, tests and results, built to stay fast under peak load.',
        },
        {
          title: 'AI tutoring assistant',
          description:
            'Explains topics and answers questions from your course material, with guardrails for age and subject.',
        },
        {
          title: 'Assisted marking',
          description:
            'Drafts feedback and scores for teachers to review, cutting marking time without removing judgement.',
        },
        {
          title: 'Progress analytics',
          description: 'Dashboards that flag students who need support early, for teachers and parents.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Fast', label: 'page loads during peak exam traffic' },
        { value: '24/7', label: 'help for students between lessons' },
        { value: 'Hours', label: 'of marking and admin saved each week' },
      ],
    },
    serviceIds: ['custom-web-apps', 'saas-mvp', 'ai-chatbots', 'analytics-bi'],
    faqs: {
      items: [
        {
          question: 'How do you keep an AI tutor safe for students?',
          answer:
            'It answers only from approved material, follows age-appropriate rules, logs conversations for staff and escalates sensitive topics.',
        },
        {
          question: 'Can you integrate with our existing LMS?',
          answer:
            'Yes. We work with common LMS platforms through their APIs and standards, or build a custom portal around them.',
        },
      ],
    },
    related: ['launch-ai-product', 'saas-startups', 'cut-manual-work'],
    cta: {
      heading: 'Planning a platform for thousands of learners?',
      text: 'Tell us about your students and courses, and we’ll map a build that scales.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'professional-services',
    name: 'Professional Services',
    group: 'industry',
    tone: 'p',
    summary: 'Client portals, intake automation and document AI for accounting, legal and consulting firms.',
    hero: {
      eyebrow: 'AI for accounting, legal & consulting',
      heading: 'More billable hours, less paperwork.',
      intro:
        'Client portals, intake automation and document AI that take the admin out of accounting, legal and consulting work, with the confidentiality your clients expect.',
      highlights: ['Client portals', 'Document AI', 'Confidential by design'],
      stats: [
        { value: 'Minutes', label: 'to onboard a new client' },
        { value: '80%+', label: 'of data entry automated' },
        { value: '4–10 wks', label: 'to launch' },
        { value: 'Full', label: 'audit trail' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Client onboarding drags on',
          description: 'Engagement letters, ID checks and document requests bounce around by email for days.',
        },
        {
          title: 'Skilled staff retype documents',
          description: 'Invoices, statements and contracts are copied by hand into practice software.',
        },
        {
          title: 'Clients ask for status updates',
          description: 'Without a portal, every “where are we?” becomes an email or a phone call.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Smart client intake',
          description:
            'Guided onboarding forms, document collection and checks that feed straight into your systems.',
        },
        {
          title: 'Document AI',
          description:
            'Reads statements, invoices and contracts, extracts key data and flags anything unusual for review.',
        },
        {
          title: 'Secure client portal',
          description: 'One place for files, messages, approvals and status, with role-based access.',
        },
        {
          title: 'Internal knowledge assistant',
          description: 'Answers staff questions from your precedents, policies and templates, with sources.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Days → hours', label: 'for client onboarding' },
        { value: '80%+', label: 'less manual data entry on target documents' },
        { value: '100%', label: 'of approvals tracked' },
      ],
      note: 'Figures are targets we agree and measure with you on real files during the pilot.',
    },
    serviceIds: ['document-processing', 'crm-erp-automation', 'custom-web-apps', 'security-guardrails'],
    faqs: {
      items: [
        {
          question: 'Is client data used to train AI models?',
          answer:
            'No. We use business AI services that do not train on your data, or private models where required.',
        },
        {
          question: 'Can it work with our practice management software?',
          answer:
            'In most cases, yes. We integrate through APIs or secure exports, and keep a person approving every posting.',
        },
      ],
    },
    related: ['invoice-document-ai', 'cut-manual-work', 'finance-fintech'],
    cta: {
      heading: 'Give your team back their billable hours.',
      text: 'Show us the admin that slows you down, and we’ll show you what can be automated safely.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'home-field-services',
    name: 'Home & Field Services',
    group: 'industry',
    tone: 's',
    summary: 'Scheduling, dispatch, quoting and on-site invoicing apps for teams that work on the road.',
    hero: {
      eyebrow: 'AI for home & field services',
      heading: 'More jobs a day, less time in the van.',
      intro:
        'Scheduling, dispatch, quoting and on-site invoicing in one mobile app, with AI that plans routes and answers customers while your team is on the job.',
      highlights: ['Mobile app', 'Route planning', 'On-site invoicing'],
      stats: [
        { value: '+30%', label: 'jobs per technician (FixFlow)' },
        { value: '42 min', label: 'driving saved per day' },
        { value: '6–10 wks', label: 'to launch' },
        { value: '24/7', label: 'booking & quote requests' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Scheduling is a daily puzzle',
          description: 'Dispatchers juggle calls, cancellations and traffic with a whiteboard and a phone.',
        },
        {
          title: 'Paperwork follows every job',
          description: 'Quotes, job sheets and invoices are written up at night or forgotten altogether.',
        },
        {
          title: 'Calls go unanswered on the job',
          description: 'Technicians can’t pick up while working, so new customers call the next company.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Smart scheduling & dispatch',
          description:
            'Assigns jobs by skill, location and availability, and reshuffles the day when plans change.',
        },
        {
          title: 'AI route planning',
          description: 'Plans the day’s route to cut driving time and fit in more jobs.',
        },
        {
          title: 'On-site quotes & invoices',
          description: 'Technicians quote, collect signatures and take payment on the spot from their phone.',
        },
        {
          title: 'Booking assistant',
          description: 'Answers calls and messages, books jobs and sends arrival updates to customers.',
        },
      ],
    },
    results: {
      heading: 'Results from a field service build.',
      items: [
        { value: '+30%', label: 'jobs completed per technician' },
        { value: '42 min', label: 'driving saved per day' },
        { value: 'Same day', label: 'invoicing, straight from the job' },
      ],
      note: 'From our FixFlow project. Your results depend on team size and job mix; we measure them against your baseline.',
    },
    serviceIds: ['custom-web-apps', 'workflow-automation', 'ai-voice-agents', 'crm-erp-automation'],
    faqs: {
      items: [
        {
          question: 'Does the app work without a signal?',
          answer: 'Yes. Job details, forms and photos are saved offline and sync when the device reconnects.',
        },
        {
          question: 'Can it connect to our accounting software?',
          answer:
            'We integrate with common accounting tools so invoices and payments flow through without retyping.',
        },
      ],
    },
    related: ['cut-manual-work', 'support-agent-24-7', 'modernize-legacy-systems'],
    cta: {
      heading: 'Fit more jobs into every day.',
      text: 'Tell us how your team schedules and invoices today, and we’ll plan the app around it.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'finance-fintech',
    name: 'Finance & Fintech',
    group: 'industry',
    tone: 't',
    summary: 'Reporting, analysis and compliance helpers that keep sensitive data secure and auditable.',
    hero: {
      eyebrow: 'AI for finance & fintech',
      heading: 'Faster reporting and analysis, without the compliance risk.',
      intro:
        'Reporting automation, document analysis and compliance assistants built for regulated teams, with access controls, audit trails and data that stays where it should.',
      highlights: ['Audit trails', 'Private models', 'Human approval'],
      stats: [
        { value: 'Hours', label: 'not days, for routine reports' },
        { value: '100%', label: 'of AI actions logged' },
        { value: '6–12 wks', label: 'to launch' },
        { value: 'Regional', label: 'data hosting options' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Month-end reporting takes too long',
          description: 'Analysts pull numbers from several systems and rebuild the same reports by hand.',
        },
        {
          title: 'Document reviews are slow and costly',
          description: 'Statements, applications and contracts need careful checking before anything moves.',
        },
        {
          title: 'AI feels too risky to try',
          description: 'Data protection, auditability and regulators’ expectations make teams hesitate.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Automated reporting',
          description: 'Pulls data from your systems into scheduled reports with plain-language commentary.',
        },
        {
          title: 'Document analysis',
          description:
            'Extracts and checks data from statements, applications and contracts, flagging exceptions.',
        },
        {
          title: 'Compliance assistant',
          description: 'Answers policy questions with sources and checks work against your internal rules.',
        },
        {
          title: 'Secure AI setup',
          description:
            'Least-privilege access, private or regional models, logging and human approval built in.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Hours', label: 'saved on every recurring report' },
        { value: 'Faster', label: 'document reviews with flagged exceptions' },
        { value: '100%', label: 'of AI actions logged and auditable' },
      ],
    },
    serviceIds: ['security-guardrails', 'analytics-bi', 'document-processing', 'llmops-monitoring'],
    faqs: {
      items: [
        {
          question: 'Where is our data stored?',
          answer:
            'In the region you choose. We use providers with data processing agreements, or private models for the most sensitive work.',
        },
        {
          question: 'Can AI make decisions on its own?',
          answer:
            'Only where you allow it. For anything that moves money or affects customers, the AI prepares the work and a person approves it.',
        },
      ],
    },
    related: ['professional-services', 'invoice-document-ai', 'modernize-legacy-systems'],
    cta: {
      heading: 'Use AI with the controls your regulators expect.',
      text: 'Let’s find the reporting and review work that AI can speed up safely.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'saas-startups',
    name: 'SaaS & Startups',
    group: 'industry',
    tone: 'p',
    summary: 'AI MVPs and product features built fast, on architecture that can scale with your users.',
    hero: {
      eyebrow: 'AI for SaaS & startups',
      heading: 'Ship AI features your users will pay for.',
      intro:
        'From a first MVP to AI features inside an existing product, built fast by senior engineers on architecture that keeps costs predictable as you grow.',
      highlights: ['MVP in weeks', 'Scalable architecture', 'Token-cost control'],
      stats: [
        { value: '6–10 wks', label: 'to a working MVP' },
        { value: 'Senior', label: 'engineers only' },
        { value: 'Weekly', label: 'demos' },
        { value: '100%', label: 'code ownership' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Hiring AI engineers is slow',
          description: 'Good people take months to find, and the roadmap can’t wait.',
        },
        {
          title: 'Prototypes don’t survive real users',
          description: 'Demo-grade AI breaks under load, gives unreliable answers or costs too much to run.',
        },
        {
          title: 'AI costs are unpredictable',
          description: 'Token spend grows with usage and eats into margins without careful design.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'AI MVP development',
          description: 'From workshop to a working product real users can try, with clean, extendable code.',
        },
        {
          title: 'AI features in your product',
          description: 'Assistants, search, summaries and automation built into your existing app.',
        },
        {
          title: 'LLM integration',
          description: 'The right model for each task, with caching, fallbacks and evaluation built in.',
        },
        {
          title: 'Monitoring & cost control',
          description: 'Dashboards for quality, latency and token spend, so you can scale with confidence.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Weeks', label: 'from idea to users trying your MVP' },
        { value: 'Predictable', label: 'running costs per user' },
        { value: 'Yours', label: 'code, data and accounts from day one' },
      ],
    },
    serviceIds: ['saas-mvp', 'llm-api-integration', 'custom-web-apps', 'llmops-monitoring'],
    faqs: {
      items: [
        {
          question: 'Can you work alongside our in-house team?',
          answer:
            'Yes. We can own delivery end to end, or join your team and roadmap as dedicated engineers.',
        },
        {
          question: 'Who owns the code?',
          answer:
            'You do. Code, data and cloud accounts are yours, and every project ends with a full handover.',
        },
      ],
    },
    related: ['launch-ai-product', 'education-edtech', 'modernize-legacy-systems'],
    cta: {
      heading: 'Have a product idea that needs AI?',
      text: 'Tell us what you want to build and we’ll outline an MVP, a timeline and a cost.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'lead-generation',
    name: 'Generate & qualify more leads',
    group: 'goal',
    tone: 'p',
    summary:
      'AI chat and voice agents reply in seconds, score each lead and book qualified buyers into your calendar.',
    hero: {
      eyebrow: 'Goal: more qualified leads',
      heading: 'Reply first, qualify fast, book more meetings.',
      intro:
        'AI chat and voice agents reply in seconds, day or night. They ask the right questions, score each lead and book qualified buyers straight into your calendar, so your sales team only talks to people ready to buy.',
      highlights: ['Instant replies', 'Lead scoring', 'Calendar booking'],
      stats: [
        { value: '< 30 sec', label: 'first response' },
        { value: '24/7', label: 'lead capture' },
        { value: '3–6 wks', label: 'to launch' },
        { value: 'CRM', label: 'synced automatically' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Leads go cold while they wait',
          description: 'The first business to reply usually wins, but forms sit in an inbox for hours.',
        },
        {
          title: 'Sales time goes on poor fits',
          description:
            'Reps spend calls discovering budget and timing that a few questions could have revealed.',
        },
        {
          title: 'Follow-up is inconsistent',
          description: 'Without reminders, warm leads slip through the cracks after the first contact.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Lead capture agent',
          description:
            'Engages visitors on your site and WhatsApp, answers questions and collects details naturally.',
        },
        {
          title: 'Qualification & scoring',
          description: 'Asks your qualifying questions and scores each lead against your ideal customer.',
        },
        {
          title: 'Instant booking',
          description:
            'Books qualified leads into the right rep’s calendar with confirmations and reminders.',
        },
        {
          title: 'CRM automation',
          description: 'Creates and updates CRM records, notes and follow-up tasks automatically.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Seconds', label: 'to respond to every new lead' },
        { value: 'More', label: 'meetings with qualified buyers' },
        { value: 'Zero', label: 'leads lost to slow follow-up' },
      ],
    },
    serviceIds: ['ai-chatbots', 'lead-scoring', 'ai-voice-agents', 'crm-erp-automation'],
    faqs: {
      items: [
        {
          question: 'Will leads know they’re talking to AI?',
          answer:
            'We recommend being transparent. Well-designed agents are helpful enough that most people are happy to continue, and can ask for a person at any time.',
        },
        {
          question: 'Which CRMs do you support?',
          answer:
            'HubSpot, Salesforce, Pipedrive, Zoho and others through their APIs, or a custom connector.',
        },
      ],
    },
    related: ['ai-lead-qualification', 'real-estate-hospitality', 'grow-online-sales'],
    cta: {
      heading: 'Turn more visitors into booked meetings.',
      text: 'We’ll review how leads reach you today and where an agent would win more of them.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'automate-customer-support',
    name: 'Automate customer support',
    group: 'goal',
    tone: 's',
    summary:
      'An assistant trained on your policies, products and past tickets answers routine questions across chat, email and WhatsApp.',
    hero: {
      eyebrow: 'Goal: faster, cheaper support',
      heading: 'Answer routine questions instantly. Escalate the rest with context.',
      intro:
        'An assistant trained on your own policies, products and past tickets answers routine questions across chat, email and WhatsApp. Complex cases go to your team with a full summary, so nobody has to ask twice.',
      highlights: ['Chat, email & WhatsApp', 'Human handoff', 'Your helpdesk'],
      stats: [
        { value: '24/7', label: 'support coverage' },
        { value: 'Seconds', label: 'to first answer' },
        { value: '3–6 wks', label: 'to launch' },
        { value: 'Full', label: 'context on every handoff' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'The same questions, every day',
          description: 'Delivery, billing and how-to questions fill the queue and bury the urgent ones.',
        },
        {
          title: 'Customers wait too long',
          description: 'Slow replies outside office hours hurt satisfaction and reviews.',
        },
        {
          title: 'Context gets lost on handoff',
          description: 'Customers repeat themselves when a case moves between people or channels.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Support assistant',
          description: 'Answers from your help centre, policies and past tickets, in your tone of voice.',
        },
        {
          title: 'Smart handoff',
          description:
            'Passes complex or sensitive cases to the right person with a summary and suggested reply.',
        },
        {
          title: 'Helpdesk integration',
          description:
            'Works inside Zendesk, Freshdesk, Intercom or Gorgias, with order and account lookups.',
        },
        {
          title: 'Support insights',
          description: 'Shows what customers ask most and which answers need better content.',
        },
      ],
    },
    results: {
      items: [
        { value: '24/7', label: 'answers across every channel' },
        { value: 'Fewer', label: 'repeat tickets for your team' },
        { value: 'Faster', label: 'resolution on escalated cases' },
      ],
    },
    serviceIds: ['customer-support-automation', 'ai-chatbots', 'custom-ai-agents', 'sentiment-analysis'],
    faqs: {
      items: [
        {
          question: 'What if the assistant doesn’t know the answer?',
          answer: 'It says so and hands the conversation to your team with a summary, rather than guessing.',
        },
        {
          question: 'Can it take actions like refunds?',
          answer:
            'Yes, within rules you set. We usually start with lookups and add actions, with approval steps, once accuracy is proven.',
        },
      ],
    },
    related: ['support-agent-24-7', 'ecommerce-retail', 'cut-manual-work'],
    cta: {
      heading: 'Give customers answers in seconds.',
      text: 'Share your top support questions and we’ll show how many an assistant can resolve.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'cut-manual-work',
    name: 'Cut manual work & admin',
    group: 'goal',
    tone: 't',
    summary:
      'Invoices, forms, contracts and approvals are read, checked and entered automatically, with a clear audit trail.',
    hero: {
      eyebrow: 'Goal: less admin',
      heading: 'Stop retyping. Start reviewing exceptions.',
      intro:
        'Invoices, forms, contracts and approvals are read, checked and entered automatically. Your team reviews exceptions instead of retyping data, and every step leaves a clear audit trail.',
      highlights: ['Document AI', 'Approval flows', 'Audit trail'],
      stats: [
        { value: '80%', label: 'less manual data entry (Workwise)' },
        { value: '3 days → 4 hrs', label: 'payroll prep' },
        { value: '2–8 wks', label: 'per workflow' },
        { value: '100%', label: 'approvals tracked' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Skilled people do data entry',
          description: 'Hours each week go on copying details from documents and emails into systems.',
        },
        {
          title: 'Approvals stall in inboxes',
          description: 'Requests wait for sign-off with no visibility of who has them or why.',
        },
        {
          title: 'Errors are found too late',
          description: 'Typos and mismatches surface at month-end, when they are costly to fix.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Document processing',
          description:
            'Reads invoices, forms and contracts, extracts the data and checks it against your rules.',
        },
        {
          title: 'Workflow automation',
          description: 'Moves data between your tools and triggers the next step automatically.',
        },
        {
          title: 'Approval flows',
          description: 'Routes requests to the right person with reminders, escalation and a full history.',
        },
        {
          title: 'Automatic reporting',
          description:
            'Weekly summaries pulled from every system, with a plain-language note on what changed.',
        },
      ],
    },
    results: {
      heading: 'Results from an admin automation build.',
      items: [
        { value: '80%', label: 'less manual data entry' },
        { value: '4 hrs', label: 'payroll prep, down from 3 days' },
        { value: '100%', label: 'of approvals tracked' },
      ],
      note: 'From our Workwise project. We agree a baseline and measure your own results during the pilot.',
    },
    serviceIds: ['workflow-automation', 'document-processing', 'crm-erp-automation', 'analytics-bi'],
    faqs: {
      items: [
        {
          question: 'Which tasks should we automate first?',
          answer:
            'Frequent, rule-based tasks that cost the most hours and carry the least risk. We help you pick in the discovery week.',
        },
        {
          question: 'What happens when the AI isn’t sure?',
          answer:
            'It flags the item for review instead of guessing, and learns from the correction where appropriate.',
        },
      ],
    },
    related: ['invoice-document-ai', 'professional-services', 'modernize-legacy-systems'],
    cta: {
      heading: 'Find the hours hiding in your admin.',
      text: 'Walk us through a typical week and we’ll estimate what automation would save.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'grow-online-sales',
    name: 'Grow online sales',
    group: 'goal',
    tone: 'p',
    summary:
      'Smarter search, personalised recommendations and timely follow-ups that turn more visitors into buyers.',
    hero: {
      eyebrow: 'Goal: more online revenue',
      heading: 'Turn more visitors into buyers, and buyers into regulars.',
      intro:
        'Smarter product search, personalised recommendations and timely follow-ups turn more visitors into buyers. We measure every change, so you see which improvements actually move revenue.',
      highlights: ['Smart search', 'Recommendations', 'Retention flows'],
      stats: [
        { value: 'A/B', label: 'tested changes' },
        { value: '24/7', label: 'shopping help' },
        { value: '4–8 wks', label: 'to first results' },
        { value: 'Weekly', label: 'revenue reporting' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Traffic doesn’t convert',
          description: 'Visitors arrive but leave without finding what they need or trusting enough to buy.',
        },
        {
          title: 'One-time buyers don’t return',
          description: 'Without timely, relevant follow-ups, customers forget you after the first order.',
        },
        {
          title: 'It’s unclear what works',
          description: 'Changes go live without measurement, so wins and losses are hard to tell apart.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Smart product search',
          description: 'Understands what shoppers mean, not just the words they type.',
        },
        {
          title: 'Personalised recommendations',
          description: 'Suggestions based on behaviour, stock and margin, shown at the right moment.',
        },
        {
          title: 'Retention flows',
          description: 'Abandoned cart, replenishment and win-back messages triggered by real behaviour.',
        },
        {
          title: 'CRO & content',
          description: 'Landing page and product content improvements, tested against a control.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Higher', label: 'conversion from search and product pages' },
        { value: 'More', label: 'repeat orders from retention flows' },
        { value: 'Clear', label: 'attribution for every change' },
      ],
    },
    serviceIds: ['smart-product-search', 'upsell-cross-sell', 'retention-systems', 'cro-content'],
    faqs: {
      items: [
        {
          question: 'Which platforms do you work with?',
          answer:
            'WooCommerce, Shopify and custom stores. We connect to your existing platform rather than replacing it.',
        },
        {
          question: 'How soon will we see results?',
          answer:
            'Most stores see measurable changes within the first month of a test, depending on traffic volume.',
        },
      ],
    },
    related: ['ecommerce-retail', 'ai-for-woocommerce', 'ai-search-visibility'],
    cta: {
      heading: 'Let’s find your next revenue win.',
      text: 'Share your store and goals, and we’ll suggest the first experiments worth running.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'launch-ai-product',
    name: 'Launch an AI product or MVP',
    group: 'goal',
    tone: 's',
    summary:
      'From workshop to a working MVP real users can try, with clean architecture that can grow into a full platform.',
    hero: {
      eyebrow: 'Goal: launch an AI product',
      heading: 'From idea to an AI product real users can try.',
      intro:
        'Have an idea for an AI-powered product? We take it from workshop to a working MVP that real users can try, with clean architecture that can grow into a full platform.',
      highlights: ['Product workshop', 'Working MVP', 'Built to scale'],
      stats: [
        { value: '10 days', label: 'Discovery Sprint' },
        { value: '6–10 wks', label: 'to a live MVP' },
        { value: 'Weekly', label: 'demos' },
        { value: '100%', label: 'code ownership' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Too many unknowns',
          description: 'Which model, what it will cost and whether users want it are hard to answer upfront.',
        },
        {
          title: 'No in-house AI team',
          description: 'Building one takes months and a big budget before you know the idea works.',
        },
        {
          title: 'MVPs that can’t grow',
          description: 'Quick prototypes often need a full rewrite as soon as real users arrive.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Product discovery',
          description: 'Workshops to define users, the core problem and the smallest product worth building.',
        },
        {
          title: 'UX & prototype',
          description: 'Clickable designs and a working AI prototype to test with real users.',
        },
        {
          title: 'MVP build',
          description:
            'Web or mobile app, AI features, auth, payments and analytics on scalable architecture.',
        },
        {
          title: 'Launch & iterate',
          description: 'Monitoring, user feedback and a roadmap for what to build next.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Weeks', label: 'from idea to real users' },
        { value: 'Validated', label: 'demand before a big investment' },
        { value: 'Scalable', label: 'code you won’t need to rewrite' },
      ],
    },
    serviceIds: ['ai-strategy-discovery', 'saas-mvp', 'llm-api-integration', 'cloud-for-ai'],
    faqs: {
      items: [
        {
          question: 'What does an MVP cost?',
          answer:
            'It depends on scope. The Discovery Sprint gives you a costed roadmap before you commit to the full build.',
        },
        {
          question: 'Can you help after launch?',
          answer: 'Yes. We offer managed support and can keep building features as your product grows.',
        },
      ],
    },
    related: ['saas-startups', 'education-edtech', 'modernize-legacy-systems'],
    cta: {
      heading: 'Bring your AI product idea to life.',
      text: 'Tell us about your idea and we’ll outline the fastest path to real users.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'modernize-legacy-systems',
    name: 'Modernize legacy systems',
    group: 'goal',
    tone: 't',
    summary:
      'Move slow, hard-to-change software onto a modern, AI-ready stack without stopping the business.',
    hero: {
      eyebrow: 'Goal: modern, AI-ready systems',
      heading: 'Modernize without stopping the business.',
      intro:
        'Move slow, hard-to-change software onto a modern, AI-ready stack without stopping the business. We migrate in safe steps, keep your data intact and add AI where it adds real value.',
      highlights: ['Step-by-step migration', 'Zero data loss', 'AI-ready'],
      stats: [
        { value: 'Phased', label: 'migration plan' },
        { value: '0', label: 'big-bang cutovers' },
        { value: '8–16 wks', label: 'typical first phase' },
        { value: 'Full', label: 'handover & docs' },
      ],
    },
    challenges: {
      items: [
        {
          title: 'Every change is risky',
          description: 'Old code with no tests means small updates break things in unexpected places.',
        },
        {
          title: 'Data is trapped',
          description: 'Information sits in old databases and spreadsheets that new tools can’t reach.',
        },
        {
          title: 'AI can’t plug in',
          description: 'Without APIs and clean data, adding AI means expensive workarounds.',
        },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'System audit',
          description: 'We map your current system, data and risks, and plan the migration in safe phases.',
        },
        {
          title: 'Data migration',
          description: 'Clean, validated data moved to a modern database, with checks at every step.',
        },
        {
          title: 'Modern rebuild',
          description:
            'A maintainable web platform with APIs, tests and cloud hosting, built alongside the old one.',
        },
        {
          title: 'AI where it pays',
          description: 'Assistants, automation and analytics added once the foundations are in place.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Faster', label: 'and safer releases with automated tests' },
        { value: 'Clean', label: 'data available to every tool' },
        { value: 'Ready', label: 'for AI features without workarounds' },
      ],
    },
    serviceIds: ['custom-web-apps', 'cloud-for-ai', 'crm-erp-automation', 'ai-strategy-discovery'],
    faqs: {
      items: [
        {
          question: 'Will the business be disrupted?',
          answer: 'We migrate in phases and run old and new systems side by side until each part is proven.',
        },
        {
          question: 'Can you work with very old technology?',
          answer: 'Yes. We start by understanding what you have, then plan the safest route forward.',
        },
      ],
    },
    related: ['cut-manual-work', 'launch-ai-product', 'finance-fintech'],
    cta: {
      heading: 'Ready to retire the system everyone works around?',
      text: 'We’ll audit what you have and propose a phased, low-risk migration plan.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'ai-lead-qualification',
    name: 'AI lead qualification',
    group: 'popular',
    featured: true,
    tone: 'p',
    summary:
      'An agent that asks your qualifying questions, scores every lead and books the best ones into your calendar.',
    hero: {
      eyebrow: 'Popular solution',
      heading: 'Every lead qualified in minutes, not days.',
      intro:
        'An AI agent that talks to every new lead, asks your qualifying questions, scores them against your ideal customer and books the best ones straight into your sales calendar.',
      highlights: ['Your questions', 'Lead scores', 'Auto-booking'],
      stats: [
        { value: '< 30 sec', label: 'response to new leads' },
        { value: '24/7', label: 'qualification' },
        { value: '2–4 wks', label: 'to launch' },
        { value: 'CRM', label: 'updated automatically' },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Conversational qualification',
          description:
            'Natural conversations on chat, WhatsApp or phone that collect budget, timing and needs.',
        },
        {
          title: 'Scoring & routing',
          description: 'Scores each lead and routes it to the right rep or nurture sequence.',
        },
        {
          title: 'Meeting booking',
          description: 'Books qualified leads into calendars with reminders to cut no-shows.',
        },
      ],
    },
    results: {
      items: [
        { value: 'Seconds', label: 'to engage every lead' },
        { value: 'More', label: 'sales time with ready buyers' },
        { value: 'Complete', label: 'lead data in your CRM' },
      ],
    },
    serviceIds: ['lead-scoring', 'ai-chatbots', 'crm-erp-automation'],
    faqs: {
      items: [
        {
          question: 'Can we use our own qualifying criteria?',
          answer:
            'Yes. We build the questions and scoring with your sales team and refine them on real conversations.',
        },
      ],
    },
    related: ['lead-generation', 'real-estate-hospitality', 'support-agent-24-7'],
    cta: {
      heading: 'Let AI qualify while your team sells.',
      text: 'Share your sales process and we’ll design the qualification flow around it.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'support-agent-24-7',
    name: '24/7 support agent',
    group: 'popular',
    tone: 's',
    summary:
      'A support agent that answers from your own content around the clock and hands off to people with full context.',
    hero: {
      eyebrow: 'Popular solution',
      heading: 'A support agent that never clocks off.',
      intro:
        'An AI support agent trained on your help centre, policies and past tickets. It answers customers instantly on chat, email and WhatsApp, and hands complex cases to your team with a full summary.',
      highlights: ['Your knowledge base', 'Every channel', 'Human handoff'],
      stats: [
        { value: '24/7', label: 'coverage' },
        { value: 'Seconds', label: 'to first answer' },
        { value: '2–4 wks', label: 'to launch' },
        { value: 'Multilingual', label: 'support' },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Grounded answers',
          description: 'Answers only from approved content, with links to the source.',
        },
        {
          title: 'Context-rich handoff',
          description: 'Passes cases to your team with a summary, so customers never repeat themselves.',
        },
        {
          title: 'Order & account lookups',
          description: 'Secure lookups in your store, CRM or helpdesk to answer “where is my…?” questions.',
        },
      ],
    },
    results: {
      items: [
        { value: '24/7', label: 'instant answers' },
        { value: 'Fewer', label: 'routine tickets for your team' },
        { value: 'Happier', label: 'customers outside office hours' },
      ],
    },
    serviceIds: ['ai-chatbots', 'customer-support-automation', 'managed-ai-support'],
    faqs: {
      items: [
        {
          question: 'How do you keep answers accurate?',
          answer:
            'The agent answers from your approved content only, we test it on real questions before launch, and we review conversations after.',
        },
      ],
    },
    related: ['automate-customer-support', 'ecommerce-retail', 'ai-lead-qualification'],
    cta: {
      heading: 'Support your customers around the clock.',
      text: 'Send us your top questions and we’ll show what the agent can answer on day one.',
      primary: { label: 'See the AI chatbot service', href: '/services/ai-chatbots' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'invoice-document-ai',
    name: 'Invoice & document AI',
    group: 'popular',
    tone: 't',
    summary:
      'Reads invoices, receipts and forms, extracts the data and posts it to your systems for a quick review.',
    hero: {
      eyebrow: 'Popular solution',
      heading: 'Invoices and documents, processed while you sleep.',
      intro:
        'AI that reads invoices, receipts, forms and contracts from your inbox, extracts the data, checks it against your rules and posts drafts to your accounting or ERP system for a quick review.',
      highlights: ['Inbox to ledger', 'Rule checks', 'Human approval'],
      stats: [
        { value: '80%+', label: 'less data entry' },
        { value: 'Minutes', label: 'per batch, not hours' },
        { value: '2–6 wks', label: 'to launch' },
        { value: 'Full', label: 'audit trail' },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Inbox capture',
          description: 'Collects documents from email, uploads and scans automatically.',
        },
        {
          title: 'Extraction & checks',
          description:
            'Pulls supplier, amounts, dates and line items, and checks them against POs and rules.',
        },
        {
          title: 'System posting',
          description: 'Creates draft bills or records in Xero, QuickBooks, your ERP or CRM for approval.',
        },
      ],
    },
    results: {
      items: [
        { value: '80%+', label: 'less manual data entry' },
        { value: 'Fewer', label: 'errors caught at month-end' },
        { value: 'Faster', label: 'supplier payments and close' },
      ],
    },
    serviceIds: ['document-processing', 'workflow-automation', 'crm-erp-automation'],
    faqs: {
      items: [
        {
          question: 'What about handwritten or poor-quality scans?',
          answer:
            'Modern OCR handles most documents well. Low-confidence fields are flagged for a person to check.',
        },
      ],
    },
    related: ['cut-manual-work', 'professional-services', 'finance-fintech'],
    cta: {
      heading: 'Stop typing invoices by hand.',
      text: 'Send us a few sample documents and we’ll show you the extraction on your own files.',
      primary: { label: 'Book a free consultation', href: '/#contact' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'ai-for-woocommerce',
    name: 'AI for WooCommerce',
    group: 'popular',
    tone: 'p',
    summary:
      'Shopping assistant, smart search and order help added to your WooCommerce store without a rebuild.',
    hero: {
      eyebrow: 'Popular solution',
      heading: 'Add AI to your WooCommerce store, without a rebuild.',
      intro:
        'A shopping assistant, smart search and order help connected to your WooCommerce catalogue, stock and orders, added to your existing theme in weeks.',
      highlights: ['No rebuild', 'Live catalogue data', 'Measured impact'],
      stats: [
        { value: '2–4 wks', label: 'to launch' },
        { value: '24/7', label: 'shopping help' },
        { value: 'Live', label: 'stock & prices' },
        { value: 'A/B', label: 'tested' },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'Shopping assistant',
          description: 'Helps shoppers find, compare and choose products from your real catalogue.',
        },
        {
          title: 'Smart search',
          description: 'Natural-language search that understands sizes, budgets and use cases.',
        },
        {
          title: 'Order help',
          description: 'Secure order tracking and returns answers through the WooCommerce API.',
        },
      ],
    },
    results: {
      items: [
        { value: 'More', label: 'shoppers finding the right product' },
        { value: 'Fewer', label: 'order-status emails' },
        { value: 'Clear', label: 'impact on conversion and order value' },
      ],
    },
    serviceIds: ['wordpress-woocommerce', 'shopping-assistant', 'smart-product-search'],
    faqs: {
      items: [
        {
          question: 'Will it slow down our site?',
          answer: 'No. The assistant loads after your page content and runs on separate infrastructure.',
        },
      ],
    },
    related: ['ecommerce-retail', 'grow-online-sales', 'ai-search-visibility'],
    cta: {
      heading: 'Give your WooCommerce store an AI upgrade.',
      text: 'Read our step-by-step guide, or talk to us about your store.',
      primary: { label: 'Read the WooCommerce guide', href: '/insights/ai-shopping-assistant-woocommerce' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
  {
    slug: 'ai-search-visibility',
    name: 'AI search visibility',
    group: 'popular',
    tone: 's',
    summary:
      'Get your business cited in Google’s AI Overviews, ChatGPT and Perplexity with content and technical fixes.',
    hero: {
      eyebrow: 'Popular solution',
      heading: 'Get cited when customers ask AI.',
      intro:
        'Technical fixes, structured data and answer-first content that help your business appear in Google’s AI Overviews, ChatGPT and Perplexity, with monthly citation tracking.',
      highlights: ['SEO, AEO & GEO', 'Structured data', 'Citation tracking'],
      stats: [
        { value: 'Monthly', label: 'citation reports' },
        { value: '4–8 wks', label: 'to first improvements' },
        { value: '3', label: 'AI platforms tracked' },
        { value: 'Full', label: 'technical audit' },
      ],
    },
    capabilities: {
      items: [
        {
          title: 'AI search audit',
          description: 'Checks how AI tools describe and cite you today, and what holds you back.',
        },
        {
          title: 'Technical & schema fixes',
          description: 'Speed, crawlability and structured data so machines can read your site.',
        },
        {
          title: 'Answer-first content',
          description: 'Pages that answer your customers’ real questions clearly and early.',
        },
      ],
    },
    results: {
      items: [
        { value: 'More', label: 'citations in AI answers' },
        { value: 'Qualified', label: 'referral traffic from AI tools' },
        { value: 'Clear', label: 'monthly tracking of progress' },
      ],
    },
    serviceIds: ['seo-aeo-geo', 'cro-content', 'ai-powered-websites'],
    faqs: {
      items: [
        {
          question: 'Is this different from SEO?',
          answer:
            'It builds on SEO, with extra focus on clear answers, structured data and mentions on trusted sites that AI tools rely on.',
        },
      ],
    },
    related: ['grow-online-sales', 'ai-for-woocommerce', 'lead-generation'],
    cta: {
      heading: 'Be the business AI recommends.',
      text: 'Read our guide, or let us audit how AI tools see your business today.',
      primary: { label: 'Read the AI answers guide', href: '/insights/getting-cited-in-ai-answers' },
      highlights: ['Free 30-minute call', 'Honest fit assessment', 'Costed next steps'],
    },
  },
];
