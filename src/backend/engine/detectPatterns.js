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

function computeSeverity(group, now) {
  const count = group.length;
  const sites = new Set(group.map(i => i.site).filter(s => s && s !== 'Unassigned'));
  const majorCount = group.filter(i => i.category === 'major').length;
  const within14d = group.every(i => withinDays(i, 14, now));

  if ((count >= 3 && sites.size >= 2 && within14d) || majorCount >= 2) {
    return {
      severity: 'High',
      severityRule: 'High: 3+ tickets across 2+ sites within 14 days (or 2+ major tickets)',
    };
  }
  if (count >= 2) {
    return {
      severity: 'Medium',
      severityRule: 'Medium: 2+ matching tickets',
    };
  }
  return {
    severity: 'Low',
    severityRule: 'Low: single-ticket pattern',
  };
}

function computeDateRange(group) {
  const dates = group
    .map(i => timestamp(i))
    .filter(t => t !== null)
    .sort((a, b) => a - b);
  if (!dates.length) return null;
  return {
    earliest: new Date(dates[0]).toISOString().slice(0, 10),
    latest: new Date(dates[dates.length - 1]).toISOString().slice(0, 10),
  };
}

function alert(rule, severity, title, description, dimensions, count, extra = {}) {
  const ticketKeys = extra.ticketKeys || extra.issueKeys || [];
  return {
    id: `${rule}:${Object.values(dimensions).join(':')}`,
    rule,
    ruleName: rule,
    patternType: rule,
    severity,
    severityRule: extra.severityRule || '',
    title,
    description,
    dimensions,
    count,
    ticketKeys,
    issueKeys: ticketKeys,
    sites: extra.sites || (dimensions.site ? [dimensions.site] : []),
    dateRange: extra.dateRange || null,
    windowDays: extra.windowDays ?? null,
    threshold: extra.threshold ?? null,
    why: extra.why || description,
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
    .map(([site, group]) => {
      const keys = group.map(i => i.key).filter(Boolean);
      const { severity, severityRule } = computeSeverity(group, now);
      const dateRange = computeDateRange(group);
      return alert(
        'SITE_CLUSTER',
        severity,
        'Deviation cluster at one site',
        `${group.length} deviations were recorded at ${site} within ${rules.siteCluster.windowDays} days.`,
        { site },
        group.length,
        {
          ticketKeys: keys,
          sites: [site],
          dateRange,
          severityRule,
          windowDays: rules.siteCluster.windowDays,
          threshold: rules.siteCluster.threshold,
          why: `${group.length} tickets (${keys.join(', ')}) at ${site} within ${rules.siteCluster.windowDays}d >= threshold ${rules.siteCluster.threshold}. ${severityRule}.`,
        },
      );
    });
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
    const sites = [...new Set(group.map(issue => issue.site))].sort();
    if (sites.length < rules.crossSiteRootCause.threshold) continue;
    const keys = group.map(i => i.key).filter(Boolean);
    const { severity, severityRule } = computeSeverity(group, now);
    const dateRange = computeDateRange(group);
    results.push(alert(
      'CROSS_SITE_ROOT_CAUSE',
      severity,
      'Root cause detected across sites',
      `${rootCause} has been reported at ${sites.length} sites within ${rules.crossSiteRootCause.windowDays} days.`,
      { rootCause, sites },
      group.length,
      {
        ticketKeys: keys,
        sites,
        dateRange,
        severityRule,
        windowDays: rules.crossSiteRootCause.windowDays,
        threshold: rules.crossSiteRootCause.threshold,
        why: `${group.length} tickets (${keys.join(', ')}) share root cause "${rootCause}" across ${sites.length} sites (${sites.join(', ')}) within ${rules.crossSiteRootCause.windowDays}d >= ${rules.crossSiteRootCause.threshold} sites. ${severityRule}.`,
      },
    ));
  }
  return results;
}

const PHRASE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'were', 'have', 'been',
  'into', 'over', 'under', 'after', 'before', 'during', 'without', 'within',
  'about', 'by', 'on', 'in', 'to', 'of', 'at', 'or', 'an', 'as', 'is',
  'version', 'days', 'day', 'site', 'sites', 'protocol', 'deviation',
]);

function summaryPhrase(summary) {
  const words = String(summary || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !PHRASE_STOP_WORDS.has(w) && !/^\d+$/.test(w));
  return words.slice(0, 3).join(' ');
}

