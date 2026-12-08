# TrialDeck Setup Guide

This guide walks you through installing and trying **TrialDeck** on your own Atlassian site, even if you have never used Jira or Confluence before.

---

## What You Need

1. An **Atlassian account**.
2. A cloud site you **administer** that has **both Jira and Confluence**.
3. **Rovo** enabled on that site *(only required for the three Rovo agents; the dashboard, issue panel, and trackers work without Rovo)*.

---

## Step 1: Get an Atlassian Site

Choose one of the three options below.

### Option A (Recommended): Free Codegeist Development Site

1. Install **Node.js 22.x or 24.x**.
   - **You should see:** `node -v` prints `v22.x.x` or `v24.x.x`.
2. Install the Forge CLI:
   ```bash
   npm install -g @forge/cli
   ```
   - **You should see:** `forge --version` prints a version number.
3. Create an Atlassian API token at [id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
   - **You should see:** A token string you can copy.
4. Log in to Forge:
   ```bash
   forge login
   ```
   - **You should see:** `Logged in as <your-email>`.
5. Provision a free development site:
   ```bash
   forge site provision
   ```
   - **You should see:** A new `*.atlassian.net` URL printed in your terminal. Open that URL in your browser and complete any initial setup prompts.

### Option B: Sign Up for a New Atlassian Cloud Site

1. Go to [atlassian.com/try](https://www.atlassian.com/try) and sign up with your email.
2. Verify your email address and choose a site name (`yourname.atlassian.net`).
3. Add **both Jira and Confluence** during setup.
   - **You should see:** Your new site opens with you as the site administrator.

### Option C: Use an Existing Site

1. Open [admin.atlassian.com](https://admin.atlassian.com) and select your organization/site.
2. Confirm your account has **Site admin** or **Organization admin** role, and that **Jira** and **Confluence** are both active products.
   - **You should see:** Both Jira and Confluence listed under your site's products.

---

## Step 2: Check Before Installing

1. Sign in to your site with the **admin account**.
   - **You should see:** Your profile avatar in the top-right corner of Jira.
2. Confirm **both Jira and Confluence** are accessible from the app switcher (9-dots icon in the top-left, *menu names may differ slightly*).
   - **You should see:** Both **Jira** and **Confluence** in the switcher.
3. *(For Rovo agents only)* Look for the **Ask Rovo** button in the Jira top bar.
   - **You should see:** An **Ask Rovo** button in the top navigation.
   - If it is missing, open **admin.atlassian.com** > **AI and Rovo** > **Access** *(menu names may differ slightly)* and check whether Rovo is enabled. Note that a paid plan or trial does not guarantee Rovo is active; if it is still missing, contact Atlassian Support and use the demo video (`<YOUTUBE_LINK>`).

---

## Step 3: Install TrialDeck

1. Open the install link: [Install TrialDeck](https://developer.atlassian.com/console/install/9849cd64-8b47-4814-9199-4c4fd1985d15?signature=AYABeHvPBzqFvDYFyq64KVAKpMUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBpa%2FHl59Trdr7YCc6QSndawAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCTmwZHOXPK8WjYWKAIBEIA7nwiSklrPJJhGsJdVYpYa3ocHfI%2BkhJF3Pw%2FiHXvkHCRYE8HB409qFhVodFC49FjXHHszt3zojV6IdmMAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHxP%2FD4MkzKGI%2FlmvXgHHkmAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM3tKsRISjWmfR4q%2BbAgEQgDtHHkEm3x1YS06IBFVa5fPuxM4S9YA0123nA64J3cEMHaB37FYTd%2BJv6b4rq01TsfoLlcY7V7my8lF%2FOwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEARBT3vqtzftUt%2B4AfPWDWiIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxSAHTenqUkRXuUVtUCARCAO2OuhXmAt%2FBv93nw%2FUh29XzabP3YHKyNI4BEfS%2BayHNxMiQsB6n7YjyIhZra9iE8%2FvT6NlKyYyXh%2BvZqAgAAAAAMAAAQAAAAAAAAAAAAAAAAAPaxkESQXJItig9DBY85ON3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADILAqJ4cWU0NAmoQiC6ibcFI5qMqK4J4lgP6ZCPJNqQLzEe24fSSE5qDK8uQ9%2BRYngi%2BSeK0JVi363baoXFjTEF1o8%3D&product=confluence&product=jira).
   - **You should see:** An Atlassian app installation screen asking you to choose a site.
   - *If the site list says "No options" or "not an admin":* You are signed in with the wrong account, you are not a site admin, or Jira/Confluence is missing on that site. Sign in with the right account and open the install link again.
2. Select your site, keep **both Jira and Confluence** checked, and click **Install**.
3. Review and approve the requested permissions:

   | Permission Scope | Why TrialDeck Needs It |
   | --- | --- |
   | `read:jira-work` | Read Protocol Deviation tickets, linked CAPA issues, and Jira issue events. |
   | `write:jira-work` | Create Protocol Deviation / CAPA / site rollout issues, post comments, and update Report status. |
   | `read:jira-user` | Read Jira user and assignee metadata for dashboard tables and ownership. |
   | `storage:app` | Store field mappings, per-project aggregates, alerts, and audit entries in Forge storage. |
   | `read:page:confluence` | Read Confluence protocol pages and compare page versions for Amendment Analyst. |
   | `write:page:confluence` | Create approved deviation report pages in Confluence. |
   | `read:space:confluence` | List available Confluence spaces so you can choose a target space in Settings. |

   - **You should see:** Installation completes after about a minute.
4. In Jira, open **Apps** > **Trial Dashboard** *(menu names may differ slightly)*.
   - **You should see:** The TrialDeck Overview dashboard with all counts at `0` and empty charts/tables (this is expected on a new site).

---

## Step 4: Add Sample Data

### 4.1 Create a Software Space (Project)

1. In Jira, create a new **Software** space using **Kanban** or **Scrum** *(menu names may differ slightly)*.
   - **Important:** Do **not** use **Jira Product Discovery**—it has *ideas*, not work items, and cannot hold Protocol Deviations.
   - **You should see:** A new Jira project (for example, `CLIN`).

### 4.2 Add the `Protocol Deviation` Work Type

1. Open your project's **Project settings** > **Issue types** (or **Work types**, *menu names may differ slightly*).
2. Add a new work type named **`Protocol Deviation`** (exact spelling).
   - *(Optional, for CAPA tracking)* Also ensure a **`CAPA`** work type exists, or use standard **Task** issues linked to a Protocol Deviation via standard Jira issue links (`relates to`, `blocks`, or `is blocked by`).
   - **You should see:** `Protocol Deviation` listed as an available work type in your project.

### 4.3 Add Custom Fields

In Jira **Settings** > **Issues** > **Custom fields** *(menu names may differ slightly)*, create the following fields and associate them with your project's `Protocol Deviation` screen:

| Field Name | Jira Field Type | Exact Options / Format |
| --- | --- | --- |
| `Site` | Select List (single choice) | `Site 1`, `Site 2`, `Site 3`, `Site 4`, `Site 5`, `Site 6` |
| `Category` | Select List (single choice) | `minor`, `major` |
| `Subject ID` | Short text (plain text only) | Pseudonymized IDs such as `SUBJ-0042` or `SUBJ-401` |
| `Protocol version` | Short text (plain text only) | e.g. `v2.0`, `v2.1` |
| `Date detected` | Date picker | `YYYY-MM-DD` (e.g. `2026-11-03`) |
| `Root cause` | Select List (single choice) or Short text | `Scheduling`, `Patient Adherence`, `Temperature Excursion`, `Staff Error`, `Informed Consent`, `Sample Handling`, `Procedure Error`, `Concomitant Medication` |
| `Report status` | Select List (single choice) | `Open`, `Draft`, `Under Review`, `Approved`, `Changes Requested` |

- **You should see:** All 7 fields listed in Jira Custom fields and visible on your `Protocol Deviation` issue screen.

### 4.4 Import `sample-tickets.csv`

1. In Jira, open **Settings** > **System** > **External System Import** > **CSV** *(menu names may differ slightly)* and upload `sample-tickets.csv` from `<REPO_URL>`.
2. Select your Software project and map the CSV columns:

   | CSV Column | Jira Field | Notes |
   | --- | --- | --- |
   | `Summary` | Summary | Required |
   | `Description` | Description | |
   | `Issue Type` | Issue Type | Maps to `Protocol Deviation` |
   | `site` | `Site` | |
   | `category` | `Category` | `minor` or `major` |
   | `Root cause` | `Root cause` | |
   | `Protocol version` | `Protocol version` | |
   | `Subject ID` | `Subject ID` | |
   | `date detected` | `Date detected` | Use date format `yyyy-MM-dd` |
   | `Report status` | `Report status` | `Open`, `Under Review`, `Approved` |
   | `Comment` | Comment | |

3. Run the import.
   - **You should see:** 10 `Protocol Deviation` work items created in your Jira project.

### 4.5 Optional: Confluence Amendment Demo Page

To test **Amendment Analyst**, create the synthetic Confluence page in **Appendix A** below.

---

## Step 5: Try It (Expected Results)

1. **Overview Dashboard (`Apps > Trial Dashboard`)**:
   - **You should see:** Before import, all counts are `0` and charts/tables are empty. After importing `sample-tickets.csv`, live counts appear (10 deviations, major breakdown, site chart, and 12-week trend).
2. **Sites Tab**:
   - **You should see:** `Site 4` and `Site 2` highlighted with repeat deviations.
3. **Issue Panel**:
   - Open any imported `Protocol Deviation` ticket and open the **Protocol Deviation** panel in the right sidebar.
   - **You should see:** Severity lozenge, Site, pseudonymized Subject ID, similar historical deviations, and the Report status card.
4. **Deviation Reporter (Rovo Agent)**:
   - Open **Ask Rovo**, select **Deviation Reporter**, and type: `Draft a report for deviation <ISSUE-KEY>`.
   - **You should see:** A structured draft with citations and a prompt asking you to reply `APPROVE`.
   - Reply `APPROVE`.
   - **You should see:** The draft is saved as a comment on the Jira ticket and Report status becomes `Draft`. Click **Approve Report** in the issue panel to mark it `Approved`.
5. **Amendment Analyst (Rovo Agent)**:
   - Open **Ask Rovo**, select **Amendment Analyst**, and type: `Analyze amendment between version 1 and 2` (for your Appendix A page).
   - **You should see:** Categorized changes with exact source sentences and a preview of suggested site tasks.
   - Reply `APPROVE`.
   - **You should see:** Per-site Jira tasks are created. Running `APPROVE` a second time creates no duplicate tasks.
6. **Trial Insights (Rovo Agent)**:
   - Open **Ask Rovo**, select **Trial Insights**, and ask: `What cross-site signals or patterns are detected?`
   - **You should see:** Cross-site pattern summary referencing `Site 4` and `Site 2`.

---

## Verify It Works (Checklist)

- [ ] Empty site shows `0` counts and empty charts/tables (no demo data).
- [ ] After importing `sample-tickets.csv`, Overview, Deviations, and Sites reflect live Jira counts.
- [ ] Issue panel renders deviation details and **Approve Report** / **Request Changes** update `Report status`.
- [ ] **Deviation Reporter** drafts a report and saves only after `APPROVE`.
- [ ] **Amendment Analyst** compares versions 1 and 2 and creates tasks only after `APPROVE` (idempotent on re-run).
- [ ] **Trial Insights** answers cross-site signal, trace, and amendment rollout queries.

---

## Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| Cannot install or site list says **"No options"** / **"not an admin"** | You are signed in with the wrong account, not a site admin, or Jira/Confluence is missing. Sign in with the admin account and reopen the install link. |
| Cannot create work items | You created a **Jira Product Discovery** space (which has ideas, not work items). Create a **Software** (Kanban or Scrum) space instead. |
| Dashboard shows all zeros | No `Protocol Deviation` work items exist yet, or the `Protocol Deviation` work type has not been added. Add the work type and import `sample-tickets.csv`. |
| Missing work type or custom fields | Add the `Protocol Deviation` work type and the 7 fields in Step 4.3, then refresh. |
| No **Ask Rovo** button | Rovo is not active on the site. Check **admin.atlassian.com > AI and Rovo > Access**. If still missing, contact Atlassian Support and use `<YOUTUBE_LINK>`. |
| Agents appear twice in the Rovo picker | Known Forge/Rovo picker behavior when multiple environments or installations exist; either entry works. |
| Report page created in an unexpected Confluence space | Open **Settings** in TrialDeck and set **Target Confluence space**. |
| **"Outdated app"** message | A site admin must approve the pending app update in **Manage apps**. |

---

## Honest Notes

- TrialDeck **supports the process**; it is **not** a validated system of record.
- All sample data in `sample-tickets.csv` and Appendix A is **synthetic**.
- Rovo agents write to Jira or Confluence **only after the user confirms** (`APPROVE`).
- Four read-only tools are exposed through `rovo:mcp`; they have **not** been tested from an external MCP client.
- TrialDeck does **not** claim Teamwork Graph integration.

---

## Appendix A: Synthetic Confluence Page (`Protocol v2.0`)

1. In Confluence, create a new page titled: **`Protocol v2.0: Synthetic Example Study`**.
2. **Version 1** — add the following heading-style sections (one paragraph per sentence) and **Publish**:

   ### Eligibility
   Adults aged 18 to 65 years with a confirmed diagnosis.

   Participants must have a body weight above 50 kg.

   ### Visit schedule
   Visit 1 (screening) occurs at day 0.

   Visit 3 must occur between day 28 and day 30.

   ### Dosing
   The study drug is given once daily at 10 mg.

   ### Safety reporting
   Serious adverse events must be reported within 24 hours.

   ### Informed consent
   Participants sign consent form version 1.2 before any study procedure.

3. **Version 2** — edit the same page with the changes below and **Publish** again:
   - **Eligibility:** change `50 kg` to `45 kg`.
   - **Visit schedule:** change `between day 28 and day 30` to `between day 26 and day 32`.
   - **Dosing:** change `10 mg` to `15 mg`.
   - **Safety reporting:** change `24 hours` to `12 hours`.
   - **Informed consent:** change `version 1.2` to `version 1.3`.
