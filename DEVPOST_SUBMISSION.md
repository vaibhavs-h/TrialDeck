# Devpost Submission: Clinical Trial Operations Hub (TrialDeck)

## 📌 Tagline
Clinical trial operations platform on Jira, Confluence, and Rovo that unifies protocol deviation tracking, cross-site pattern detection, and amendment rollout planning.

---

## 💡 Inspiration
Clinical trials are high-stakes endeavors where protocol deviations—such as missed patient visit windows, temperature excursions in drug storage, or consent version mismatches—are routinely tracked in fragmented spreadsheets across clinical sites. TrialDeck supports the process; it is **not** a validated system of record.

When deviations are logged in silos:
- Cross-site trends (e.g., three separate sites experiencing patient visit window violations due to the same scheduling ambiguity) go unnoticed.
- Protocol amendments require tedious manual text diffing to figure out which sites need retraining or IRB resubmission.
- Clinical research teams spend hours drafting repetitive deviation reports.

We built **TrialDeck** to turn Atlassian Cloud into a clinical trial coordination layer with human-in-the-loop review before anything is written.

---

## 🛠️ What It Does
1. **Clinical Trial Operations Dashboard**:
   - Live Jira tracking of deviations, severity breakdowns (Major vs. Minor), 12-week incident trends, and overdue CAPAs.
   - **Pattern Detection Engine**: Analyzes deviations across sites, flagging repeat issue clusters and systemic root causes.
   - **Multi-Project Scope Selector**: Works across any Jira project, automatically detecting projects with `Protocol Deviation` tickets.
   - **Clean Empty State**: On a new site with zero tickets, TrialDeck starts at `0` across all KPIs, charts, and tables until real issues are created or imported.

2. **Three Specialized Rovo Agents with Human-in-the-Loop Governance**:
   - **Deviation Reporter**: Pulls real ticket data to draft structured 5-part deviation reports (What happened, Impact, Root cause, Corrective action, Preventive action). Requires explicit user approval (`APPROVE`) before saving as a Jira comment and updating Report status.
   - **Amendment Analyst**: Diffs Confluence protocol versions, extracts changes across 5 operational domains (Eligibility, Schedule/Visit Windows, Dosing, Safety, Consent), and creates deduplicated per-site rollout tasks in Jira upon `APPROVE`.
   - **Trial Insights**: Answers conversational questions about cross-site patterns, CAPAs, and amendment implementation across sites.

3. **Rovo Model Context Protocol (MCP) Server**:
   - Exposes 4 read-only tools (`list-deviations`, `find-cross-site-signals`, `trace-deviation`, `site-amendment-status`) via `rovo:mcp`.
   - *Note:* The `rovo:mcp` module is deployed in `manifest.yml`, and has not been tested from an external MCP client.

---

## 🔧 How We Built It
- **Atlassian Forge Platform**: Backend functions running on Node.js 22 (`nodejs22.x`), with `@forge/kvs` for configuration and aggregate storage.
- **Frontend Architecture**:
  - Global Page: Custom UI built with React 18, Vite, Tailwind CSS, and Recharts.
  - Jira Issue Panel: Native Forge UI Kit (`@forge/react`) with interactive report sign-off buttons.
- **Rovo Intelligence**: 3 `rovo:agent` modules, 11 `action` bindings (7 unique + 4 shared with MCP), and 1 `rovo:mcp` server (`trialdeck-mcp-server`) with 4 read-only tools.
- **Confluence Integration**: REST API v2 for reading page versions, generating diffs, and publishing approved deviation report pages.
- **Synthetic Data**: Built for synthetic data and pseudonymized participant identifiers (`SUBJ-0042`), with no external server.

---

## 🧗 Challenges We Overcame
- **Real-Time Diffing in Forge**: Protocol documents can be lengthy. We built an efficient block tokenizer (`htmlToBlocks`) that strips macro markup and preserves section headings before diffing.
- **Execution Budgets & Batching**: Creating dozens of Jira tasks across sites can exceed serverless timeouts. We designed a batched task creator (10 tasks per call) with idempotency guarantees that prevents duplicate ticket creation if executed multiple times.
- **Robust Field Resolution**: Clinical teams use team-managed and company-managed Jira projects with varying field casing. We implemented a case-insensitive alias resolver with TTL caching that never throws fatal exceptions on unmapped fields.

---

## 🏆 Category & Bonus Prize Proof

| Prize Category | Implementation Proof |
| :--- | :--- |
| **Best Agents** | Ships 3 distinct `rovo:agent` modules (`deviation-reporter`, `amendment-analyst`, `trial-insights`) with 11 `action` bindings. Employs citation verification and explicit human approval gates (`APPROVE`) before any Jira or Confluence write. |
| **Best MCP** | Implements the `rovo:mcp` module (`trialdeck-mcp-server`), exposing 4 read-only tools (`list-deviations`, `find-cross-site-signals`, `trace-deviation`, `site-amendment-status`). Not tested from an external MCP client. |

> **Teamwork Graph**: Not claimed for this submission.

---

## 🚀 Judge Access & Testing Instructions
1. **Installation Link**: [Install TrialDeck](https://developer.atlassian.com/console/install/9849cd64-8b47-4814-9199-4c4fd1985d15?signature=AYABeHvPBzqFvDYFyq64KVAKpMUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBpa%2FHl59Trdr7YCc6QSndawAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCTmwZHOXPK8WjYWKAIBEIA7nwiSklrPJJhGsJdVYpYa3ocHfI%2BkhJF3Pw%2FiHXvkHCRYE8HB409qFhVodFC49FjXHHszt3zojV6IdmMAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHxP%2FD4MkzKGI%2FlmvXgHHkmAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM3tKsRISjWmfR4q%2BbAgEQgDtHHkEm3x1YS06IBFVa5fPuxM4S9YA0123nA64J3cEMHaB37FYTd%2BJv6b4rq01TsfoLlcY7V7my8lF%2FOwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEARBT3vqtzftUt%2B4AfPWDWiIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxSAHTenqUkRXuUVtUCARCAO2OuhXmAt%2FBv93nw%2FUh29XzabP3YHKyNI4BEfS%2BayHNxMiQsB6n7YjyIhZra9iE8%2FvT6NlKyYyXh%2BvZqAgAAAAAMAAAQAAAAAAAAAAAAAAAAAPaxkESQXJItig9DBY85ON3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADILAqJ4cWU0NAmoQiC6ibcFI5qMqK4J4lgP6ZCPJNqQLzEe24fSSE5qDK8uQ9%2BRYngi%2BSeK0JVi363baoXFjTEF1o8%3D&product=confluence&product=jira)
2. **Video Demo**: `<YOUTUBE_LINK>` (Under 4:45)
3. **Repository**: `<REPO_URL>`
4. **Step-by-Step Instructions**: See [`SETUP.md`](./SETUP.md). A new site starts empty (`0` counts) until you add the `Protocol Deviation` work type and import `sample-tickets.csv`. Rovo agents require Rovo to be active on the site.