function crossSiteSummaryPhraseAlerts(issues, rules, now) {
  const windowDays = rules.crossSiteRootCause?.windowDays ?? 30;
  const threshold = rules.crossSiteRootCause?.threshold ?? 2;
  const recent = issues.filter(issue =>
    withinDays(issue, windowDays, now) && issue.site && issue.site !== 'Unassigned' && issue.summary
  );
  const byPhrase = groupBy(recent, issue => summaryPhrase(issue.summary));
  const results = [];
  for (const [phrase, group] of byPhrase) {
    if (!phrase || phrase.split(' ').length < 2) continue;
    const sites = [...new Set(group.map(i => i.site))].sort();
    if (sites.length < threshold) continue;
    const keys = group.map(i => i.key).filter(Boolean);
    const { severity, severityRule } = computeSeverity(group, now);
    const dateRange = computeDateRange(group);
    results.push(alert(
      'CROSS_SITE_SUMMARY_PHRASE',
      severity,
      'Shared deviation type across sites',
      `"${phrase}" appeared in ${group.length} tickets across ${sites.length} sites within ${windowDays} days.`,
      { phrase, sites },
      group.length,
      {
        ticketKeys: keys,
        sites,
        dateRange,
        severityRule,
        windowDays,
        threshold,
        why: `${group.length} tickets (${keys.join(', ')}) share key phrase "${phrase}" across ${sites.length} sites (${sites.join(', ')}) within ${windowDays}d >= ${threshold} sites. ${severityRule}.`,
      },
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
    .map(([site, group]) => {
      const keys = group.map(i => i.key).filter(Boolean);
      const { severity, severityRule } = computeSeverity(group, now);
      return alert(
        'SITE_OUTLIER',
        severity,
        'Site deviation rate is above the observed mean',
        `${site} has ${group.length} deviations, at least ${rules.siteOutlier.meanMultiplier}x the mean across ${counts.size} sites in ${rules.siteOutlier.windowDays} days.`,
        { site },
        group.length,
        {
          ticketKeys: keys,
          sites: [site],
          dateRange: computeDateRange(group),
          severityRule,
          windowDays: rules.siteOutlier.windowDays,
          threshold: rules.siteOutlier.minimumCount,
          why: `${group.length} tickets (${keys.join(', ')}) at ${site} >= ${rules.siteOutlier.meanMultiplier}x mean (${mean.toFixed(1)}) and >= ${rules.siteOutlier.minimumCount} within ${rules.siteOutlier.windowDays}d. ${severityRule}.`,
        },
      );
    });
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
    .map(([site, group]) => {
      const keys = group.map(i => i.key).filter(Boolean);
      const severityRule = 'High: 2+ major tickets at one site within 14 days';
      return alert(
        'MAJOR_SPIKE',
        'High',
        'Major deviation spike',
        `${group.length} major deviations were recorded at ${site} within ${rules.majorSpike.windowDays} days.`,
        { site },
        group.length,
        {
          ticketKeys: keys,
          sites: [site],
          dateRange: computeDateRange(group),
          severityRule,
          windowDays: rules.majorSpike.windowDays,
          threshold: rules.majorSpike.threshold,
          why: `${group.length} major tickets (${keys.join(', ')}) at ${site} within ${rules.majorSpike.windowDays}d >= threshold ${rules.majorSpike.threshold}. ${severityRule}.`,
        },
      );
    });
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
      {
        ticketKeys: [original.key].filter(Boolean),
        sites: [original.site],
        dateRange: computeDateRange([original]),
        severityRule: 'High: deviation repeated after CAPA resolution',
        windowDays: rules.repeatAfterCapa.windowDays,
        threshold: 1,
        why: `${original.key} at ${original.site} (${original.rootCause}) repeated after CAPA ${original.capa.key} resolution within ${rules.repeatAfterCapa.windowDays}d. High: deviation repeated after CAPA resolution.`,
      },
    ));
  }
  return results;
}

export function detectPatternsWithAudit(issues, patternRules, now = Date.now()) {
  if (!Array.isArray(issues) || !patternRules) return { alerts: [], rulesChecked: [] };
  const sc = siteClusterAlerts(issues, patternRules, now);
  const rc = crossSiteRootCauseAlerts(issues, patternRules, now);
  const sp = crossSiteSummaryPhraseAlerts(issues, patternRules, now);
  const so = siteOutlierAlerts(issues, patternRules, now);
  const ms = majorSpikeAlerts(issues, patternRules, now);
  const rac = repeatAfterCapaAlerts(issues, patternRules, now);

  const rulesChecked = [
    { ruleName: 'SITE_CLUSTER', rule: 'SITE_CLUSTER', ran: true, matchCount: sc.length, count: sc.length, windowDays: patternRules.siteCluster.windowDays, threshold: patternRules.siteCluster.threshold, status: sc.length ? 'found' : 'none_found' },
    { ruleName: 'CROSS_SITE_ROOT_CAUSE', rule: 'CROSS_SITE_ROOT_CAUSE', ran: true, matchCount: rc.length, count: rc.length, windowDays: patternRules.crossSiteRootCause.windowDays, threshold: patternRules.crossSiteRootCause.threshold, status: rc.length ? 'found' : 'none_found' },
    { ruleName: 'CROSS_SITE_SUMMARY_PHRASE', rule: 'CROSS_SITE_SUMMARY_PHRASE', ran: true, matchCount: sp.length, count: sp.length, windowDays: patternRules.crossSiteRootCause.windowDays, threshold: patternRules.crossSiteRootCause.threshold, status: sp.length ? 'found' : 'none_found' },
    { ruleName: 'SITE_OUTLIER', rule: 'SITE_OUTLIER', ran: true, matchCount: so.length, count: so.length, windowDays: patternRules.siteOutlier.windowDays, threshold: patternRules.siteOutlier.minimumCount, status: so.length ? 'found' : 'none_found' },
    { ruleName: 'MAJOR_SPIKE', rule: 'MAJOR_SPIKE', ran: true, matchCount: ms.length, count: ms.length, windowDays: patternRules.majorSpike.windowDays, threshold: patternRules.majorSpike.threshold, status: ms.length ? 'found' : 'none_found' },
    { ruleName: 'REPEAT_AFTER_CAPA', rule: 'REPEAT_AFTER_CAPA', ran: true, matchCount: rac.length, count: rac.length, windowDays: patternRules.repeatAfterCapa.windowDays, threshold: 1, status: rac.length ? 'found' : 'none_found' },
  ];

  return {
    alerts: [...sc, ...rc, ...sp, ...so, ...ms, ...rac],
    rulesChecked,
  };
}

export function detectPatterns(issues, patternRules, now = Date.now()) {
  return detectPatternsWithAudit(issues, patternRules, now).alerts;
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
