import ResolverPkg from '@forge/resolver';
const Resolver = ResolverPkg?.default || ResolverPkg;
export { DISCLAIMER } from './config/constants.js';
import {
  getDeviation,
  getRelatedDeviations,
  getSiteHistory,
  getDeviations,
  getSites,
  getCapas,
  getSiteTasks,
  getReports
} from './resolvers/deviations.js';
import { getDashboard } from './resolvers/dashboard.js';
import {
  getProtocolPages,
  getAmendmentVersions,
  analyzeAmendment,
  createAmendmentTasks
} from './resolvers/amendments.js';
import {
  getCreateMeta,
  getAssignableUsers,
  createDeviation,
  createCapaTask,
  createSiteTask,
  escalateCapa,
  updateReportStatus,
  transitionIssue,
  updateDeviation,
  getSettings,
  saveSettings,
  getConfluenceSpaces
} from './resolvers/writes.js';
import { queryKnowledgeGraph } from './resolvers/knowledgeGraph.js';

import { getActiveProjectScope, setActiveProjectScope } from './lib/projects.js';

const resolver = new Resolver();

resolver.define('ping', () => ({ ok: true, message: 'Clinical Trial Hub Resolver Active' }));
resolver.define('getProjectScope', () => getActiveProjectScope('user'));
resolver.define('setProjectScope', ({ payload }) => setActiveProjectScope(payload?.scopeKey));
resolver.define('getDeviation', ({ payload }) => getDeviation(payload.issueKey || payload.key));
resolver.define('getSiteHistory', ({ payload }) => getSiteHistory(payload.site));
resolver.define('getRelatedDeviations', ({ payload }) =>
  getRelatedDeviations(payload.site, payload.issueKey || payload.key),
);
resolver.define('getDashboard', ({ payload }) => getDashboard(payload));
resolver.define('getDeviations', ({ payload }) => getDeviations(payload));
resolver.define('getSites', () => getSites());
resolver.define('getCapas', () => getCapas());
resolver.define('getSiteTasks', ({ payload }) => getSiteTasks(payload?.site));
resolver.define('getReports', () => getReports());

// Protocol amendment analysis (analyze is read-only; create writes to Jira and needs approval)
resolver.define('getProtocolPages', () => getProtocolPages());
resolver.define('getAmendmentVersions', ({ payload }) => getAmendmentVersions(payload));
resolver.define('analyzeAmendment', ({ payload }) => analyzeAmendment(payload));
resolver.define('createAmendmentTasks', ({ payload }) => createAmendmentTasks(payload));

// Write & Metadata Resolvers
resolver.define('getCreateMeta', () => getCreateMeta());
resolver.define('getAssignableUsers', ({ payload }) => getAssignableUsers(payload?.query));
resolver.define('createDeviation', ({ payload }) => createDeviation(payload));
resolver.define('createCapaTask', ({ payload }) => createCapaTask(payload));
resolver.define('createSiteTask', ({ payload }) => createSiteTask(payload));
resolver.define('escalateCapa', ({ payload }) => escalateCapa(payload));
resolver.define('updateReportStatus', ({ payload }) => updateReportStatus(payload));
resolver.define('transitionIssue', ({ payload }) => transitionIssue(payload));
resolver.define('updateDeviation', ({ payload }) => updateDeviation(payload));
resolver.define('getSettings', () => getSettings());
resolver.define('saveSettings', ({ payload }) => saveSettings(payload));
resolver.define('getConfluenceSpaces', () => getConfluenceSpaces());
resolver.define('queryKnowledgeGraph', ({ payload }) => queryKnowledgeGraph(payload?.query));

export const handler = resolver.getDefinitions();
