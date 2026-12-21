import { randomUUID } from 'node:crypto';
import type {
  CaseStudyBlockRow,
  CaseStudyItemRow,
  NewCaseStudyBlockRow,
  NewCaseStudyItemRow,
} from '../db/schema';
import type { CaseStudyBlockInput, RoadmapInput } from '../validators/caseStudy.validator';

/*
 * The roadmap tree ⇄ plain rows. toRows() splits checked blocks into case_study_blocks and
 * case_study_block_items rows (no JSON anywhere); blockOut() puts one block back together in the
 * website's shape. The admin save, the seed and the public page all use these two.
 */

type BlockCols = Omit<NewCaseStudyBlockRow, 'id' | 'sectionId' | 'position' | 'type'>;
type ItemCols = Omit<NewCaseStudyItemRow, 'id' | 'blockId' | 'parentId' | 'position' | 'kind'>;
type ItemTree = { kind: NewCaseStudyItemRow['kind'] } & ItemCols & { children?: ItemTree[] };

/** One block's own columns, and its items as a tree (children: a branch or a panel's lines) */
function split(b: CaseStudyBlockInput): { cols: BlockCols; items: ItemTree[] } {
  switch (b.type) {
    case 'facts':
      return {
        cols: { layout: b.layout },
        items: b.items.map((x) => ({ kind: 'fact', label: x.label, detail: x.detail })),
      };
    case 'table':
      return {
        cols: { caption: b.caption, columns: b.columns, badgeColumns: b.badgeColumns },
        items: b.rows.map((cells) => ({ kind: 'row', cells })),
      };
    case 'workflow':
      return { cols: { label: b.label, steps: b.steps }, items: [] };
    case 'comparison':
      return {
        cols: {},
        items: (['before', 'after'] as const).map((side) => ({
          kind: 'side',
          side,
          label: b[side].label,
          steps: b[side].steps,
        })),
      };
    case 'timeline':
      return {
        cols: {},
        items: b.items.map((x) => ({
          kind: 'milestone',
          whenLabel: x.when,
          title: x.title,
          detail: x.detail,
        })),
      };
    case 'paragraph':
      return { cols: { text: b.text }, items: [] };
    case 'riskMatrix':
      return {
        cols: { caption: b.matrixCaption, caption2: b.registerCaption },
        items: b.risks.map((x) => ({
          kind: 'risk',
          title: x.name,
          likelihood: x.likelihood,
          impact: x.impact,
          severity: x.severity,
          mitigation: x.mitigation,
          recovery: x.recovery,
        })),
      };
    case 'decisions':
      return { cols: {}, items: b.items.map((x) => ({ kind: 'decision', ...x })) };
    case 'architecture':
      return {
        cols: { caption: b.caption },
        items: b.flow.map((f) =>
          f.kind === 'node'
            ? { kind: 'node', title: f.title, detail: f.detail, tags: f.tags }
            : {
                kind: 'branches',
                children: f.items.map((x) => ({
                  kind: 'branch',
                  title: x.title,
                  detail: x.detail,
                  steps: x.steps,
                })),
              },
        ),
      };
    case 'disclosure':
      return {
        cols: { summary: b.summary, text: b.text },
        items: b.workflows.map((x) => ({ kind: 'workflow', label: x.label, steps: x.steps })),
      };
    case 'chatWireframe':
      return {
        cols: {
          caption: b.caption,
          assistantName: b.assistantName,
          assistantStatus: b.assistantStatus,
          greeting: b.greeting,
          shortcuts: b.shortcuts,
          placeholder: b.placeholder,
        },
        items: b.notes.map((x) => ({ kind: 'note', title: x.title, detail: x.detail })),
      };
    case 'chatDemo':
      return {
        cols: { title: b.title, badge: b.badge, assistantName: b.assistantName },
        items: b.scenarios.map((x) => ({
          kind: 'scenario',
          label: x.name,
          title: x.title,
          question: x.question,
          answer: x.answer,
          source: x.source,
          steps: x.steps,
        })),
      };
    case 'adminPreview':
      return {
        cols: { caption: b.caption },
        items: b.panels.map((p) => ({
          kind: 'panel',
          title: p.title,
          children: p.items.map((x) => ({ kind: 'panel_item', label: x.label, status: x.status })),
        })),
      };
    case 'video':
      return {
        cols: {
          src: b.src,
          poster: b.poster,
          label: b.label,
          caption: b.caption,
          description: b.description,
        },
        items: [],
      };
    case 'distribution':
      return {
        cols: { caption: b.caption },
        items: b.segments.map((x) => ({ kind: 'segment', label: x.label, amount: x.value })),
      };
    case 'metrics':
    case 'cta':
      return { cols: {}, items: [] };
  }
}

/** A block's rows: the block, then its items (parents before their children), ids made here */
export function blockRows(b: CaseStudyBlockInput, sectionId: string, position: number) {
  const { cols, items } = split(b);
  const block: NewCaseStudyBlockRow = { id: randomUUID(), sectionId, position, type: b.type, ...cols };
  const out: NewCaseStudyItemRow[] = [];
  const walk = (list: ItemTree[], parentId: string | null) =>
    list.forEach(({ children, ...x }, i) => {
      const id = randomUUID();
      out.push({ ...x, id, blockId: block.id!, parentId, position: i });
      if (children) walk(children, id);
    });
  walk(items, null);
  return { block, items: out };
}

