import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STANDARD_FIELD_ALIASES,
  matchCustomField,
  normalizeFieldName,
} from '../src/backend/lib/fields.js';
import {
  deviationsInWindow,
  deviationsInProject,
} from '../src/backend/lib/jql.js';
import { buildAtAGlanceBlock, rankSimilarDeviations, selectTargetSpace, textToAdf } from '../src/backend/agent.js';
import { textToStorageHtml } from '../src/backend/services/confluence.js';
import { getSampleDashboardData, SAMPLE_DEVIATIONS } from '../src/backend/services/sampleData.js';

test('normalizeFieldName handles case, trim, whitespace collapse and punctuation', () => {
  assert.equal(normalizeFieldName('Site'), 'site');
  assert.equal(normalizeFieldName('  site  '), 'site');
  assert.equal(normalizeFieldName('Date Detected'), 'date detected');
  assert.equal(normalizeFieldName('date_detected'), 'date detected');
  assert.equal(normalizeFieldName('Root-Cause'), 'root cause');
  assert.equal(normalizeFieldName('Subject ID'), 'subject id');
});

test('matchCustomField accurately finds fields by alias across various casing styles', () => {
  const fields = [
    { id: 'customfield_1001', name: 'site' },
    { id: 'customfield_1002', name: 'Category' },
    { id: 'customfield_1003', name: 'Root cause' },
    { id: 'customfield_1004', name: 'Subject ID' },
    { id: 'customfield_1005', name: 'date detected' },
    { id: 'customfield_1006', name: 'Report status' },
    { id: 'customfield_1007', name: 'Protocol version' },
  ];

  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.site), 'customfield_1001');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.category), 'customfield_1002');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.rootCause), 'customfield_1003');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.subjectId), 'customfield_1004');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.dateDetected), 'customfield_1005');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.reportStatus), 'customfield_1006');
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.protocolVersion), 'customfield_1007');
});

test('matchCustomField gracefully returns null for missing fields without throwing', () => {
  const fields = [
    { id: 'customfield_1001', name: 'Summary' },
  ];
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.site), null);
  assert.equal(matchCustomField(fields, STANDARD_FIELD_ALIASES.reportStatus), null);
});

test('JQL queries support dynamic project keys, arrays of keys, and ALL', () => {
  const single = deviationsInProject('DEMO', 'Protocol Deviation');
  assert.equal(single, 'project = DEMO AND issuetype = "Protocol Deviation"');

  const multi = deviationsInProject(['DEMO', 'TRIAL'], 'Protocol Deviation');
  assert.equal(multi, 'project in (DEMO, TRIAL) AND issuetype = "Protocol Deviation"');

  const all = deviationsInProject('ALL', 'Protocol Deviation');
  assert.equal(all, 'project is not null AND issuetype = "Protocol Deviation"');
});

test('Sample data contains realistic clinical trial records and pattern clusters', () => {
  const sample = getSampleDashboardData();
  assert.equal(sample.isSampleData, true);
  assert.equal(sample.kpis.totalCount, 12);
  assert.equal(sample.kpis.open, 11);
  assert.equal(sample.kpis.overdueCapas, 2);
  assert.ok(sample.insight && sample.insight.site.includes('Site 4'));
  assert.ok(sample.alerts.length >= 2);

  // Validate repeat visit window deviations at Site 4
  const site4Deviations = SAMPLE_DEVIATIONS.filter(d => d.site === 'Site 4');
  assert.ok(site4Deviations.length >= 3);
  const trainingSite4 = site4Deviations.filter(d => d.rootCause === 'Training');
  assert.ok(trainingSite4.length >= 2);
});

test('textToAdf accurately converts markdown headings, bold text, and bullet lists', () => {
  const markdown = `# Clinical Deviation Report
**Summary:** Late visit window.
* Issue Key: CLIN-101
* Root Cause: Scheduling conflict`;

  const adf = textToAdf(markdown);
  assert.equal(adf.type, 'doc');
  assert.equal(adf.version, 1);
  assert.equal(adf.content[0].type, 'heading');
  assert.equal(adf.content[0].attrs.level, 3);
  assert.equal(adf.content[0].content[0].text, 'Clinical Deviation Report');

  assert.equal(adf.content[1].type, 'paragraph');
  assert.equal(adf.content[1].content[0].marks[0].type, 'strong');
  assert.equal(adf.content[1].content[0].text, 'Summary:');

  assert.equal(adf.content[2].type, 'bulletList');
  assert.equal(adf.content[2].content.length, 2);
  assert.equal(adf.content[2].content[0].type, 'listItem');
});

