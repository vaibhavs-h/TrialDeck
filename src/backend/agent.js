import api, { route } from '@forge/api';
import { getResolvedFieldMapping } from './lib/fields.js';
import { searchAll } from './lib/jira.js';
import { createReportPage, listSpaces } from './services/confluence.js';
import { getSettings } from './resolvers/writes.js';

// ---- helpers ----
// ADF [Atlassian Document Format, the JSON format Jira uses for rich text] -> plain text
function adfToText(node) {
    if (!node) return '';
    if (typeof node === 'string') return node;
    if (node.type === 'text') return node.text || '';
    const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
    return inner;
}

// turn any field value into readable text
function valueToText(v) {
    if (v == null) return '';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (Array.isArray(v)) return v.map(valueToText).filter(Boolean).join(', ');
    if (v.type === 'doc') return adfToText(v);
    return v.value || v.name || v.displayName || '';
}

// plain text -> ADF paragraphs with strong, link, heading, rule, bullet list support
function inlineNodes(line) {
    const nodes = [];
    const linkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g;
    let lastIndex = 0;
    let match;

    const pushBoldAware = (segment) => {
        if (!segment) return;
        segment.split('**').forEach((t, i) => {
            if (!t) return;
            nodes.push(
                i % 2 === 1
                    ? { type: 'text', text: t, marks: [{ type: 'strong' }] }
                    : { type: 'text', text: t }
            );
        });
    };

    while ((match = linkRe.exec(line)) !== null) {
        if (match.index > lastIndex) {
            pushBoldAware(line.slice(lastIndex, match.index));
        }
        nodes.push({
            type: 'text',
            text: match[1],
            marks: [{ type: 'link', attrs: { href: match[2] } }],
        });
        lastIndex = linkRe.lastIndex;
    }

    if (lastIndex < line.length) {
        pushBoldAware(line.slice(lastIndex));
    }

    return nodes.length ? nodes : [{ type: 'text', text: ' ' }];
}

const SECTION_TITLE_RE = /^(?:\*\*)?(What happened|Impact(?:\s*\([^)]*\))?|Root cause|Corrective action|Preventive action|Related Historical Deviations|At a glance):?(?:\*\*)?:?$/i;

