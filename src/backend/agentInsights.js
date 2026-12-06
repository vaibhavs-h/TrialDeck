import { loadDeviationData, loadIssueWithCapa } from './services/deviationData.js';
import { detectPatternsWithAudit } from './engine/detectPatterns.js';
import { getSettings } from './resolvers/writes.js';
import { getFeatureConfig } from './services/deviationData.js';
import { searchAll } from './lib/jira.js';
import { SAMPLE_DEVIATIONS } from './services/sampleData.js';
import { fetchTeamworkGraphContext } from './services/teamworkGraph.js';

/**
 * Action: list-deviations (GET)
 * Read-only listing of deviations with optional filtering by site, category, root cause, days.
 * Returns at most 20 items, short fields, truncated flag, and total count.
 */
export async function listDeviations(payload) {
  const site = payload?.site;
  const category = payload?.category;
  const rootCause = payload?.rootCause;
  const days = payload?.days ? Number(payload.days) : 90;

  try {
    const dataResult = await loadDeviationData(null, {
      as: 'user',
      days: Number.isInteger(days) && days > 0 ? days : 90,
      filters: {
        site: site && site !== 'all' ? site : undefined,
        category: category && category !== 'all' ? category : undefined,
        rootCause: rootCause && rootCause !== 'all' ? rootCause : undefined,
      },
    });

    let allDeviations = dataResult.deviations || [];
    let isSample = false;

    if (allDeviations.length === 0 && !dataResult.hasAnyRealDeviations) {
      isSample = true;
      allDeviations = SAMPLE_DEVIATIONS.filter(d => {
        if (site && site !== 'all' && d.site !== site) return false;
        if (category && category !== 'all' && d.category !== category) return false;
        if (rootCause && rootCause !== 'all' && d.rootCause !== rootCause) return false;
        return true;
      });
    }

    const limit = 20;
    const truncated = allDeviations.length > limit;
    const deviations = allDeviations.slice(0, limit).map(d => ({
      key: d.key,
      summary: d.summary,
      site: d.site,
      category: d.category,
      rootCause: d.rootCause,
      status: d.status,
      dateDetected: d.dateDetected || d.created,
      reportStatus: d.reportStatus || 'Draft',
    }));

    return {
      deviations,
      count: deviations.length,
      total: allDeviations.length,
      truncated,
      isSampleData: isSample,
      dataNote: isSample ? 'Synthetic sample data, not real tickets' : null,
      message: !isSample && deviations.length === 0 ? 'No deviations match these filters.' : null,
    };
  } catch (error) {
    return {
      error: `Failed to list deviations: ${error.message}`,
      deviations: [],
      count: 0,
      total: 0,
      truncated: false,
    };
  }
}

/**
 * Action: find-cross-site-signals (GET)
 * Runs cross-site pattern detection engine on recent deviations.
 * Returns pattern clusters (e.g. repeat visit windows, site cluster spikes) with ticket keys.
 * Truncated to at most 20 alerts.
 */
export function buildSignalsSummary(signals, rulesChecked, isSample = false) {
  const lines = [];
  if (isSample) lines.push('This is sample data (Synthetic sample data, not real tickets).');

  if (!signals.length) {
    lines.push('No cross-site pattern signals were detected.');
  } else {
    lines.push(`Detected ${signals.length} pattern signal(s):`);
    for (const s of signals) {
      lines.push(
        `- [${s.severity}] ${s.patternType} (${s.ticketKeys.join(', ')}) across ${s.sites.join(', ')}: ${s.why} — Suggested follow-up for the study team to confirm.`
      );
    }
  }

  const unchecked = (rulesChecked || []).filter(r => !r.ran).map(r => r.ruleName || r.rule);
  const notDetected = (rulesChecked || []).filter(r => r.ran && r.matchCount === 0).map(r => r.ruleName || r.rule);
  if (notDetected.length) lines.push(`Rules checked with 0 matches (not detected): ${notDetected.join(', ')}.`);
  if (unchecked.length) lines.push(`Rules not checked: ${unchecked.join(', ')}.`);
  return lines.join('\n');
}

export async function findCrossSiteSignals(payload) {
  try {
    const dataResult = await loadDeviationData(null, { as: 'user', days: 90 });
    let deviations = dataResult.deviations || [];
    let isSample = false;

    if (deviations.length === 0 && !dataResult.hasAnyRealDeviations) {
      isSample = true;
      deviations = SAMPLE_DEVIATIONS;
    }

    const observedCategories = [...new Set(deviations.map(d => d.category).filter(Boolean))];
    const [config, settings] = await Promise.all([
      getFeatureConfig('user'),
      getSettings(),
    ]);
    const repeatThreshold = Math.max(2, Number(settings?.repeatIssueThreshold ?? config.patternRules?.siteCluster?.threshold ?? 2));
    const effectiveRules = {
      ...config.patternRules,
      siteCluster: {
        ...config.patternRules.siteCluster,
        threshold: repeatThreshold,
      },
    };
    const { alerts, rulesChecked } = detectPatternsWithAudit(deviations, effectiveRules);

    const limit = 20;
    const validAlerts = alerts.filter(a => Array.isArray(a.ticketKeys || a.issueKeys) && (a.ticketKeys || a.issueKeys).length > 0);
    const truncated = validAlerts.length > limit;
    const signals = validAlerts.slice(0, limit).map(a => ({
      id: a.id,
      type: a.rule,
      patternType: a.patternType || a.rule,
      rule: a.rule,
      ruleName: a.ruleName || a.rule,
      severity: a.severity,
      severityRule: a.severityRule || '',
      title: a.title,
      description: a.description,
      sites: a.sites || (a.dimensions?.site ? [a.dimensions.site] : []),
      site: a.dimensions?.site || a.sites?.[0] || null,
      rootCause: a.dimensions?.rootCause || null,
      keyPhrase: a.dimensions?.phrase || null,
      ticketKeys: a.ticketKeys || a.issueKeys || [],
      issueKeys: a.ticketKeys || a.issueKeys || [],
      count: a.count,
      dateRange: a.dateRange || null,
      windowDays: a.windowDays,
      threshold: a.threshold,
      why: a.why,
      recommendation: 'Suggested follow-up for the study team to confirm',
    }));

    return {
      signals,
      rulesChecked,
      observedCategories,
      formattedSummary: buildSignalsSummary(signals, rulesChecked, isSample),
      count: signals.length,
      total: validAlerts.length,
      truncated,
      isSampleData: isSample,
      dataNote: isSample ? 'Synthetic sample data, not real tickets' : null,
    };
  } catch (error) {
    return {
      error: `Failed to detect cross-site signals: ${error.message}`,
      signals: [],
      count: 0,
      total: 0,
      truncated: false,
    };
  }
}