test('textToAdf and textToStorageHtml promote plain report section titles to headings', () => {
  const report = `What happened
- Visit occurred 3 days late.
Impact (subject safety and data integrity)
No safety impact.
**Root cause:**
Training gap.`;

  const adf = textToAdf(report);
  const headings = adf.content.filter(n => n.type === 'heading');
  assert.equal(headings.length, 3);
  assert.ok(headings.every(h => h.attrs.level === 3));

  const html = textToStorageHtml(report);
  assert.ok(html.includes('<h2>What happened</h2>'));
  assert.ok(html.includes('<h2>Impact (subject safety and data integrity)</h2>'));
  assert.ok(html.includes('<h2>Root cause</h2>'));
  assert.ok(html.includes('<ul>\n<li>Visit occurred 3 days late.</li>\n</ul>'));
});

test('rankSimilarDeviations ranks TRIAL-4 above TRIAL-5 for TRIAL-3 with explainable reasons', () => {
  const trial3 = {
    key: 'TRIAL-3',
    site: 'Site 2',
    rootCause: 'Training',
    protocolVersion: 'v2.2',
    summary: 'Visit window missed by 2 days',
  };
  const candidates = [
    { key: 'TRIAL-4', site: 'Site 1', rootCause: 'Training', protocolVersion: 'v2.2', summary: 'Visit window missed by 4 days' },
    { key: 'TRIAL-5', site: 'Site 3', rootCause: 'Consent', protocolVersion: 'v2.2', summary: 'Consent form signed on outdated version' },
  ];
  const ranked = rankSimilarDeviations(trial3, candidates);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].key, 'TRIAL-4');
  assert.ok(ranked[0].reason.includes('same root cause: Training'));
  assert.ok(ranked[0].reason.includes('same protocol version: v2.2'));
});

test('buildAtAGlanceBlock includes non-empty fields, Jira link, and Report status', () => {
  const block = buildAtAGlanceBlock('TRIAL-3', {
    site: 'Site 2',
    subjectId: 'SUBJ-0012',
    category: '',
    protocolVersion: 'v2.2',
  }, 'Draft');
  assert.ok(block.includes('[TRIAL-3](/browse/TRIAL-3)'));
  assert.ok(block.includes('**Site:** Site 2'));
  assert.ok(block.includes('**Subject ID:** SUBJ-0012'));
  assert.ok(!block.includes('**Category:**'));
  assert.ok(block.includes('**Report status:** Draft'));
});

test('textToAdf converts [text](url) to ADF link marks and --- to ADF rule nodes', () => {
  const md = `### At a glance
- **Ticket:** [TRIAL-2](/browse/TRIAL-2)

---
**Confluence Report Page:** [Protocol Deviation Report - TRIAL-2](https://example.atlassian.net/wiki/spaces/CLIN/pages/123)`;

  const adf = textToAdf(md);
  assert.equal(adf.content[0].type, 'heading');
  assert.equal(adf.content[0].attrs.level, 3);
  const listLink = adf.content[1].content[0].content[0].content.find(n => n.marks?.some(m => m.type === 'link'));
  assert.equal(listLink.text, 'TRIAL-2');
  assert.equal(listLink.marks[0].attrs.href, '/browse/TRIAL-2');
  assert.equal(adf.content[2].type, 'rule');
  const pageLink = adf.content[3].content.find(n => n.marks?.some(m => m.type === 'link'));
  assert.equal(pageLink.text, 'Protocol Deviation Report - TRIAL-2');
  assert.equal(pageLink.marks[0].attrs.href, 'https://example.atlassian.net/wiki/spaces/CLIN/pages/123');
});