export function textToAdf(text) {
    const content = [];
    let list = null;
    for (const raw of String(text).split('\n')) {
        const line = raw.trimEnd();
        if (!line.trim()) { list = null; continue; }
        if (/^[-*_]{3,}$/.test(line.trim())) {
            list = null;
            content.push({ type: 'rule' });
            continue;
        }
        const h = line.match(/^#{1,6}\s+(.*)$/);
        const s = !h ? line.trim().match(SECTION_TITLE_RE) : null;
        const b = line.match(/^[-*]\s+(.*)$/);
        if (h || s) {
            list = null;
            content.push({ type: 'heading', attrs: { level: 3 }, content: inlineNodes(h ? h[1] : s[1]) });
        } else if (b) {
            if (!list) { list = { type: 'bulletList', content: [] }; content.push(list); }
            list.content.push({
                type: 'listItem',
                content: [{ type: 'paragraph', content: inlineNodes(b[1]) }],
            });
        } else {
            list = null;
            content.push({ type: 'paragraph', content: inlineNodes(line) });
        }
    }
    return { type: 'doc', version: 1, content };
}

function pickIssueKey(payload, context) {
    return (
        payload?.issueKey ||
        payload?.context?.jira?.issueKey ||
        context?.jira?.issueKey
    );
}

// ---- action 1: read the deviation ----
export async function getDeviation(payload, context) {
    const key = pickIssueKey(payload, context);
    if (!key) return { error: 'No issue key provided.' };

    const res = await api.asUser().requestJira(
        route`/rest/api/3/issue/${key}?expand=names&fields=*all`
    );
    if (!res.ok) return { error: `Could not read ${key}: HTTP ${res.status}` };
    const issue = await res.json();

    // Map readable field names to values, utilizing resolved field mapping when available
    let resolvedMapping = {};
    try {
        const mappingResult = await getResolvedFieldMapping('user');
        resolvedMapping = mappingResult.mapping || {};
    } catch (err) {
        // Fall back gracefully
    }

    const fields = {};
    for (const [id, value] of Object.entries(issue.fields || {})) {
        const text = valueToText(value);
        if (text && issue.names?.[id]) fields[issue.names[id]] = text;
    }

    // Explicitly expose standard clinical trial properties
    const standardData = {
        site: resolvedMapping.site ? valueToText(issue.fields?.[resolvedMapping.site]) : (fields['site'] || fields['Site']),
        category: resolvedMapping.category ? valueToText(issue.fields?.[resolvedMapping.category]) : (fields['category'] || fields['Category']),
        rootCause: resolvedMapping.rootCause ? valueToText(issue.fields?.[resolvedMapping.rootCause]) : (fields['Root cause'] || fields['root cause']),
        subjectId: resolvedMapping.subjectId ? valueToText(issue.fields?.[resolvedMapping.subjectId]) : (fields['Subject ID'] || fields['subject id']),
        protocolVersion: resolvedMapping.protocolVersion ? valueToText(issue.fields?.[resolvedMapping.protocolVersion]) : (fields['Protocol version'] || fields['protocol version']),
        dateDetected: resolvedMapping.dateDetected ? valueToText(issue.fields?.[resolvedMapping.dateDetected]) : (fields['date detected'] || fields['Date detected']),
        reportStatus: resolvedMapping.reportStatus ? valueToText(issue.fields?.[resolvedMapping.reportStatus]) : (fields['Report status'] || fields['report status']),
    };

    const cRes = await api.asUser().requestJira(
        route`/rest/api/3/issue/${key}/comment?maxResults=20&orderBy=created`
    );
    const comments = cRes.ok
        ? ((await cRes.json()).comments || []).map((c, idx) => ({
            number: idx + 1,
            author: c.author?.displayName,
            date: c.created ? String(c.created).slice(0, 10) : '',
            text: adfToText(c.body),
        }))
        : [];

    return {
        issueKey: key,
        summary: issue.fields?.summary,
        description: adfToText(issue.fields?.description),
        standardData,
        fields,
        comments,
    };
}

export function buildAtAGlanceBlock(key, standardData = {}, reportStatus = 'Draft') {
    const lines = ['### At a glance'];
    lines.push(`- **Ticket:** [${key}](/browse/${key})`);
    if (standardData.site) lines.push(`- **Site:** ${standardData.site}`);
    if (standardData.subjectId) lines.push(`- **Subject ID:** ${standardData.subjectId}`);
    if (standardData.category) lines.push(`- **Category:** ${standardData.category}`);
    if (standardData.protocolVersion) lines.push(`- **Protocol version:** ${standardData.protocolVersion}`);
    if (standardData.dateDetected) lines.push(`- **Date detected:** ${standardData.dateDetected}`);
    lines.push(`- **Report status:** ${reportStatus || 'Draft'}`);
    return lines.join('\n');
}

const REPORT_FOOTER = 'AI-generated draft saved after user confirmation. Supports the process; not a validated system of record.';

export function selectTargetSpace(spaces, confluenceSpaceId) {
    if (!Array.isArray(spaces) || spaces.length === 0) return null;
    if (confluenceSpaceId) {
        const matched = spaces.find(s => String(s.id) === String(confluenceSpaceId));
        if (matched) return matched;
    }
    return spaces.find(s => /clinical|trial/i.test(`${s.name || ''} ${s.key || ''}`))
        || spaces.find(s => String(s.key || '').toUpperCase() !== 'EO')
        || spaces[0];
}

// ---- action 2: save the approved draft as a comment and update report status ----
export async function saveReportDraft(payload, context) {
    const key = pickIssueKey(payload, context);
    const text = payload?.reportText;
    if (!key || !text) return { error: 'issueKey and reportText are required.' };

    let devData = {};
    try {
        const dev = await getDeviation({ issueKey: key }, context);
        if (!dev?.error) devData = dev.standardData || {};
    } catch {
        // best-effort
    }

    const atAGlance = buildAtAGlanceBlock(key, devData, 'Draft');
    const bodyWithHeaderFooter = `${atAGlance}\n\n${text.trim()}\n\n---\n${REPORT_FOOTER}`;

    let confluencePage = null;
    let commentText = bodyWithHeaderFooter.startsWith('AI DRAFT')
        ? bodyWithHeaderFooter
        : `AI DRAFT (saved after user confirmation)\n\n${bodyWithHeaderFooter}`;

    // Optional Confluence Page creation if a space is available
    let targetSpace = null;
    try {
        const [spaces, settings] = await Promise.all([listSpaces(50), getSettings()]);
        if (spaces.length > 0) {
            targetSpace = selectTargetSpace(spaces, settings?.confluenceSpaceId);
            const title = `Protocol Deviation Report - ${key} (${new Date().toISOString().slice(0, 10)})`;
            confluencePage = await createReportPage({ spaceId: targetSpace.id, title, text: bodyWithHeaderFooter });
            if (confluencePage?.url) {
                commentText = `${commentText}\n\n**Confluence Report Page (${targetSpace.name || targetSpace.key}):** [${confluencePage.title}](${confluencePage.url})`;
            }
        }
    } catch (confluenceErr) {
        // Fallback to Jira comment only if Confluence page creation fails
        console.warn('Confluence page creation skipped or failed, falling back to Jira comment:', confluenceErr.message);
    }

    const res = await api.asUser().requestJira(
        route`/rest/api/3/issue/${key}/comment`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ body: textToAdf(commentText) }),
        }
    );
    if (!res.ok) return { error: `Could not save comment: HTTP ${res.status}` };

    // Update report status to Draft (since a report has been drafted and saved as comment)
    // Human investigator will approve or request changes via the issue panel or subsequent confirmation
    let statusUpdated = false;
    try {
        const { mapping } = await getResolvedFieldMapping('user');
        if (mapping?.reportStatus) {
            // Attempt to update Report status to Draft
            await api.asUser().requestJira(
                route`/rest/api/3/issue/${key}`,
                {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                        fields: {
                            [mapping.reportStatus]: { value: 'Draft' },
                        },
                    }),
                }
            );
            statusUpdated = true;
        }
    } catch (ignore) {
        // Status update is best-effort; don't fail report draft saving if option doesn't exist
    }

    return {
        saved: true,
        issueKey: key,
        status: 'Draft',
        statusUpdated,
        confluencePageUrl: confluencePage?.url || null,
        confluenceSpace: targetSpace ? { id: targetSpace.id, key: targetSpace.key, name: targetSpace.name } : null,
    };
}

