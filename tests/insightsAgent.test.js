import assert from 'node:assert/strict';
import test from 'node:test';
import { detectPatterns, detectPatternsWithAudit } from '../src/backend/engine/detectPatterns.js';
import { buildSignalsSummary } from '../src/backend/agentInsights.js';
import { SAMPLE_DEVIATIONS } from '../src/backend/services/sampleData.js';

test('detectPatterns runs across deviations to surface repeat site clusters and anomalies', () => {
  const rules = {
    siteCluster: { threshold: 3, windowDays: 30 },
    crossSiteRootCause: { threshold: 2, highAlertSites: 3, windowDays: 30 },
    siteOutlier: { meanMultiplier: 2, minimumSites: 3, minimumCount: 3, windowDays: 30 },
    majorSpike: { threshold: 2, windowDays: 14 },
    repeatAfterCapa: { windowDays: 90 },
  };

  const alerts = detectPatterns(SAMPLE_DEVIATIONS, rules, Date.parse('2026-11-20T00:00:00Z'));
  assert.ok(alerts.length >= 2, 'Should detect pattern clusters in sample deviations');

  const siteCluster = alerts.find(a => a.rule === 'SITE_CLUSTER');
  assert.ok(siteCluster, 'Should detect site cluster');
  assert.equal(siteCluster.dimensions?.site, 'Site 4');
});

test('detectPatterns returns empty array when given zero deviations', () => {
  const rules = {
    siteCluster: { threshold: 3, windowDays: 30 },
    crossSiteRootCause: { threshold: 2, highAlertSites: 3, windowDays: 30 },
    siteOutlier: { meanMultiplier: 2, minimumSites: 3, minimumCount: 3, windowDays: 30 },
    majorSpike: { threshold: 2, windowDays: 14 },
    repeatAfterCapa: { windowDays: 90 },
  };

  const alerts = detectPatterns([], rules);
  assert.deepEqual(alerts, []);
});

test('detectPatternsWithAudit detects site cluster, cross-site root cause, and cross-site summary phrase with issueKeys', () => {
  const now = Date.now();
  const recent = new Date(now - 5 * 86_400_000).toISOString();
  const fixture = [
    { key: 'TRIAL-2', site: 'Site 4', category: 'minor', rootCause: 'Training', summary: 'Visit window missed by 3 days', dateDetected: recent, created: recent },
    { key: 'TRIAL-3', site: 'Site 2', category: 'minor', rootCause: 'Training', summary: 'Visit window missed by 2 days', dateDetected: recent, created: recent },
    { key: 'TRIAL-4', site: 'Site 4', category: 'minor', rootCause: 'Training', summary: 'Visit window missed by 4 days', dateDetected: recent, created: recent },
    { key: 'TRIAL-5', site: 'Site 1', category: 'major', rootCause: 'Process', summary: 'Consent form signed on outdated version', dateDetected: recent, created: recent },
    { key: 'TRIAL-6', site: 'Site 1', category: 'major', rootCause: 'Documentation', summary: 'Source document missing signature', dateDetected: recent, created: recent },
  ];
  const rules = {
    siteCluster: { threshold: 2, windowDays: 30 },
    crossSiteRootCause: { threshold: 2, highAlertSites: 3, windowDays: 30 },
    siteOutlier: { meanMultiplier: 2, minimumSites: 3, minimumCount: 3, windowDays: 30 },
    majorSpike: { threshold: 2, windowDays: 14 },
    repeatAfterCapa: { windowDays: 90 },
  };

  const { alerts, rulesChecked } = detectPatternsWithAudit(fixture, rules, now);
  assert.ok(alerts.length >= 3);
  assert.equal(rulesChecked.length, 6);

  for (const a of alerts) {
    assert.ok(Array.isArray(a.ticketKeys) && a.ticketKeys.length > 0, `Signal ${a.id} lacks ticketKeys`);
    assert.ok(typeof a.patternType === 'string' && a.patternType.length > 0);
    assert.ok(typeof a.ruleName === 'string' && a.ruleName.length > 0);
    assert.ok(typeof a.severity === 'string' && ['High', 'Medium', 'Low'].includes(a.severity));
    assert.ok(typeof a.severityRule === 'string' && a.severityRule.length > 0);
    assert.ok(typeof a.why === 'string' && a.why.includes(a.severityRule), `Signal ${a.id} why must include severityRule`);
    assert.ok(a.dateRange && a.dateRange.earliest && a.dateRange.latest);
  }

  for (const r of rulesChecked) {
    assert.equal(typeof r.ruleName, 'string');
    assert.equal(typeof r.ran, 'boolean');
    assert.equal(typeof r.matchCount, 'number');
  }

  const site4Cluster = alerts.find(a => a.rule === 'SITE_CLUSTER' && a.dimensions?.site === 'Site 4');
  assert.ok(site4Cluster);
  assert.deepEqual(site4Cluster.ticketKeys.sort(), ['TRIAL-2', 'TRIAL-4']);

  const trainingCross = alerts.find(a => a.rule === 'CROSS_SITE_ROOT_CAUSE' && a.dimensions?.rootCause === 'Training');
  assert.ok(trainingCross);
  assert.deepEqual(trainingCross.sites, ['Site 2', 'Site 4']);

  const phraseCross = alerts.find(a => a.rule === 'CROSS_SITE_SUMMARY_PHRASE' && a.dimensions?.phrase === 'visit window missed');
  assert.ok(phraseCross);
  assert.deepEqual(phraseCross.ticketKeys.sort(), ['TRIAL-2', 'TRIAL-3', 'TRIAL-4']);

  const summary = buildSignalsSummary(alerts, rulesChecked, false);
  assert.ok(summary.includes('Suggested follow-up for the study team to confirm'));
  assert.ok(!summary.includes('CROSS_SITE_SUMMARY_PHRASE') || !summary.includes('Rules checked with 0 matches (not detected): CROSS_SITE_SUMMARY_PHRASE'));
  assert.ok(!summary.includes('temperature'));
});