/**
 * Action: trace-deviation (GET)
 * Retrieves deep operational traceability for a single deviation:
 * linked CAPA, similar historical deviations, protocol version, and report status.
 */
export async function traceDeviation(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) return { error: 'Please provide an issueKey (e.g. PROJ-12).' };

  try {
    const { deviation, rawIssue } = await loadIssueWithCapa(issueKey, 'user');
    if (!deviation) {
      return { error: `Deviation ticket "${issueKey}" not found.` };
    }

    // Find similar deviations on the same site or with same root cause
    let similar = [];
    try {
      const site = deviation.site;
      const rootCause = deviation.rootCause;
      let jql = `issuetype = "Protocol Deviation" AND key != "${issueKey}"`;
      if (site && site !== 'Unassigned') {
        jql += ` AND (text ~ "${site}" OR description ~ "${site}")`;
      } else if (rootCause && rootCause !== 'Not specified') {
        jql += ` AND (text ~ "${rootCause}" OR description ~ "${rootCause}")`;
      }
      const rawSimilar = await searchAll(jql + ' ORDER BY created DESC', ['summary', 'status', 'created'], 5, { as: 'user', max: 5 });
      similar = rawSimilar.map(iss => ({
        key: iss.key,
        summary: iss.fields?.summary || '',
        status: iss.fields?.status?.name || '',
      }));
    } catch (ignore) {
      // Best-effort lookup
    }

    // Optional enrichment via Atlassian Teamwork Graph API (if enabled on site)
    let teamworkGraphData = null;
    try {
      teamworkGraphData = await fetchTeamworkGraphContext(issueKey);
    } catch (ignore) {
      // Fallback
    }

    return {
      deviation: {
        key: deviation.key,
        summary: deviation.summary,
        site: deviation.site,
        category: deviation.category,
        rootCause: deviation.rootCause,
        subjectId: deviation.subjectId,
        protocolVersion: deviation.protocolVersion,
        reportStatus: deviation.reportStatus,
        dateDetected: deviation.dateDetected,
        status: deviation.status,
      },
      linkedCapa: deviation.capa ? {
        key: deviation.capa.key,
        summary: deviation.capa.summary,
        status: deviation.capa.status,
        dueDate: deviation.capa.dueDate,
        isOverdue: deviation.capa.isOverdue,
      } : null,
      similarDeviations: similar,
      similarCount: similar.length,
      teamworkGraph: teamworkGraphData
        ? { used: true, reason: 'Teamwork Graph context loaded', data: teamworkGraphData }
        : { used: false, reason: 'Teamwork Graph unavailable or no graph scopes declared' },
    };
  } catch (error) {
    return { error: `Trace deviation failed: ${error.message}` };
  }
}

/**
 * Action: site-amendment-status (GET)
 * Queries Jira tasks generated from protocol amendments to summarize training/rollout status across sites.
 * Truncated to at most 20 sites.
 */
export async function siteAmendmentStatus(payload) {
  try {
    const jql = 'labels in (protocol-amendment) ORDER BY created DESC';
    const tasks = await searchAll(jql, ['summary', 'status', 'labels', 'duedate'], 100, { as: 'user', max: 100 });

    const siteMap = {};
    for (const t of tasks) {
      const summary = t.fields?.summary || '';
      const match = /^\[([^\]]+)\]\s*(.*)$/.exec(summary);
      const site = match ? match[1].trim() : 'General';
      const taskTitle = match ? match[2].trim() : summary;
      const statusCategory = t.fields?.status?.statusCategory?.key || '';
      const isDone = statusCategory === 'done';

      if (!siteMap[site]) {
        siteMap[site] = { site, totalTasks: 0, completedTasks: 0, pendingTasks: 0, tasks: [] };
      }
      siteMap[site].totalTasks++;
      if (isDone) siteMap[site].completedTasks++;
      else siteMap[site].pendingTasks++;

      if (siteMap[site].tasks.length < 5) {
        siteMap[site].tasks.push({
          key: t.key,
          title: taskTitle,
          status: t.fields?.status?.name || 'Open',
          dueDate: t.fields?.duedate || null,
          isDone,
        });
      }
    }

    const allSites = Object.values(siteMap);
    const limit = 20;
    const truncated = allSites.length > limit;
    const sites = allSites.slice(0, limit);

    return {
      sites,
      siteCount: sites.length,
      totalSites: allSites.length,
      totalAmendmentTasks: tasks.length,
      truncated,
    };
  } catch (error) {
    return {
      error: `Failed to query site amendment status: ${error.message}`,
      sites: [],
      siteCount: 0,
      totalSites: 0,
      totalAmendmentTasks: 0,
      truncated: false,
    };
  }
}