test('rankSimilarDeviations is symmetric: TRIAL-2/3/4 match each other, TRIAL-5 matches none', () => {
  const tickets = [
    { key: 'TRIAL-2', site: 'Site 4', rootCause: 'Training', protocolVersion: 'v2.2', summary: 'Visit window missed by 3 days' },
    { key: 'TRIAL-3', site: 'Site 2', rootCause: 'Training', protocolVersion: 'v2.2', summary: 'Visit window missed by 2 days' },
    { key: 'TRIAL-4', site: 'Site 4', rootCause: 'Training', protocolVersion: 'v2.2', summary: 'Visit window missed by 4 days' },
    { key: 'TRIAL-5', site: 'Site 1', rootCause: 'Process', protocolVersion: 'v2.1', summary: 'Consent form signed on outdated version' },
  ];

  const matches = new Map(tickets.map(t => [t.key, new Set(rankSimilarDeviations(t, tickets).map(r => r.key))]));
  for (const a of tickets) {
    for (const b of tickets) {
      if (a.key === b.key) continue;
      assert.equal(matches.get(a.key).has(b.key), matches.get(b.key).has(a.key), `${a.key} <-> ${b.key} must be symmetric`);
    }
  }
  assert.deepEqual([...matches.get('TRIAL-2')].sort(), ['TRIAL-3', 'TRIAL-4']);
  assert.deepEqual([...matches.get('TRIAL-3')].sort(), ['TRIAL-2', 'TRIAL-4']);
  assert.deepEqual([...matches.get('TRIAL-4')].sort(), ['TRIAL-2', 'TRIAL-3']);
  assert.equal(matches.get('TRIAL-5').size, 0);
});

test('selectTargetSpace prefers Clinical/Trial space and avoids EO when another space exists', () => {
  const spaces = [
    { id: '1', key: 'EO', name: 'Enterprise Operations' },
    { id: '2', key: 'ENG', name: 'Engineering' },
    { id: '3', key: 'CT', name: 'Clinical Trials' },
  ];
  assert.equal(selectTargetSpace(spaces, '').key, 'CT');
  assert.equal(selectTargetSpace(spaces.slice(0, 2), '').key, 'ENG');
  assert.equal(selectTargetSpace(spaces, '1').key, 'EO');
});

test('TRIAL-2 report shape: Jira ADF and Confluence HTML contain At a glance, 5 headings, similar deviations, and footer', () => {
  const header = buildAtAGlanceBlock('TRIAL-2', {
    site: 'Site 4',
    subjectId: 'SUBJ-0022',
    category: 'Minor',
    protocolVersion: 'v2.2',
    dateDetected: '2026-11-28',
  }, 'Draft');

  const body = `${header}

What happened
Visit window missed by 3 days.

Impact (subject safety and data integrity)
No subject safety impact.

Root cause
Training

Corrective action
Re-train coordinator.

Preventive action
Add calendar reminder.

Related Historical Deviations
- TRIAL-3: Visit window missed by 2 days (same root cause: Training; same protocol version: v2.2)
- TRIAL-4: Visit window missed by 4 days (same root cause: Training; same protocol version: v2.2)

---
AI-generated draft saved after user confirmation. Supports the process; not a validated system of record.`;

  const adf = textToAdf(body);
  const adfHeadings = adf.content.filter(n => n.type === 'heading').map(n => n.content.map(c => c.text).join(''));
  assert.ok(adfHeadings.includes('At a glance'));
  assert.ok(adfHeadings.includes('What happened'));
  assert.ok(adfHeadings.includes('Impact (subject safety and data integrity)'));
  assert.ok(adfHeadings.includes('Root cause'));
  assert.ok(adfHeadings.includes('Corrective action'));
  assert.ok(adfHeadings.includes('Preventive action'));
  assert.ok(adf.content.some(n => n.type === 'rule'));
  assert.ok(JSON.stringify(adf).includes('AI-generated draft saved after user confirmation. Supports the process; not a validated system of record.'));

  const html = textToStorageHtml(body);
  assert.ok(html.includes('<h2>At a glance</h2>'));
  assert.ok(html.includes('<h2>What happened</h2>'));
  assert.ok(html.includes('<h2>Root cause</h2>'));
  assert.ok(html.includes('TRIAL-3'));
  assert.ok(html.includes('same root cause: Training'));
  assert.ok(html.includes('AI-generated draft saved after user confirmation. Supports the process; not a validated system of record.'));
});