const SIMILAR_STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'were', 'have', 'been',
    'into', 'over', 'under', 'after', 'before', 'during', 'without', 'within',
    'about', 'by', 'on', 'in', 'to', 'of', 'at', 'or', 'an', 'as', 'is',
    'version', 'protocol', 'deviation', 'deviations', 'site', 'sites', 'study',
    'trial', 'days', 'day', 'outdated', 'form', 'signed',
]);

function summaryTerms(text) {
    return [...new Set(
        String(text || '')
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(w => w.length >= 3 && !SIMILAR_STOP_WORDS.has(w) && !/^\d+$/.test(w))
    )];
}

export function rankSimilarDeviations(target, candidates) {
    const targetTerms = new Set(summaryTerms(target?.summary));
    const targetRc = String(target?.rootCause || '').trim();
    const targetPv = String(target?.protocolVersion || '').trim();
    const targetSite = String(target?.site || '').trim();
    const targetCat = String(target?.category || '').trim().toLowerCase();

    const scored = [];
    for (const cand of candidates || []) {
        if (!cand?.key || cand.key === target?.key) continue;
        const reasons = [];
        let score = 0;

        const rc = String(cand.rootCause || '').trim();
        if (targetRc && rc && rc !== 'Not specified' && rc.toLowerCase() === targetRc.toLowerCase()) {
            score += 3;
            reasons.push(`same root cause: ${rc}`);
        }

        const candTerms = summaryTerms(cand.summary);
        const shared = candTerms.filter(t => targetTerms.has(t));
        const cat = String(cand.category || '').trim().toLowerCase();
        if (shared.length > 0) {
            score += 2;
            reasons.push(`shared summary terms: ${shared.slice(0, 3).join(', ')}`);
        } else if (targetCat && cat && cat === targetCat) {
            score += 2;
            reasons.push(`same category: ${cand.category}`);
        }

        const pv = String(cand.protocolVersion || '').trim();
        if (targetPv && pv && pv.toLowerCase() === targetPv.toLowerCase()) {
            score += 2;
            reasons.push(`same protocol version: ${pv}`);
        }

        const site = String(cand.site || '').trim();
        if (targetSite && site && site !== 'Unassigned' && site.toLowerCase() === targetSite.toLowerCase()) {
            score += 1;
            reasons.push(`same site: ${site}`);
        }

        if (reasons.length >= 2) {
            scored.push({
                key: cand.key,
                summary: cand.summary || '',
                status: cand.status || '',
                created: cand.created || '',
                reason: reasons.join('; '),
                score,
                signalCount: reasons.length,
            });
        }
    }

    return scored
        .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
        .slice(0, 5);
}

