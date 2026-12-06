const DAY_MS = 86_400_000;

function timestamp(issue) {
  const parsed = Date.parse(issue.dateDetected || issue.created || '');
  return Number.isFinite(parsed) ? parsed : null;
}

function withinDays(issue, days, now) {
  const value = timestamp(issue);
  return value !== null && value >= now - days * DAY_MS && value <= now;
}

function groupBy(items, selector) {
  const groups = new Map();
  for (const item of items) {
    const key = selector(item);
    if (!key) continue;
    const group = groups.get(key) || [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}

function alert(rule, severity, title, description, dimensions, count) {
  return {
    id: `${rule}:${Object.values(dimensions).join(':')}`,
    rule,
    severity,
    title,
    description,
    dimensions,
    count,
    computedAt: new Date().toISOString(),
  };
}

function siteClusterAlerts(issues, rules, now) {
  const perSite = groupBy(
    issues.filter(issue => withinDays(issue, rules.siteCluster.windowDays, now) && issue.site && issue.site !== 'Unassigned'),
    issue => issue.site,
  );
  return [...perSite.entries()]
    .filter(([, group]) => group.length >= rules.siteCluster.threshold)
    .map(([site, group]) => alert(
      'SITE_CLUSTER',
      'Medium',
      'Deviation cluster at one site',
      `${group.length} deviations were recorded at ${site} within ${rules.siteCluster.windowDays} days.`,
      { site },
      group.length,
    ));
}

function crossSiteRootCauseAlerts(issues, rules, now) {
  const recent = issues.filter(issue =>
    withinDays(issue, rules.crossSiteRootCause.windowDays, now)
      && issue.rootCause
      && issue.rootCause !== 'Not specified'
      && issue.site
      && issue.site !== 'Unassigned'
  );
  const byCause = groupBy(recent, issue => issue.rootCause);
  const results = [];
  for (const [rootCause, group] of byCause) {
    const sites = [...new Set(group.map(issue => issue.site))];
    if (sites.length < rules.crossSiteRootCause.threshold) continue;
    results.push(alert(
      'CROSS_SITE_ROOT_CAUSE',
      sites.length >= rules.crossSiteRootCause.highAlertSites ? 'High' : 'Medium',
      'Root cause detected across sites',
      `${rootCause} has been reported at ${sites.length} sites within ${rules.crossSiteRootCause.windowDays} days.`,
      { rootCause, sites: sites.sort() },
      group.length,
    ));
  }
  return results;
}

function siteOutlierAlerts(issues, rules, now) {
  const recent = issues.filter(issue =>
    withinDays(issue, rules.siteOutlier.windowDays, now) && issue.site && issue.site !== 'Unassigned'
  );
  const counts = groupBy(recent, issue => issue.site);
  if (counts.size < rules.siteOutlier.minimumSites) return [];
  const mean = recent.length / counts.size;
  return [...counts.entries()]
    .filter(([, group]) =>
      group.length >= rules.siteOutlier.minimumCount
      && group.length >= mean * rules.siteOutlier.meanMultiplier
    )
    .map(([site, group]) => alert(
      'SITE_OUTLIER',
      'Medium',
      'Site deviation rate is above the observed mean',
      `${site} has ${group.length} deviations, at least ${rules.siteOutlier.meanMultiplier}x the mean across ${counts.size} sites in ${rules.siteOutlier.windowDays} days.`,
      { site },
      group.length,
    ));
}

function majorSpikeAlerts(issues, rules, now) {
  const bySite = groupBy(
    issues.filter(issue =>
      issue.category === 'major'
      && withinDays(issue, rules.majorSpike.windowDays, now)
      && issue.site
      && issue.site !== 'Unassigned'
    ),
    issue => issue.site,
  );
  return [...bySite.entries()]
    .filter(([, group]) => group.length >= rules.majorSpike.threshold)
    .map(([site, group]) => alert(
      'MAJOR_SPIKE',
      'High',
      'Major deviation spike',
      `${group.length} major deviations were recorded at ${site} within ${rules.majorSpike.windowDays} days.`,
      { site },
      group.length,
    ));
}

function repeatAfterCapaAlerts(issues, rules, now) {
  const datedIssues = issues
    .filter(issue => issue.site && issue.site !== 'Unassigned' && issue.rootCause && issue.rootCause !== 'Not specified')
    .map(issue => ({ issue, createdAt: timestamp(issue) }))
    .filter(item => item.createdAt !== null);
  const results = [];
  for (const { issue: original } of datedIssues) {
    const resolvedAt = Date.parse(original.capa?.resolvedAt || '');
    if (!Number.isFinite(resolvedAt) || resolvedAt < now - rules.repeatAfterCapa.windowDays * DAY_MS) continue;
    const repeated = datedIssues.some(({ issue: candidate, createdAt }) =>
      candidate.key !== original.key
      && candidate.site === original.site
      && candidate.rootCause === original.rootCause
      && createdAt > resolvedAt
    );
    if (!repeated) continue;
    results.push(alert(
      'REPEAT_AFTER_CAPA',
      'High',
      'Deviation repeated after CAPA resolution',
      `A ${original.rootCause} deviation was recorded at ${original.site} after its linked CAPA was resolved.`,
      { site: original.site, rootCause: original.rootCause, capaKey: original.capa.key },
      1,
    ));
  }
  return results;
}

export function detectPatterns(issues, patternRules, now = Date.now()) {
  if (!Array.isArray(issues) || !patternRules) return [];
  return [
    ...siteClusterAlerts(issues, patternRules, now),
    ...crossSiteRootCauseAlerts(issues, patternRules, now),
    ...siteOutlierAlerts(issues, patternRules, now),
    ...majorSpikeAlerts(issues, patternRules, now),
    ...repeatAfterCapaAlerts(issues, patternRules, now),
  ];
}

const STOP_WORDS = new Set([
  'with', 'from', 'that', 'this', 'were', 'have', 'been', 'into', 'over',
  'under', 'after', 'before', 'during', 'without', 'within', 'about',
  'protocol', 'deviation', 'deviations', 'site', 'sites', 'study', 'trial',
]);

function summaryKeywords(summary) {
  return [...new Set(
    String(summary || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !STOP_WORDS.has(w))
  )];
}

export function findRepeatSites(issues, threshold = 2, activeSites = 0) {
  const minCount = Math.max(2, Number(threshold) || 2);
  const bySite = groupBy(
    (issues || []).filter(issue => issue.site && issue.site !== 'Unassigned'),
    issue => issue.site,
  );

  const details = [];
  for (const [site, group] of bySite.entries()) {
    if (group.length < minCount) continue;

    // 1. Check same root cause
    const causeCounts = new Map();
    for (const issue of group) {
      const rc = String(issue.rootCause || '').trim();
      if (!rc || rc === 'Not specified') continue;
      causeCounts.set(rc, (causeCounts.get(rc) || 0) + 1);
    }
    const topCause = [...causeCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topCause && topCause[1] >= minCount) {
      details.push({
        site,
        count: group.length,
        reason: `${topCause[1]}x root cause: ${topCause[0]}`,
      });
      continue;
    }

    // 2. Check shared normalized summary keyword
    const kwCounts = new Map();
    for (const issue of group) {
      for (const kw of summaryKeywords(issue.summary)) {
        kwCounts.set(kw, (kwCounts.get(kw) || 0) + 1);
      }
    }
    const topKw = [...kwCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topKw && topKw[1] >= minCount) {
      details.push({
        site,
        count: group.length,
        reason: `${topKw[1]}x keyword: "${topKw[0]}"`,
      });
    }
  }

  return {
    count: details.length,
    sites: details.map(d => d.site).join(', '),
    details,
    activeSites: activeSites || bySite.size,
  };
}

export function summarizeAggregates(issues, alerts, computedAt = new Date().toISOString()) {
  const bySite = {};
  const byCategory = {};
  const byDate = {};
  const byRootCause = {};
  for (const issue of issues) {
    const site = issue.site || 'Unassigned';
    const category = issue.category || 'unknown';
    const rootCause = issue.rootCause || 'Not specified';
    bySite[site] = (bySite[site] || 0) + 1;
    byCategory[category] = (byCategory[category] || 0) + 1;
    byRootCause[rootCause] = (byRootCause[rootCause] || 0) + 1;
    const createdAt = timestamp(issue);
    if (createdAt !== null) {
      const date = new Date(createdAt).toISOString().slice(0, 10);
      byDate[date] = (byDate[date] || 0) + 1;
    }
  }
  return {
    computedAt,
    totalDeviations: issues.length,
    bySite,
    byCategory,
    byRootCause,
    byDate,
    alertCount: alerts.length,
  };
}
