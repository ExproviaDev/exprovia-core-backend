/**
 * The AI Chatbots page from the website's src/mocks/serviceDetails.mock.ts (branch ashish),
 * with its route constants written out. The contract test saves it tab by tab through the
 * admin API and expects the public API to give it back unchanged.
 * Refresh this file when the website's mock or servicePage.schema.ts changes.
 */
const anchors = { contact: '/#contact' } as const;
const pages = { veloraCaseStudy: '/case-studies/velora' } as const;

export const aiChatbots = {
  slug: 'ai-chatbots',
  name: 'AI Chatbots',
  title: 'AI Chatbot Development',
  description:
    'Custom AI chatbots that use your knowledge, work with your tools, and hand off to your team when a conversation needs a person.',
  hero: {
    eyebrow: 'AI Chatbot Development',
    heading: 'AI chatbots that know your business.',
    intro:
      'We design, build and run custom AI chatbots for your website, WhatsApp and internal tools. They answer from your own approved content, take real actions in your systems and pass the conversation to your team when a person is needed.',
    primary: { label: 'Discuss your chatbot', href: anchors.contact },
    secondary: { label: "See what's included", href: '#features' },
    highlights: [
      'Trained on your policies, products and help articles',
      'Connected to your CRM, helpdesk, store or calendar',
      'Human handoff with the full conversation summary',
    ],
  },
  facts: [
    { value: '24/7', label: 'Answers customers outside business hours' },
    { value: 'Multilingual', label: "Replies in your customers' language" },
    { value: '10 days', label: 'Discovery Sprint to a working prototype' },
    { value: 'You own it', label: 'Your content, your data, your accounts' },
  ],
  problems: {
    eyebrow: 'Why businesses come to us',
    heading: 'When your inbox grows faster than your team',
    labels: {
      before: 'Without a chatbot',
      after: 'With an Exprovia chatbot',
    },
    intro:
      'Most teams answer the same questions every day, lose leads after hours and copy details between tools by hand. A well-scoped chatbot takes that load off without making customers feel ignored.',
    items: [
      {
        before: 'Customers wait hours for answers that already exist in your help centre.',
        after: 'Instant, accurate answers drawn from the content your team already trusts.',
      },
      {
        before: 'Website visitors leave at night and on weekends without talking to anyone.',
        after: 'Every visitor gets a reply, a next step and a booked call when it makes sense.',
      },
      {
        before: 'Sales spends time on unqualified inquiries with missing details.',
        after: 'Leads arrive in your CRM with budget, timeline and needs already captured.',
      },
      {
        before: 'Generic bots give confident wrong answers and frustrate customers.',
        after: 'Answers stay inside approved sources, and unclear cases go to a person.',
      },
    ],
  },
  useCases: {
    eyebrow: 'Use cases',
    heading: 'One chatbot platform, built around your goal',
    intro:
      'We start from the conversations that matter most to your business, then design the chatbot around them. Most clients begin with one use case and add more once it is working.',
    items: [
      {
        icon: 'LuMessageCircle',
        title: 'Customer support assistant',
        description:
          'Resolve common questions about orders, accounts, policies and products, and route the rest to your helpdesk with context.',
        examples: ['Order status', 'Returns & refunds', 'Account help', 'Policy questions'],
      },
      {
        icon: 'LuTarget',
        title: 'Sales & lead qualification',
        description:
          'Greet visitors, understand what they need, ask your qualifying questions and send ready-to-work leads to the right salesperson.',
        examples: ['Lead capture', 'Qualification', 'CRM sync', 'Sales routing'],
      },
      {
        icon: 'LuCalendar',
        title: 'Bookings & appointments',
        description:
          'Let customers check availability, book, reschedule or cancel appointments across locations without a phone call.',
        examples: ['Calendar booking', 'Reminders', 'Rescheduling', 'Multi-location'],
      },
      {
        icon: 'LuShoppingCart',
        title: 'E-commerce shopping assistant',
        description:
          'Help shoppers find the right product, compare options and answer pre-purchase questions on Shopify or WooCommerce.',
        examples: ['Product finder', 'Size & fit', 'Recommendations', 'Order tracking'],
      },
      {
        icon: 'LuUsers',
        title: 'Internal knowledge & HR helpdesk',
        description:
          'Give employees instant answers about policies, processes and documentation inside Slack, Teams or your intranet.',
        examples: ['HR policies', 'IT helpdesk', 'Onboarding', 'SOP search'],
      },
      {
        icon: 'LuGlobe',
        title: 'Multilingual customer service',
        description:
          'Serve customers in their own language from a single knowledge base, with consistent answers across every market.',
        examples: ['Auto language detection', 'Local tone', 'One source of truth'],
      },
    ],
  },
  features: {
    eyebrow: "What's included",
    heading: 'Everything a production chatbot needs',
    intro:
      'Every chatbot we deliver includes the parts that make it reliable in front of real customers, not just a demo.',
    items: [
      {
        icon: 'LuBookOpen',
        title: 'Grounded in your knowledge',
        description:
          'Answers come from your approved help articles, policies, PDFs and product data, using retrieval rather than guesswork.',
      },
      {
        icon: 'LuHandshake',
        title: 'Smooth human handoff',
        description:
          'When a request is sensitive or unclear, the chatbot hands over to your team with a summary, so customers never repeat themselves.',
      },
      {
        icon: 'LuPlug',
        title: 'Actions in your tools',
        description:
          'Look up orders, create tickets, update CRM records and book meetings with permissions scoped to each workflow.',
      },
      {
        icon: 'LuSparkles',
        title: 'Your brand voice',
        description:
          'Tone, wording and boundaries are agreed with you and tested, so the chatbot sounds like your best team member.',
      },
      {
        icon: 'LuClipboardList',
        title: 'Lead capture & qualification',
        description:
          'Collect contact details and qualifying answers naturally in the conversation and send them where your team works.',
      },
      {
        icon: 'LuGlobe',
        title: 'Multilingual by default',
        description:
          "Detect the customer's language and reply in it, while keeping a single, centrally managed knowledge base.",
      },
      {
        icon: 'LuChartColumn',
        title: 'Analytics & conversation insights',
        description:
          'See top questions, resolution rate, handoffs and unanswered topics, and use them to improve content and the chatbot.',
      },
      {
        icon: 'LuShield',
        title: 'Guardrails & safety',
        description:
          'Topic limits, prompt-injection defences and approval rules keep the chatbot on-brand, on-topic and safe.',
      },
    ],
  },
  architecture: {
    eyebrow: 'How it works',
    heading: 'What happens behind every conversation',
    intro:
      'A chatbot is more than a language model. We connect four layers so that every answer is grounded, every action is permitted and every edge case has an owner.',
    stages: [
      {
        label: '01 / Channel',
        title: 'Customer asks',
        items: ['Website widget', 'WhatsApp & Messenger', 'Slack or Teams'],
      },
      {
        label: '02 / Understand',
        title: 'AI finds the answer',
        items: ['Detects intent & language', 'Searches your knowledge', 'Checks guardrails'],
      },
      {
        label: '03 / Act',
        title: 'Work gets done',
        items: ['Looks up orders & accounts', 'Creates tickets & leads', 'Books meetings'],
      },
      {
        label: '04 / Escalate',
        title: 'Your team steps in',
        items: ['Handoff with summary', 'Approval for sensitive steps', 'Logged for review'],
      },
    ],
    note: 'Every conversation is logged so your team can review answers, fix gaps and measure results.',
  },
  integrations: {
    eyebrow: 'Channels & integrations',
    heading: 'Works where your customers and team already are',
    intro:
      'We connect your chatbot to the channels your customers use and the tools your team relies on, so it can answer with real data and take real actions.',
    groups: [
      {
        title: 'Customer channels',
        icon: 'LuMessageCircle',
        description: 'Meet customers on the channels they already use.',
        items: [
          { name: 'Website widget', icon: 'LuMessageCircle' },
          { name: 'WhatsApp Business', logo: 'whatsapp' },
          { name: 'Messenger', logo: 'messenger' },
          { name: 'Instagram DMs', logo: 'instagram' },
          { name: 'Telegram', logo: 'telegram' },
          { name: 'Email', icon: 'LuMail' },
        ],
      },
      {
        title: 'CRM & helpdesk',
        icon: 'LuUsers',
        description: 'Sync leads, create tickets and hand off with context.',
        items: [
          { name: 'HubSpot', logo: 'hubspot' },
          { name: 'Salesforce' },
          { name: 'Zoho CRM', logo: 'zoho' },
          { name: 'Zendesk', logo: 'zendesk' },
          { name: 'Intercom', logo: 'intercom' },
          { name: 'Help Scout', logo: 'helpscout' },
        ],
      },
      {
        title: 'Commerce & booking',
        icon: 'LuShoppingCart',
        description: 'Check orders, take payments and book appointments.',
        items: [
          { name: 'Shopify', logo: 'shopify' },
          { name: 'WooCommerce', logo: 'woocommerce' },
          { name: 'WordPress', logo: 'wordpress' },
          { name: 'Stripe', logo: 'stripe' },
          { name: 'Google Calendar', logo: 'googlecalendar' },
          { name: 'Calendly', logo: 'calendly' },
        ],
      },
      {
        title: 'Knowledge & team',
        icon: 'LuBookOpen',
        description: 'Answer from your documents and work inside team chat.',
        items: [
          { name: 'Google Drive', logo: 'googledrive' },
          { name: 'Google Docs', logo: 'googledocs' },
          { name: 'Notion', logo: 'notion' },
          { name: 'Confluence', logo: 'confluence' },
          { name: 'Slack' },
          { name: 'Microsoft Teams' },
        ],
      },
      {
        title: 'AI models & automation',
        icon: 'LuSparkles',
        description: 'The right model and workflow tools for each job.',
        items: [
          { name: 'OpenAI' },
          { name: 'Claude', logo: 'anthropic' },
          { name: 'Gemini', logo: 'googlegemini' },
          { name: 'Open-source models', logo: 'huggingface' },
          { name: 'n8n', logo: 'n8n' },
          { name: 'APIs & webhooks', icon: 'LuCode' },
        ],
      },
    ],
    note: 'We choose the model and hosting for each project based on quality, cost and your data requirements.',
    custom: {
      heading: "Don't see your tool?",
      description: 'If it has an API, we can usually connect it. We assess it during discovery.',
      link: { label: 'Ask about your stack', href: anchors.contact },
    },
  },
  process: {
    eyebrow: 'Our process',
    heading: 'From first conversation to a chatbot that keeps improving',
    intro:
      'A clear, step-by-step delivery process with demos at every stage. Timings are typical for a single use case and are confirmed in your proposal.',
    steps: [
      {
        title: 'Discover',
        icon: 'LuSearch',
        weeks: [1, 1],
        timing: 'Week 1',
        description:
          'We review real conversations, your content and tools, and agree on goals, scope and success measures.',
        deliverables: ['Use-case priorities', 'Success metrics', 'Scope & estimate'],
      },
      {
        title: 'Design',
        icon: 'LuPenLine',
        weeks: [1, 2],
        timing: 'Week 1–2',
        description:
          'We design conversation flows, tone, handoff rules and guardrails, and prepare your knowledge sources.',
        deliverables: ['Conversation design', 'Knowledge plan', 'Handoff rules'],
      },
      {
        title: 'Build & integrate',
        icon: 'LuCode',
        weeks: [2, 4],
        timing: 'Week 2–4',
        description:
          'We build the chatbot, connect your tools and knowledge, and share working demos for feedback.',
        deliverables: ['Working chatbot', 'Integrations', 'Admin access'],
      },
      {
        title: 'Test & launch',
        icon: 'LuRocket',
        weeks: [4, 6],
        timing: 'Week 4–6',
        description:
          'Your team tests real scenarios, we fix gaps, then launch to a pilot group before full rollout.',
        deliverables: ['Test report', 'Team training', 'Go-live'],
      },
      {
        title: 'Improve',
        icon: 'LuRefreshCw',
        timing: 'Ongoing',
        description:
          'We review unanswered questions and handoffs, update knowledge and tune performance and cost.',
        deliverables: ['Monthly insights', 'Content updates', 'Tuning'],
      },
    ],
  },
  engagements: {
    eyebrow: 'Ways to work with us',
    heading: 'Start small or go straight to launch',
    intro:
      'Choose the starting point that fits your stage. Every engagement has clear deliverables and a fixed scope agreed upfront.',
    plans: [
      {
        name: 'AI Discovery Sprint',
        price: 'From $1,500',
        timing: '10 days',
        description:
          'Not sure where a chatbot fits? Validate the idea with a working prototype before committing to a full build.',
        includes: ['Use-case map & priorities', 'Working chatbot prototype', 'Costed implementation roadmap'],
        cta: { label: 'Book a Discovery Sprint', href: anchors.contact },
      },
      {
        name: 'Chatbot Build',
        badge: 'Most popular',
        price: 'Fixed-price project',
        timing: 'Typically 4–6 weeks',
        description: 'A production-ready chatbot designed, built, integrated and launched on your channels.',
        includes: [
          'Conversation & knowledge design',
          'Integrations with your tools',
          'Human handoff & guardrails',
          'Analytics dashboard',
          'Team training & launch support',
        ],
        cta: { label: 'Get a proposal', href: anchors.contact },
        featured: true,
      },
      {
        name: 'Managed Chatbot Care',
        price: 'Monthly plan',
        timing: 'Ongoing',
        description:
          'We monitor, improve and maintain your chatbot so it stays accurate as your business changes.',
        includes: [
          'Monitoring & issue response',
          'Knowledge & flow updates',
          'Monthly performance report',
          'Model and cost tuning',
        ],
        cta: { label: 'Ask about support', href: anchors.contact },
      },
    ],
    note: 'Model usage and third-party subscriptions are billed at cost or directly to your accounts, so you always see what you pay for.',
  },
  trust: {
    eyebrow: 'Security & governance',
    heading: 'Built to be trusted with your customers',
    intro:
      'We plan data boundaries and controls before we write any code, and document them so your team knows exactly how the chatbot behaves.',
    items: [
      {
        icon: 'LuLock',
        title: 'Scoped access',
        description:
          'The chatbot only reads the sources and performs the actions agreed for each workflow, with least-privilege credentials.',
      },
      {
        icon: 'LuDatabase',
        title: 'Your data stays yours',
        description:
          'We configure providers so your data is not used for model training where supported, and you own all content and accounts.',
      },
      {
        icon: 'LuShield',
        title: 'Guardrails & approvals',
        description:
          'Topic boundaries, prompt-injection defences and human approval for sensitive steps such as refunds or account changes.',
      },
      {
        icon: 'LuEye',
        title: 'Logging & review',
        description:
          'Conversations and actions are logged for quality review, with retention and redaction set to your requirements.',
      },
    ],
  },
  proof: {
    eyebrow: 'Case study',
    heading: 'AI support for Velora Commerce',
    description:
      'See how a support assistant handles order updates and policy questions, and hands off to a person with full context.',
    points: ['Order & policy answers', 'Human handoff', 'Helpdesk integration'],
    link: { label: 'View the case study', href: pages.veloraCaseStudy },
  },
  faq: {
    items: [
      {
        question: 'How is this different from a regular rule-based chatbot?',
        answer:
          'Rule-based bots follow fixed scripts and break when customers phrase things differently. Our AI chatbots understand natural language, answer from your own content and can take actions in your tools, while still following the rules and boundaries we agree with you.',
      },
      {
        question: 'Can the chatbot use our existing knowledge base?',
        answer:
          'Yes. We can use approved help articles, policies, PDFs and product documentation. During discovery, we agree on which sources the chatbot can use and how updates should reach it.',
      },
      {
        question: 'What happens when the chatbot is unsure?',
        answer:
          'It can ask a clarifying question or route the conversation to your team with a summary. We define those boundaries and test the handoff before launch.',
      },
      {
        question: 'Can it connect to our CRM, store or helpdesk?',
        answer:
          'We assess the tools and permissions you have today, then agree on the information it can read and the actions it can take. Common integrations include HubSpot, Salesforce, Zendesk, Shopify and WooCommerce.',
      },
      {
        question: 'How long does it take to launch?',
        answer:
          'A focused, single use-case chatbot typically takes four to six weeks from discovery to launch. If you want to validate the idea first, the 10-day Discovery Sprint delivers a working prototype.',
      },
      {
        question: 'How much does an AI chatbot cost?',
        answer:
          'It depends on the use cases, channels and integrations involved. The Discovery Sprint starts from $1,500, and builds are quoted as a fixed price after discovery. Ongoing model usage is billed at cost so you always know what you pay for.',
      },
      {
        question: 'Which AI models do you use?',
        answer:
          'We work with leading models such as OpenAI and Claude, and with open-source models when data or cost requirements call for them. We pick the model for each project based on answer quality, speed, cost and privacy needs.',
      },
      {
        question: 'Who owns the chatbot and the data?',
        answer:
          'You do. Your content, conversation data and accounts belong to you, and we document the setup so your team or another partner can maintain it.',
      },
      {
        question: 'What do we need to get started?',
        answer:
          'Bring a few representative conversations, the content your team uses to answer them and a list of the tools involved. We use those to scope a pilot.',
      },
    ],
  },
  cta: { label: 'Book a free consultation', href: anchors.contact },
  extraSections: [],
  chatScenarios: [
    {
      id: 'support',
      label: 'Customer support',
      messages: [
        {
          from: 'user',
          text: 'Can I change the delivery address on my order?',
        },
        { from: 'bot', text: 'Of course. Could you share your order number?' },
        { from: 'user', text: "It's #48213" },
        {
          from: 'bot',
          text: "Thanks! That order hasn't shipped yet, so the address can still be changed.",
          card: {
            label: 'Order #48213',
            title: 'Processing · Not shipped',
            meta: 'Address change allowed',
          },
        },
        {
          from: 'bot',
          text: "I've emailed you a secure link to update it. Anything else I can help with?",
        },
      ],
      outcome: 'Answered from live order data and the delivery policy',
    },
    {
      id: 'sales',
      label: 'Lead qualification',
      messages: [
        {
          from: 'user',
          text: 'Can you help automate bookings for multiple locations?',
        },
        {
          from: 'bot',
          text: 'Yes, we do that often. Which booking system do you use, and how many locations?',
        },
        { from: 'user', text: 'Square, across 4 clinics.' },
        {
          from: 'bot',
          text: "Great fit. I've passed this to our automation specialist. Want to pick a time for a 20-minute call?",
          chips: ['Tomorrow 10:00', 'Thu 15:30', 'Other time'],
        },
      ],
      outcome: 'Qualified lead synced to the CRM',
    },
    {
      id: 'booking',
      label: 'Appointments',
      messages: [
        {
          from: 'user',
          text: 'Do you have anything free on Thursday afternoon?',
        },
        {
          from: 'bot',
          text: 'Thursday afternoon has two openings:',
          chips: ['2:30 pm', '4:00 pm'],
        },
        { from: 'user', text: '4:00 pm please' },
        {
          from: 'bot',
          text: "You're booked! A confirmation and calendar invite are on the way.",
          card: {
            label: 'Appointment confirmed',
            title: 'Thursday · 4:00 pm',
            meta: 'Invite sent by email',
          },
        },
      ],
      outcome: 'Slot checked against the live calendar',
    },
    {
      id: 'handoff',
      label: 'Human handoff',
      messages: [
        {
          from: 'user',
          text: 'My delivery arrived damaged. Can I speak to someone?',
        },
        {
          from: 'bot',
          text: "I'm sorry about that. I'm connecting you with our support team now.",
          card: {
            label: 'Handed off to support',
            title: 'Ticket #2291 · High priority',
            meta: 'Summary and order details attached',
          },
        },
        {
          from: 'bot',
          text: "A support specialist will join shortly. You won't need to repeat anything.",
        },
      ],
      outcome: 'Conversation context ready for support',
    },
  ],
};
