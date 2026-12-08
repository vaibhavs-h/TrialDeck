import assert from 'node:assert/strict';
import test from 'node:test';
import { kvs } from '@forge/kvs';
import { handler } from '../src/backend/index.js';
import { filterDeviations } from '../src/backend/services/deviationData.js';
import { findRepeatSites } from '../src/backend/engine/detectPatterns.js';
import * as agent from '../src/backend/agent.js';
import * as agentAmendment from '../src/backend/agentAmendment.js';
import * as agentInsights from '../src/backend/agentInsights.js';
import { handler as triggerHandler } from '../src/backend/triggers/issueEvent.js';

function makeIssue(key, { site, category, rootCause, summary, dateDetected, status = 'In Progress', statusCat = 'indeterminate', reportStatus = 'Draft', dueDate = null }) {
  return {
    id: key.replace('-', ''),
    key,
    fields: {
      project: { id: '10000', key: 'TD', name: 'TrialDeck Study' },
      issuetype: { id: '10001', name: 'Protocol Deviation', subtask: false },
      summary,
      description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: summary }] }] },
      status: { name: status, statusCategory: { key: statusCat, name: statusCat } },
      created: `${dateDetected}T10:00:00.000Z`,
      duedate: dueDate,
      assignee: { accountId: 'acc-1', displayName: 'Dr. Monitor' },
      reporter: { accountId: 'acc-2', displayName: 'Coordinator' },
      issuelinks: [],
      customfield_10101: { id: `site-${site}`, value: site },
      customfield_10102: { id: `cat-${category}`, value: category },
      customfield_10103: `SUBJ-00${key.split('-')[1]}`,
      customfield_10104: { id: 'pv-1', value: 'v2.1' },
      customfield_10105: { id: `rc-${rootCause}`, value: rootCause },
      customfield_10106: dateDetected,
      customfield_10107: { id: `rs-${reportStatus}`, value: reportStatus },
    },
    names: {
      customfield_10101: 'site',
      customfield_10102: 'category',
      customfield_10103: 'Subject ID',
      customfield_10104: 'Protocol version',
      customfield_10105: 'Root cause',
      customfield_10106: 'date detected',
      customfield_10107: 'Report status',
    },
  };
}

const todayIso = new Date().toISOString().slice(0, 10);
const daysAgoIso = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const EIGHT_REAL_TICKETS = [
  makeIssue('TD-1', { site: 'Site Alpha', category: 'Major', rootCause: 'Training', summary: 'Missed visit window by 4 days', dateDetected: daysAgoIso(5) }),
  makeIssue('TD-2', { site: 'Site Alpha', category: 'Minor', rootCause: 'Training', summary: 'Late visit window documentation', dateDetected: daysAgoIso(10) }),
  makeIssue('TD-3', { site: 'Site Beta', category: 'Major', rootCause: 'Training', summary: 'Consent form version outdated', dateDetected: daysAgoIso(8) }),
  makeIssue('TD-4', { site: 'Site Beta', category: 'Major', rootCause: 'Process', summary: 'Consent signature missing date', dateDetected: daysAgoIso(12) }),
  makeIssue('TD-5', { site: 'Site Gamma', category: 'Minor', rootCause: 'Equipment', summary: 'Thermometer calibration overdue', dateDetected: daysAgoIso(15) }),
  makeIssue('TD-6', { site: 'Site Gamma', category: 'Minor', rootCause: 'Training', summary: 'Staff retraining log incomplete', dateDetected: daysAgoIso(20) }),
  makeIssue('TD-7', { site: 'Site Delta', category: 'Major', rootCause: 'Documentation', summary: 'SAE reporting delayed beyond 24h', dateDetected: daysAgoIso(4) }),
  makeIssue('TD-8', { site: 'Site Epsilon', category: 'Minor', rootCause: 'Process', summary: 'Sample shipment temperature log missing', dateDetected: daysAgoIso(7), status: 'Done', statusCat: 'done' }),
];