/** The whole roadmap as rows for the four tables, in insert order */
export function toRows(caseStudyId: string, { phases }: RoadmapInput) {
  const rows = {
    phases: [] as {
      id: string;
      caseStudyId: string;
      position: number;
      title: string;
      summary: string | null;
      imageUrl: string | null;
      imageAlt: string | null;
    }[],
    sections: [] as {
      id: string;
      phaseId: string;
      caseStudyId: string;
      position: number;
      anchor: string;
      navLabel: string;
      title: string;
      intro: string | null;
      aliases: string[];
    }[],
    blocks: [] as NewCaseStudyBlockRow[],
    items: [] as NewCaseStudyItemRow[],
  };
  phases.forEach((p, pi) => {
    const phaseId = randomUUID();
    rows.phases.push({
      id: phaseId,
      caseStudyId,
      position: pi,
      title: p.title,
      summary: p.summary,
      imageUrl: p.imageUrl,
      imageAlt: p.imageAlt,
    });
    p.sections.forEach(({ blocks, ...s }, si) => {
      const sectionId = randomUUID();
      rows.sections.push({ id: sectionId, phaseId, caseStudyId, position: si, ...s });
      blocks.forEach((b, bi) => {
        const r = blockRows(b, sectionId, bi);
        rows.blocks.push(r.block);
        rows.items.push(...r.items);
      });
    });
  });
  return rows;
}

// ───────── Rows → the website's block ─────────

type Item = Pick<
  CaseStudyItemRow,
  | 'id'
  | 'parentId'
  | 'position'
  | 'kind'
  | 'label'
  | 'title'
  | 'detail'
  | 'whenLabel'
  | 'status'
  | 'amount'
  | 'side'
  | 'steps'
  | 'tags'
  | 'cells'
  | 'likelihood'
  | 'impact'
  | 'severity'
  | 'mitigation'
  | 'recovery'
  | 'problem'
  | 'options'
  | 'approach'
  | 'rationale'
  | 'tradeoffs'
  | 'question'
  | 'answer'
  | 'source'
>;

/** One block in the website's shape (and the roadmap editor's): only its own fields, null when not given */
export function blockOut(b: CaseStudyBlockRow, all: Item[]) {
  const byPos = (a: Item, z: Item) => a.position - z.position;
  const top = all.filter((x) => x.parentId === null).sort(byPos);
  const kids = (id: string) => all.filter((x) => x.parentId === id).sort(byPos);
  switch (b.type) {
    case 'facts':
      return {
        type: b.type,
        layout: b.layout,
        items: top.map((x) => ({ label: x.label!, detail: x.detail! })),
      };
    case 'table':
      return {
        type: b.type,
        caption: b.caption!,
        columns: b.columns,
        rows: top.map((x) => x.cells),
        badgeColumns: b.badgeColumns,
      };
    case 'workflow':
      return { type: b.type, label: b.label!, steps: b.steps };
    case 'comparison': {
      const side = (s: 'before' | 'after') => {
        const x = top.find((i) => i.side === s);
        return { label: x?.label ?? '', steps: x?.steps ?? [] };
      };
      return { type: b.type, before: side('before'), after: side('after') };
    }
    case 'timeline':
      return {
        type: b.type,
        items: top.map((x) => ({ when: x.whenLabel, title: x.title!, detail: x.detail! })),
      };
    case 'paragraph':
      return { type: b.type, text: b.text! };
    case 'riskMatrix':
      return {
        type: b.type,
        matrixCaption: b.caption,
        registerCaption: b.caption2,
        risks: top.map((x) => ({
          name: x.title!,
          likelihood: x.likelihood as 'Low' | 'Medium' | 'High',
          impact: x.impact!,
          severity: x.severity!,
          mitigation: x.mitigation!,
          recovery: x.recovery!,
        })),
      };
    case 'decisions':
      return {
        type: b.type,
        items: top.map((x) => ({
          title: x.title!,
          problem: x.problem!,
          options: x.options!,
          approach: x.approach!,
          rationale: x.rationale!,
          tradeoffs: x.tradeoffs!,
        })),
      };
    case 'architecture':
      return {
        type: b.type,
        caption: b.caption,
        flow: top.map((x) =>
          x.kind === 'node'
            ? { kind: 'node' as const, title: x.title!, detail: x.detail, tags: x.tags }
            : {
                kind: 'branches' as const,
                items: kids(x.id).map((c) => ({ title: c.title!, detail: c.detail, steps: c.steps })),
              },
        ),
      };
    case 'disclosure':
      return {
        type: b.type,
        summary: b.summary!,
        workflows: top.map((x) => ({ label: x.label!, steps: x.steps })),
        text: b.text,
      };
    case 'chatWireframe':
      return {
        type: b.type,
        caption: b.caption,
        assistantName: b.assistantName!,
        assistantStatus: b.assistantStatus,
        greeting: b.greeting!,
        shortcuts: b.shortcuts,
        placeholder: b.placeholder,
        notes: top.map((x) => ({ title: x.title!, detail: x.detail! })),
      };
    case 'chatDemo':
      return {
        type: b.type,
        title: b.title!,
        badge: b.badge,
        assistantName: b.assistantName!,
        scenarios: top.map((x) => ({
          name: x.label!,
          title: x.title!,
          question: x.question!,
          answer: x.answer!,
          source: x.source!,
          steps: x.steps,
        })),
      };
    case 'adminPreview':
      return {
        type: b.type,
        caption: b.caption!,
        panels: top.map((p) => ({
          title: p.title!,
          items: kids(p.id).map((x) => ({ label: x.label!, status: x.status! })),
        })),
      };
    case 'video':
      return {
        type: b.type,
        src: b.src!,
        poster: b.poster!,
        label: b.label!,
        caption: b.caption,
        description: b.description,
      };
    case 'distribution':
      return {
        type: b.type,
        caption: b.caption!,
        segments: top.map((x) => ({ value: Number(x.amount), label: x.label! })),
      };
    case 'metrics':
    case 'cta':
      return { type: b.type };
  }
}
