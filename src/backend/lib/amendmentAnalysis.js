import { diffWords } from 'diff';

/**
 * Pure logic for protocol amendment analysis (no Forge/Jira calls, so it is easy to test):
 *   Confluence storage HTML -> text blocks -> diff -> classified changes -> per-site task plan.
 *
 * The classification is rule-based (keywords). It produces a DRAFT that a person reviews and
 * approves before any Jira task is created.
 */

// ---------------------------------------------------------------------------
// 1. Confluence storage format -> readable blocks
// ---------------------------------------------------------------------------

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: '-', hellip: '...',
  plusmn: '±', le: '≤', ge: '≥', times: '×',
};

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n.toLowerCase()] ?? m);
}

const HEADING_MARK = '\u0001H ';

/**
 * Convert Confluence storage-format XHTML into an ordered list of text blocks.
 * Each block remembers the heading (section) it sits under.
 * @returns {{ text: string, section: string }[]}
 */
export function htmlToBlocks(html = '') {
  let s = String(html);

  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Invisible macro plumbing
  s = s.replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/gi, ' ');
  s = s.replace(/<ri:[^>]*\/>/gi, ' ');
  s = s.replace(/<ac:structured-macro[^>]*ac:name="toc"[^>]*>[\s\S]*?<\/ac:structured-macro>/gi, ' ');
  // Headings become marked lines
  s = s.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, inner) => `\n${HEADING_MARK}${inner}\n`);
  // Table cells and line breaks
  s = s.replace(/<\/t[dh]>/gi, ' | ');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|li|tr|div|blockquote|pre|ac:task-body|ac:task|ac:rich-text-body)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);

  const blocks = [];
  let section = '';
  for (const raw of s.split('\n')) {
    let line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (line.startsWith(HEADING_MARK.trim())) {
      section = line.slice(HEADING_MARK.trim().length).replace(/\s+/g, ' ').trim();
      continue; // headings give context; they are not diffed on their own
    }
    line = line.replace(/(\s*\|)+$/, '').trim(); // trailing table separators
    if (line) blocks.push({ text: line, section });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// 2. Diff
// ---------------------------------------------------------------------------

const clip = (t, n = 110) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function normText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(s) {
  return new Set(normText(s).split(' ').filter(Boolean));
}

function tokenSimilarity(a, b) {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  if (sa.size === 0 || sb.size === 0) return 0;
  let overlap = 0;
  for (const t of sa) {
    if (sb.has(t)) overlap++;
  }
  return overlap / Math.max(sa.size, sb.size);
}

function groupIntoSections(blocks) {
  const sections = [];
  const byNorm = new Map();
  for (const b of blocks || []) {
    const heading = String(b.section || '').trim();
    const norm = normText(heading);
    let sec = byNorm.get(norm);
    if (!sec) {
      sec = { heading, norm, blocks: [] };
      byNorm.set(norm, sec);
      sections.push(sec);
    }
    sec.blocks.push(b);
  }
  return sections;
}

function diffWithinSection(fromBlocks, toBlocks, sectionHeading, push) {
  const usedTo = new Set();
  const unmatchedFrom = [];

  // 1. Exact matches first
  for (const fb of fromBlocks) {
    const idx = toBlocks.findIndex((tb, j) => !usedTo.has(j) && tb.text === fb.text);
    if (idx !== -1) {
      usedTo.add(idx);
    } else {
      unmatchedFrom.push(fb);
    }
  }

  const unmatchedTo = toBlocks
    .map((tb, j) => (usedTo.has(j) ? null : tb))
    .filter(Boolean);

  // 2. Pair remaining blocks by token similarity (never by position)
  const pairs = [];
  for (let i = 0; i < unmatchedFrom.length; i++) {
    for (let j = 0; j < unmatchedTo.length; j++) {
      const sim = tokenSimilarity(unmatchedFrom[i].text, unmatchedTo[j].text);
      if (sim >= 0.35) {
        pairs.push({ i, j, sim });
      }
    }
  }
  pairs.sort((a, b) => b.sim - a.sim);

  const pairedFrom = new Set();
  const pairedTo = new Set();
  for (const { i, j } of pairs) {
    if (pairedFrom.has(i) || pairedTo.has(j)) continue;
    pairedFrom.add(i);
    pairedTo.add(j);
    const before = unmatchedFrom[i].text;
    const after = unmatchedTo[j].text;
    push({
      type: 'modified',
      section: sectionHeading,
      before,
      after,
      title: clip(after),
      inline: diffWords(before, after),
    });
  }

  for (let i = 0; i < unmatchedFrom.length; i++) {
    if (pairedFrom.has(i)) continue;
    const before = unmatchedFrom[i].text;
    push({
      type: 'removed',
      section: sectionHeading,
      before,
      after: '',
      title: clip(before),
      inline: [],
    });
  }

  for (let j = 0; j < unmatchedTo.length; j++) {
    if (pairedTo.has(j)) continue;
    const after = unmatchedTo[j].text;
    push({
      type: 'added',
      section: sectionHeading,
      before: '',
      after,
      title: clip(after),
      inline: [],
    });
  }
}

/**
 * Section-aware diff. Aligns sections by normalized heading (falling back to similarity),
 * then aligns sentences within each section by token similarity. Never pairs across sections.
 * @returns {{ id: string, type: 'added'|'removed'|'modified', section: string, before: string,
 *   after: string, title: string, inline: {value: string, added?: boolean, removed?: boolean}[] }[]}
 */
export function diffBlocks(fromBlocks, toBlocks) {
  const fromSections = groupIntoSections(fromBlocks);
  const toSections = groupIntoSections(toBlocks);

  const changes = [];
  const push = (c) => changes.push({ id: `c${changes.length + 1}`, ...c });

  const matchedTo = new Set();
  const sectionPairs = [];

  // 1. Align sections by exact normalized heading
  const unmatchedFromSec = [];
  for (const fs of fromSections) {
    const idx = toSections.findIndex((ts, j) => !matchedTo.has(j) && ts.norm === fs.norm);
    if (idx !== -1) {
      matchedTo.add(idx);
      sectionPairs.push({ from: fs, to: toSections[idx] });
    } else {
      unmatchedFromSec.push(fs);
    }
  }

  // 2. Fallback: align renamed sections by heading similarity
  const stillUnmatchedFrom = [];
  for (const fs of unmatchedFromSec) {
    let bestIdx = -1;
    let bestSim = 0;
    for (let j = 0; j < toSections.length; j++) {
      if (matchedTo.has(j)) continue;
      const sim = tokenSimilarity(fs.heading, toSections[j].heading);
      if (sim >= 0.5 && sim > bestSim) {
        bestSim = sim;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1) {
      matchedTo.add(bestIdx);
      sectionPairs.push({ from: fs, to: toSections[bestIdx] });
    } else {
      stillUnmatchedFrom.push(fs);
    }
  }

  // 3. Diff within each aligned section
  for (const { from, to } of sectionPairs) {
    diffWithinSection(from.blocks, to.blocks, to.heading || from.heading, push);
  }

  // 4. Removed sections
  for (const fs of stillUnmatchedFrom) {
    for (const fb of fs.blocks) {
      push({
        type: 'removed',
        section: fs.heading,
        before: fb.text,
        after: '',
        title: clip(fb.text),
        inline: [],
      });
    }
  }

  // 5. Added sections
  for (let j = 0; j < toSections.length; j++) {
    if (matchedTo.has(j)) continue;
    const ts = toSections[j];
    for (const tb of ts.blocks) {
      push({
        type: 'added',
        section: ts.heading,
        before: '',
        after: tb.text,
        title: clip(tb.text),
        inline: [],
      });
    }
  }

  return changes;
}

// ---------------------------------------------------------------------------
// 3. Classification (rule-based, draft only)
// ---------------------------------------------------------------------------

export const TASK_TYPES = [
  { type: 'reConsent', label: 'Re-consent', verb: 'Re-consent participants' },
  { type: 'irbApproval', label: 'IRB approval', verb: 'Submit amendment for IRB / ethics approval' },
  { type: 'retraining', label: 'Retraining', verb: 'Retrain site staff on protocol changes' },
  { type: 'formUpdates', label: 'Form updates', verb: 'Update site forms and eCRF' },
];

const RULES = {
  reConsent:
    /\b(consent|icf|assent|participant information|patient information|withdraw\w*|confidentiality|privacy|data sharing|data protection|risks?|side effects?|adverse)\b/i,
  irbApproval:
    /\b(irb|iec|ethics?|inclusion|exclusion|eligib\w*|endpoints?|objectives?|sample size|study design|randomi[sz]\w*|dos(e|es|ing|age)|cohorts?|population|age (limit|range)|safety|risks?|regulatory|submission|stopping rules?|discontinuation)\b/i,
  retraining:
    /\b(procedures?|visits?|schedule[sd]?|windows?|assessments?|sampling|ecg|telemetry|administration|infusion|dos(e|es|ing|age)|monitoring|collection|storage|handling|sops?|training|blind\w*|screening|follow-?up|checklists?)\b/i,
  // "forms?" must not match a consent form: that is a participant document, not site data capture.
  formUpdates:
    /\b(crf|ecrf|(?<!consent\s)forms?|case report|data collection|questionnaires?|diary|logs?|source documents?|checklists?|templates?|worksheets?|inclusion|exclusion|eligib\w*|sampling|schedule[sd]?|windows?)\b/i,
};

const REASONS = {
  reConsent: 'Suggested: review participant consent/risk wording',
  irbApproval: 'Suggested: review for IRB / ethics submission',
  retraining: 'Suggested: retrain site staff on updated procedure',
  formUpdates: 'Suggested: update site forms / eCRF',
};

const AREAS = [
  { label: 'Criteria', tone: 'info', re: /\b(inclusion|exclusion|eligib\w*|age (limit|range)|weight|diagnosis)\b/i },
  { label: 'Consent', tone: 'purple', re: /\b(consent|icf|assent|participant information)\b/i },
  { label: 'Safety', tone: 'danger', re: /\b(safety|adverse|ecg|telemetry|risks?|stopping rules?|hours?)\b/i },
  { label: 'Dosing / PK', tone: 'warning', re: /\b(dos(e|es|ing|age)|pk|pharmacokinetic\w*|sampling|infusion|mg)\b/i },
  { label: 'Regulatory', tone: 'purple', re: /\b(irb|iec|ethics?|regulatory|submission|appendix)\b/i },
  { label: 'Procedures', tone: 'neutral', re: /\b(procedures?|visits?|schedule[sd]?|windows?|assessments?|follow-?up|days?)\b/i },
];

/** Attach impacts (suggested task types and why, naming the changed text) and an area tag to a change. */
export function classifyChange(change) {
  const snippet = clip(change.type === 'removed' ? change.before : change.after, 55);
  const text = `${change.section} ${change.type === 'removed' ? change.before : `${change.after} ${change.before}`}`;
  const impacts = TASK_TYPES.filter(({ type }) => RULES[type].test(text)).map(({ type, label }) => ({
    type,
    label,
    reason: `${REASONS[type]} ("${snippet}")`,
  }));
  // Classify by section heading first, then fall back to full change text
  const area = AREAS.find((a) => a.re.test(change.section || ''))
    || AREAS.find((a) => a.re.test(text))
    || { label: 'General', tone: 'neutral' };
  return { ...change, impacts, area: area.label, areaTone: area.tone };
}

export function analyzeBlocks(fromBlocks, toBlocks) {
  return diffBlocks(fromBlocks, toBlocks).map(classifyChange);
}

// ---------------------------------------------------------------------------
// 4. Per-site plan
// ---------------------------------------------------------------------------

export function defaultDueDate(effectiveDate, now = new Date()) {
  if (effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return effectiveDate;
  const d = new Date(now);
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

export const taskKey = (site, type) => `${site}|${type}`;

/**
 * One task per site per needed task type (not per change), so the site is not flooded.
 * @param {ReturnType<typeof analyzeBlocks>} changes
 * @param {{ id?: string, name: string }[]} sites
 */
export function buildPlan(changes, sites, { label, dueDate }) {
  const activeTypes = TASK_TYPES.filter(({ type }) => changes.some((c) => c.impacts.some((i) => i.type === type)));

  const planSites = sites.map((site) => ({
    site: site.name,
    siteId: site.id ?? null,
    tasks: activeTypes.map(({ type, label: typeLabel, verb }) => ({
      key: taskKey(site.name, type),
      type,
      typeLabel,
      title: `${verb} - ${label}`,
      dueDate,
      changeIds: changes.filter((c) => c.impacts.some((i) => i.type === type)).map((c) => c.id),
    })),
  }));

  return {
    taskTypes: activeTypes.map(({ type, label: l }) => ({ type, label: l })),
    sites: planSites,
    taskCount: planSites.reduce((n, s) => n + s.tasks.length, 0),
  };
}

// ---------------------------------------------------------------------------
// 5. Jira description (Atlassian Document Format)
// ---------------------------------------------------------------------------

const textNode = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text });
const paragraph = (...content) => ({ type: 'paragraph', content });

/** ADF body for a created task: why it exists, which changes caused it, and a link back. */
export function buildTaskDescription({ task, site, label, pageUrl, changes, approvedBy }) {
  const related = changes.filter((c) => task.changeIds.includes(c.id));
  const shown = related.slice(0, 8);

  const content = [
    paragraph(textNode(`Protocol amendment task for ${site}: ${label}.`)),
    paragraph(textNode(`Needed because: ${REASONS[task.type]}.`)),
  ];
  if (shown.length) {
    content.push(paragraph(textNode('Related protocol changes:', [{ type: 'strong' }])));
    content.push({
      type: 'bulletList',
      content: shown.map((c) => ({
        type: 'listItem',
        content: [paragraph(textNode(`${c.section ? `${c.section}: ` : ''}${c.title}`))],
      })),
    });
    if (related.length > shown.length) {
      content.push(paragraph(textNode(`...and ${related.length - shown.length} more.`)));
    }
  }
  if (pageUrl) {
    content.push(
      paragraph(
        textNode('Protocol page: '),
        textNode(pageUrl, [{ type: 'link', attrs: { href: pageUrl } }]),
      ),
    );
  }
  content.push(
    paragraph(
      textNode(
        `Created from an amendment analysis that was reviewed and approved${approvedBy ? ` by ${approvedBy}` : ''}. ` +
          'Draft generated automatically - verify against the protocol.',
      ),
    ),
  );
  return { version: 1, type: 'doc', content };
}

/** Label used in titles and in the dedupe tag, e.g. "Protocol v2 -> v3". */
export const amendmentLabel = (pageTitle, fromVersion, toVersion) =>
  `${pageTitle} (v${fromVersion} to v${toVersion})`;

/** Tag stored as a Jira label so re-running the same approval does not create duplicates. */
export const amendmentTag = (pageId, fromVersion, toVersion) =>
  `amendment-${pageId}-v${fromVersion}-v${toVersion}`;