// ---- action 3: find similar deviations ----
export async function findSimilarDeviations(payload, context) {
    const key = pickIssueKey(payload, context);
    let target = {
        key,
        site: payload?.site || '',
        rootCause: payload?.rootCause || '',
        protocolVersion: payload?.protocolVersion || '',
        category: payload?.category || '',
        summary: payload?.summary || '',
    };

    let mapping = {};
    try {
        const m = await getResolvedFieldMapping('user');
        mapping = m.mapping || {};
    } catch {
        // fallback
    }

    if (key && (!target.summary || !target.rootCause)) {
        try {
            const dev = await getDeviation({ issueKey: key }, context);
            if (!dev?.error) {
                target = {
                    key,
                    site: target.site || dev.standardData?.site || '',
                    rootCause: target.rootCause || dev.standardData?.rootCause || '',
                    protocolVersion: target.protocolVersion || dev.standardData?.protocolVersion || '',
                    category: target.category || dev.standardData?.category || '',
                    summary: target.summary || dev.summary || '',
                };
            }
        } catch {
            // fallback
        }
    }

    const fields = [
        'summary', 'status', 'created',
        mapping.site, mapping.rootCause, mapping.protocolVersion, mapping.category,
    ].filter(Boolean);

    const jql = 'issuetype = "Protocol Deviation" ORDER BY created DESC';
    try {
        const issues = await searchAll(jql, fields, 100, { as: 'user', max: 200 });
        const candidates = issues.map(iss => ({
            key: iss.key,
            summary: iss.fields?.summary || '',
            status: iss.fields?.status?.name || '',
            created: iss.fields?.created || '',
            site: mapping.site ? valueToText(iss.fields?.[mapping.site]) : '',
            rootCause: mapping.rootCause ? valueToText(iss.fields?.[mapping.rootCause]) : '',
            protocolVersion: mapping.protocolVersion ? valueToText(iss.fields?.[mapping.protocolVersion]) : '',
            category: mapping.category ? valueToText(iss.fields?.[mapping.category]) : '',
        }));
        const similarDeviations = rankSimilarDeviations(target, candidates);
        return {
            similarDeviations,
            count: similarDeviations.length,
        };
    } catch (err) {
        return {
            similarDeviations: [],
            count: 0,
            message: 'No similar deviations found or search query not supported on this project.',
        };
    }
}