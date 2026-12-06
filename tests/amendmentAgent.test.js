import assert from 'node:assert/strict';
import test from 'node:test';
import {
  htmlToBlocks,
  analyzeBlocks,
  buildPlan,
} from '../src/backend/lib/amendmentAnalysis.js';

test('htmlToBlocks converts storage XHTML and preserves section headings', () => {
  const html = `
    <h2>Inclusion Criteria</h2>
    <p>Patients aged 18 to 65 with confirmed diagnosis.</p>
    <h2>Schedule of Activities</h2>
    <p>Visit 2 window changed to within 3 days.</p>
  `;
  const blocks = htmlToBlocks(html);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].section, 'Inclusion Criteria');
  assert.ok(blocks[0].text.includes('Patients aged 18 to 65'));
  assert.equal(blocks[1].section, 'Schedule of Activities');
  assert.ok(blocks[1].text.includes('Visit 2 window'));
});

test('analyzeBlocks groups diffs into classified clinical change categories', () => {
  const v1 = [
    { section: 'Inclusion Criteria', text: 'Patients aged 18 to 65 with confirmed diagnosis.' },
    { section: 'Schedule of Activities', text: 'Visit 2 window is within 7 days.' },
  ];
  const v2 = [
    { section: 'Inclusion Criteria', text: 'Patients aged 18 to 75 with confirmed diagnosis.' },
    { section: 'Schedule of Activities', text: 'Visit 2 window is within 3 days.' },
  ];

  const changes = analyzeBlocks(v1, v2);
  assert.ok(changes.length >= 2);
  const criteriaChange = changes.find(c => c.area === 'Criteria');
  const procedureChange = changes.find(c => c.area === 'Procedures');

  assert.ok(criteriaChange, 'Criteria change should be identified');
  assert.ok(procedureChange, 'Procedure change should be identified');
  assert.equal(criteriaChange.section, 'Inclusion Criteria');
  assert.ok(criteriaChange.after.includes('18 to 75'));
});

test('buildPlan produces per-site rollout tasks with deduplicated task types', () => {
  const v1 = [{ section: 'Protocol', text: 'Initial study design without specific dosing rules.' }];
  const v2 = [{ section: 'Protocol', text: 'Ethics committee and IRB approved revised dosing and consent guidelines.' }];
  const changes = analyzeBlocks(v1, v2);
  assert.ok(changes.length > 0);

  const sites = [
    { id: '1001', name: 'Site 1' },
    { id: '1002', name: 'Site 2' },
  ];

  const plan = buildPlan(changes, sites, {
    label: 'Protocol v2.1',
    dueDate: '2026-12-15',
  });

  assert.equal(plan.sites.length, 2);
  assert.ok(plan.taskCount > 0);
  const site1 = plan.sites.find(s => s.site === 'Site 1');
  assert.ok(site1 && site1.tasks.length > 0);
});

test('section-aware diff produces exactly 5 changes for Protocol v2.0 v1->v2 without cross-section pairing', () => {
  const v1Html = `
    <h2>Eligibility</h2>
    <p>Adults aged 18 to 65 years with a confirmed diagnosis.</p>
    <p>Participants must have a body weight above 50 kg.</p>
    <h2>Visit schedule</h2>
    <p>Visit 1 (screening) occurs at day 0.</p>
    <p>Visit 3 must occur between day 28 and day 30.</p>
    <h2>Dosing</h2>
    <p>The study drug is given once daily at 10 mg.</p>
    <h2>Safety reporting</h2>
    <p>Serious adverse events must be reported within 24 hours.</p>
    <h2>Informed consent</h2>
    <p>Participants sign consent form version 1.2 before any study procedure.</p>
  `;
  const v2Html = `
    <h2>Eligibility</h2>
    <p>Adults aged 18 to 65 years with a confirmed diagnosis.</p>
    <p>Participants must have a body weight above 45 kg.</p>
    <h2>Visit schedule</h2>
    <p>Visit 1 (screening) occurs at day 0.</p>
    <p>Visit 3 must occur between day 26 and day 32.</p>
    <h2>Dosing</h2>
    <p>The study drug is given once daily at 15 mg.</p>
    <h2>Safety reporting</h2>
    <p>Serious adverse events must be reported within 12 hours.</p>
    <h2>Informed consent</h2>
    <p>Participants sign consent form version 1.3 before any study procedure.</p>
  `;

  const changes = analyzeBlocks(htmlToBlocks(v1Html), htmlToBlocks(v2Html));
  assert.equal(changes.length, 5);
  assert.ok(changes.every(c => c.type === 'modified'));
  assert.deepEqual(
    changes.map(c => c.section),
    ['Eligibility', 'Visit schedule', 'Dosing', 'Safety reporting', 'Informed consent'],
  );

  const weightChange = changes[0];
  assert.ok(weightChange.inline.some(p => p.removed && p.value.includes('50')));
  assert.ok(weightChange.inline.some(p => p.added && p.value.includes('45')));
});

test('section-aware diff handles added section, removed section, and unchanged page', () => {
  const v1 = htmlToBlocks('<h2>Eligibility</h2><p>Age 18 to 65.</p><h2>Legacy Appendix</h2><p>Legacy text.</p>');
  const v2 = htmlToBlocks('<h2>Eligibility</h2><p>Age 18 to 65.</p><h2>Safety Monitoring</h2><p>Added text.</p>');

  const changes = analyzeBlocks(v1, v2);
  assert.equal(changes.length, 2);
  assert.equal(changes[0].type, 'removed');
  assert.equal(changes[0].section, 'Legacy Appendix');
  assert.equal(changes[1].type, 'added');
  assert.equal(changes[1].section, 'Safety Monitoring');

  const unchanged = analyzeBlocks(v1, v1);
  assert.equal(unchanged.length, 0);
});