const JIRA_FIELDS = [
  { id: 'customfield_10101', name: 'site', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } },
  { id: 'customfield_10102', name: 'category', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } },
  { id: 'customfield_10103', name: 'Subject ID', schema: { type: 'string' } },
  { id: 'customfield_10104', name: 'Protocol version', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } },
  { id: 'customfield_10105', name: 'Root cause', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } },
  { id: 'customfield_10106', name: 'date detected', schema: { type: 'date' } },
  { id: 'customfield_10107', name: 'Report status', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } },
];

function mockHeaders() {
  return {
    get: (name) => (name.toLowerCase() === 'forge-proxy-error' ? null : 'application/json'),
  };
}

function jsonResponse(data, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: mockHeaders(),
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

function invokeResolver(functionKey, payload = {}) {
  return handler({ call: { functionKey, payload }, context: { extension: { issue: { key: 'TD-1' } } } });
}

test('runtime smoke tests: all resolvers and Rovo actions', async (t) => {
  const store = new Map();
  const origGet = kvs.get;
  const origSet = kvs.set;
  const origDelete = kvs.delete;
  const origFetch = global.__forge_fetch__;

  let scenario = 'eight_tickets';

  kvs.get = async (key) => store.get(key);
  kvs.set = async (key, val) => { store.set(key, val); };
  kvs.delete = async (key) => { store.delete(key); };

  global.__forge_fetch__ = async (_auth, path, init = {}) => {
    const url = String(path);
    const activeIssues = scenario === 'eight_tickets' ? EIGHT_REAL_TICKETS : [];
    const hasWorkType = scenario !== 'missing_work_type';

    // Confluence
    if (url.includes('/wiki/api/v2/spaces')) {
      return jsonResponse({ results: [{ id: '500', key: 'PROT', name: 'Protocol Space' }] });
    }
    if (url.includes('/wiki/api/v2/pages/1001/versions')) {
      return jsonResponse({ results: [{ number: 2, createdAt: todayIso }, { number: 1, createdAt: daysAgoIso(10) }] });
    }
    if (url.includes('version=1')) {
      return jsonResponse({
        id: '1001',
        title: 'Protocol v2',
        version: { number: 1 },
        body: { storage: { value: '<h2>Protocol</h2><p>Initial study design.</p>' } },
        _links: { base: 'https://example.atlassian.net/wiki', webui: '/pages/1001' },
      });
    }
    if (url.includes('version=2')) {
      return jsonResponse({
        id: '1001',
        title: 'Protocol v2',
        version: { number: 2 },
        body: { storage: { value: '<h2>Protocol</h2><p>Ethics committee and IRB approved revised consent guidelines.</p>' } },
        _links: { base: 'https://example.atlassian.net/wiki', webui: '/pages/1001' },
      });
    }
    if (url.includes('/wiki/api/v2/pages/1001')) {
      return jsonResponse({
        id: '1001',
        title: 'Protocol v2',
        version: { number: 2 },
        _links: { base: 'https://example.atlassian.net/wiki', webui: '/pages/1001' },
      });
    }
    if (url.includes('/wiki/api/v2/pages') && init.method === 'POST') {
      return jsonResponse({ id: '2002', title: 'Report', _links: { base: 'https://example.atlassian.net/wiki', webui: '/pages/2002' } }, 201);
    }
    if (url.includes('/wiki/api/v2/pages')) {
      return jsonResponse({ results: [{ id: '1001', title: 'Protocol v2', version: { number: 2 } }] });
    }

    // Jira
    if (url.includes('/rest/api/3/myself')) {
      return jsonResponse({ displayName: 'Dr. Monitor' });
    }
    if (url.includes('/rest/api/3/project/search')) {
      return jsonResponse({
        values: [{
          id: '10000',
          key: 'TD',
          name: 'TrialDeck Study',
          issueTypes: hasWorkType
            ? [{ id: '10001', name: 'Protocol Deviation', subtask: false }, { id: '10002', name: 'Task', subtask: false }]
            : [{ id: '10002', name: 'Task', subtask: false }],
        }],
      });
    }
    if (url.includes('/rest/api/3/project/')) {
      return jsonResponse({
        id: '10000',
        key: 'TD',
        name: 'TrialDeck Study',
        issueTypes: hasWorkType
          ? [{ id: '10001', name: 'Protocol Deviation', subtask: false }, { id: '10002', name: 'Task', subtask: false }]
          : [{ id: '10002', name: 'Task', subtask: false }],
      });
    }
    if (url.includes('/rest/api/3/field')) {
      return jsonResponse(JIRA_FIELDS);
    }
    if (url.includes('/rest/api/3/issue/createmeta/')) {
      return jsonResponse({
        total: 1,
        isLast: true,
        values: [
          { fieldId: 'customfield_10101', name: 'site', allowedValues: [{ id: 's1', value: 'Site Alpha' }, { id: 's2', value: 'Site Beta' }] },
          { fieldId: 'customfield_10102', name: 'category', allowedValues: [{ id: 'c1', value: 'Major' }, { id: 'c2', value: 'Minor' }] },
          { fieldId: 'customfield_10105', name: 'Root cause', allowedValues: [{ id: 'r1', value: 'Training' }] },
          { fieldId: 'customfield_10104', name: 'Protocol version', allowedValues: [{ id: 'p1', value: 'v2.1' }] },
          { fieldId: 'customfield_10107', name: 'Report status', allowedValues: [{ id: 'rs1', value: 'Draft' }, { id: 'rs2', value: 'Approved' }] },
        ],
      });
    }
    if (url.includes('/rest/api/3/user/assignable/search')) {
      return jsonResponse([{ accountId: 'acc-1', displayName: 'Dr. Monitor', emailAddress: 'm@example.org' }]);
    }
    if (url.includes('/rest/api/3/search')) {
      return jsonResponse({ total: activeIssues.length, issues: activeIssues });
    }
    if (url.includes('/transitions') && init.method === 'POST') {
      return jsonResponse({}, 204);
    }
    if (url.includes('/transitions')) {
      return jsonResponse({ transitions: [{ id: '31', name: 'Done', to: { name: 'Done' } }] });
    }
    if (url.includes('/comment') && init.method === 'POST') {
      return jsonResponse({ id: '9001' }, 201);
    }
    if (url.includes('/comment')) {
      return jsonResponse({ comments: [{ id: '1', author: { displayName: 'Dr. Monitor' }, created: `${todayIso}T10:00:00Z`, body: 'Initial note' }] });
    }
    if (url.includes('/rest/api/3/issueLink') && init.method === 'POST') {
      return jsonResponse({}, 201);
    }
    if (url.includes('/rest/api/3/issue/TD-1') && init.method === 'PUT') {
      return jsonResponse({}, 204);
    }
    if (url.includes('/rest/api/3/issue/TD-1')) {
      return jsonResponse(EIGHT_REAL_TICKETS[0]);
    }
    if (url.includes('/rest/api/3/issue') && init.method === 'POST') {
      return jsonResponse({ id: '10999', key: 'TD-99' }, 201);
    }
    return jsonResponse({});
  };

  t.after(() => {
    kvs.get = origGet;
    kvs.set = origSet;
    kvs.delete = origDelete;
    global.__forge_fetch__ = origFetch;
  });

  await t.test('8 real tickets: every resolver in index.js succeeds with expected shape', async () => {
    scenario = 'eight_tickets';
    store.clear();

    const pingRes = await invokeResolver('ping');
    assert.equal(pingRes.ok, true);

    const scopeRes = await invokeResolver('getProjectScope');
    assert.ok(Array.isArray(scopeRes.detectedProjects));

    const setScopeRes = await invokeResolver('setProjectScope', { scopeKey: 'TD' });
    assert.equal(setScopeRes.selectedScope, 'TD');

    const devRes = await invokeResolver('getDeviation', { issueKey: 'TD-1' });
    assert.equal(devRes.key, 'TD-1');
    assert.ok(Array.isArray(devRes.comments));

    const histRes = await invokeResolver('getSiteHistory', { site: 'Site Alpha' });
    assert.ok(Array.isArray(histRes));

    const relRes = await invokeResolver('getRelatedDeviations', { site: 'Site Alpha', issueKey: 'TD-1' });
    assert.ok(Array.isArray(relRes));

    const dashRes = await invokeResolver('getDashboard');
    assert.equal(dashRes.isSampleData, false);
    assert.equal(dashRes.kpis.totalCount, 8);
    assert.equal(dashRes.trend.weekly.length, 12);

    const devsRes = await invokeResolver('getDeviations', { days: 90 });
    assert.equal(devsRes.deviations.length, 8);
    assert.equal(devsRes.trend.length, 12);
    assert.equal(devsRes.isSampleData, false);

    const sitesRes = await invokeResolver('getSites');
    assert.equal(sitesRes.length, 5);

    const capasRes = await invokeResolver('getCapas');
    assert.ok(Array.isArray(capasRes));

    const tasksRes = await invokeResolver('getSiteTasks', { site: 'Site Alpha' });
    assert.ok(Array.isArray(tasksRes));

    const reportsRes = await invokeResolver('getReports');
    assert.equal(reportsRes.total, 8);

    const pagesRes = await invokeResolver('getProtocolPages');
    assert.equal(pagesRes.length, 1);

    const versRes = await invokeResolver('getAmendmentVersions', { pageId: '1001' });
    assert.equal(versRes.versions.length, 2);

    const analysisRes = await invokeResolver('analyzeAmendment', { pageId: '1001', fromVersion: 1, toVersion: 2 });
    assert.ok(analysisRes.plan.taskCount > 0);

    const createTasksRes = await invokeResolver('createAmendmentTasks', { approved: true, pageId: '1001', fromVersion: 1, toVersion: 2 });
    assert.ok(createTasksRes.created.length > 0);

    const metaRes = await invokeResolver('getCreateMeta');
    assert.equal(metaRes.projectKey, 'TD');

    const usersRes = await invokeResolver('getAssignableUsers', { query: 'Mon' });
    assert.equal(usersRes.length, 1);

    const createdDev = await invokeResolver('createDeviation', { summary: 'Test deviation', site: 'Site Alpha', category: 'Minor', subjectId: 'SUBJ-0045' });
    assert.equal(createdDev.key, 'TD-99');

    const createdCapa = await invokeResolver('createCapaTask', { deviationKey: 'TD-1', title: 'Retrain staff' });
    assert.equal(createdCapa.key, 'TD-99');

    const createdSiteTask = await invokeResolver('createSiteTask', { site: 'Site Alpha', title: 'Audit site' });
    assert.equal(createdSiteTask.key, 'TD-99');

    const escalated = await invokeResolver('escalateCapa', { issueKey: 'TD-1', reason: 'Overdue' });
    assert.equal(escalated.ok, true);

    const statusUpdated = await invokeResolver('updateReportStatus', { issueKey: 'TD-1', status: 'Approved' });
    assert.equal(statusUpdated.ok, true);

    const transitioned = await invokeResolver('transitionIssue', { issueKey: 'TD-1', targetStatus: 'Done' });
    assert.equal(transitioned.ok, true);

    const updatedDev = await invokeResolver('updateDeviation', { issueKey: 'TD-1', fields: { summary: 'Updated summary' } });
    assert.equal(updatedDev.ok, true);

    const savedSettings = await invokeResolver('saveSettings', { targetThreshold: 12, repeatIssueThreshold: 2, overdueThresholdDays: 1 });
    assert.equal(savedSettings.ok, true);

    const gotSettings = await invokeResolver('getSettings');
    assert.equal(gotSettings.repeatIssueThreshold, 2);

    const kgRes = await invokeResolver('queryKnowledgeGraph', { query: 'Which sites haven\'t completed Amendment 2 retraining?' });
    assert.equal(kgRes.ok, true);
    assert.ok(typeof kgRes.data?.answer === 'string');
  });

  await t.test('8 real tickets: every Rovo action handler succeeds with expected shape', async () => {
    scenario = 'eight_tickets';
    const d = await agent.getDeviation({ issueKey: 'TD-1' });
    assert.equal(d.issueKey, 'TD-1');

    const draft = await agent.saveReportDraft({ issueKey: 'TD-1', reportText: '## Summary\nDraft text.' });
    assert.equal(draft.saved, true);
    assert.equal(draft.confluenceSpace?.key, 'PROT');

    const spaces = await invokeResolver('getConfluenceSpaces');
    assert.equal(spaces.length, 1);

    const sim = await agent.findSimilarDeviations({ issueKey: 'TD-1' });
    assert.ok(Array.isArray(sim.similarDeviations));

    const lp = await agentAmendment.listProtocolPages({});
    assert.equal(lp.pages.length, 1);

    const aa = await agentAmendment.analyzeAmendmentAction({ pageId: '1001', fromVersion: 1, toVersion: 2 });
    assert.ok(aa.totalChanges > 0);

    const pst = await agentAmendment.previewSiteTasks({ pageId: '1001', fromVersion: 1, toVersion: 2 });
    assert.ok(pst.count > 0);

    const cst = await agentAmendment.createSiteTasks({ pageId: '1001', fromVersion: 1, toVersion: 2 });
    assert.ok(cst.createdCount > 0);

    const ld = await agentInsights.listDeviations({});
    assert.equal(ld.deviations.length, 8);
    assert.equal(ld.isSampleData, false);

    const fcs = await agentInsights.findCrossSiteSignals({});
    assert.ok(Array.isArray(fcs.signals));

    const td = await agentInsights.traceDeviation({ issueKey: 'TD-1' });
    assert.equal(td.deviation.key, 'TD-1');

    const sas = await agentInsights.siteAmendmentStatus({});
    assert.ok(Array.isArray(sas.sites));
  });

  await t.test('empty project: read resolvers and insights handle zero tickets gracefully', async () => {
    scenario = 'empty_project';
    store.clear();

    const dash = await invokeResolver('getDashboard');
    assert.equal(dash.isSampleData, false);
    assert.equal(dash.kpis.total, 0);
    assert.equal(dash.workTypeMissing, false);

    const devs = await invokeResolver('getDeviations', {});
    assert.equal(devs.isSampleData, false);
    assert.equal(devs.deviations.length, 0);

    const sites = await invokeResolver('getSites');
    assert.deepEqual(sites, []);

    const capas = await invokeResolver('getCapas');
    assert.deepEqual(capas, []);

    const ld = await agentInsights.listDeviations({});
    assert.equal(ld.isSampleData, false);
  });

  await t.test('missing work type: read resolvers report workTypeMissing without throwing', async () => {
    scenario = 'missing_work_type';
    store.clear();

    const dash = await invokeResolver('getDashboard');
    assert.equal(dash.workTypeMissing, true);

    const scope = await invokeResolver('getProjectScope');
    assert.equal(scope.detectedProjects.length, 0);
  });

  await t.test('filter-with-no-match returns empty list and emptyFilterMessage, never sample data', async () => {
    scenario = 'eight_tickets';
    store.clear();

    const dash = await invokeResolver('getDashboard', { site: 'NonExistent Site', days: 90 });
    assert.equal(dash.isSampleData, false);
    assert.equal(dash.kpis.totalCount, 0);
    assert.equal(dash.emptyFilterMessage, 'No deviations match these filters.');

    const devs = await invokeResolver('getDeviations', { site: 'NonExistent Site', days: 90 });
    assert.equal(devs.isSampleData, false);
    assert.equal(devs.deviations.length, 0);
    assert.equal(devs.emptyFilterMessage, 'No deviations match these filters.');
  });

  await t.test('filterDeviations and findRepeatSites match user 8-ticket dataset', async () => {
    const normalized = EIGHT_REAL_TICKETS.map(i => ({
      key: i.key,
      site: i.fields.customfield_10101.value,
      category: i.fields.customfield_10102.value.toLowerCase(),
      rootCause: i.fields.customfield_10105.value,
      summary: i.fields.summary,
      dateDetected: i.fields.customfield_10106,
      created: i.fields.created,
    }));

    // Site filter + date range
    const alphaOnly = filterDeviations(normalized, { site: 'Site Alpha', days: 30 });
    assert.equal(alphaOnly.length, 2);

    // Repeat sites with sensitivity = 2:
    // Site Alpha: 2x Training (matches rootCause)
    // Site Beta: 2x "consent" keyword (matches summary keyword)
    // Site Gamma: 1 Equipment + 1 Training, no shared keyword (does NOT match)
    const repeat = findRepeatSites(normalized, 2, 5);
    assert.equal(repeat.count, 2);
    assert.equal(repeat.activeSites, 5);
    assert.ok(repeat.sites.includes('Site Alpha'));
    assert.ok(repeat.sites.includes('Site Beta'));
    assert.ok(!repeat.sites.includes('Site Gamma'));
  });

  await t.test('trigger loop protection skips comment and Report status-only updates and never throws', async () => {
    const commentRes = await triggerHandler({
      eventType: 'avi:jira:commented:issue',
      issue: { key: 'TD-1', fields: { project: { key: 'TD' }, issuetype: { name: 'Protocol Deviation' } } },
    });
    assert.equal(commentRes.ok, true);
    assert.equal(commentRes.data?.ignored, true);

    const statusOnlyRes = await triggerHandler({
      eventType: 'avi:jira:updated:issue',
      issue: { key: 'TD-1', fields: { project: { key: 'TD' }, issuetype: { name: 'Protocol Deviation' } } },
      changelog: { items: [{ field: 'Report status', fromString: 'Draft', toString: 'Approved' }] },
    });
    assert.equal(statusOnlyRes.ok, true);
    assert.equal(statusOnlyRes.data?.ignored, true);

    const malformedRes = await triggerHandler({});
    assert.equal(malformedRes.ok, false);
  });

  await t.test('all 4 MCP tools / Trial Insights actions are strictly read-only (no POST/PUT/DELETE)', async () => {
    scenario = 'eight_tickets';
    const baseFetch = global.__forge_fetch__;
    const writeMethods = [];
    global.__forge_fetch__ = async (auth, path, init = {}) => {
      const method = String(init?.method || 'GET').toUpperCase();
      const url = String(path);
      const isReadOnlyPost = method === 'POST' && (url.includes('/rest/api/3/search/jql') || url.includes('/graphql/twg'));
      if (method !== 'GET' && !isReadOnlyPost) writeMethods.push({ method, path: url });
      return baseFetch(auth, path, init);
    };
    try {
      await agentInsights.listDeviations({});
      await agentInsights.findCrossSiteSignals({});
      const trace = await agentInsights.traceDeviation({ issueKey: 'TD-1' });
      assert.equal(typeof trace.teamworkGraph?.used, 'boolean');
      assert.ok(typeof trace.teamworkGraph?.reason === 'string');
      await agentInsights.siteAmendmentStatus({});
      assert.deepEqual(writeMethods, [], `Read-only tools must not call write methods: ${JSON.stringify(writeMethods)}`);
    } finally {
      global.__forge_fetch__ = baseFetch;
    }
  });
});
