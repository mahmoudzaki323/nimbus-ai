# Team Features: Design & Scope

How Nimbus should handle teams, organizations, and multi-user deployments for the process discovery pivot.

---

## Core Concept

Nimbus team support is built around **engagements** — time-boxed projects where a group of people record their workflows so an admin can understand and optimize their processes. This is different from always-on employee monitoring (Time Doctor, Hubstaff). Nimbus captures process knowledge, not productivity metrics.

That distinction matters for everything below — privacy model, what admins see, how data is retained.

---

## Organization Structure

```
Organization
├── Settings (privacy policies, retention, branding)
├── Members (with roles)
├── Engagements (time-boxed projects)
│   ├── "Q1 Process Discovery" (active)
│   │   ├── Assigned members: 10 employees
│   │   ├── Date range: Jan 15 - Feb 15
│   │   └── Data: workflows, tasks, platforms (scoped to this engagement)
│   └── "Sales Team Audit" (completed)
│       └── Data: archived or deleted per retention policy
└── API Keys (scoped to org, not individual user)
```

### Why Engagements?

Consultancies don't run Nimbus forever. They deploy it for 1-4 weeks, get the data, deliver the report, and move on. Engagements give this a clean lifecycle:
- **Start**: Invite members, set privacy policies, begin recording
- **Active**: Members record, data aggregates, admin monitors progress
- **End**: Export report, archive or delete data, disengage

Without engagements, data from different projects bleeds together and retention becomes messy.

---

## Roles & Permissions

Four roles, inspired by what works across UiPath, Celonis, Time Doctor, and Loom — but simplified for Nimbus's use case.

| Role | Who | Can Do |
|------|-----|--------|
| **Owner** | Client company's point of contact | Manage members, set org privacy policies, create/end engagements, delete all org data, manage billing |
| **Admin** | Consultancy lead or internal project manager | View aggregate data across all members, drill into task details, export reports, invite members, manage engagement settings |
| **Member** | Employee recording their workflows | Record workflows, view own data, control personal privacy settings (additive to org policy), review tasks before sharing |
| **Viewer** | Stakeholder who needs read-only access to reports | View dashboards and exported reports only, no access to raw recordings or screenshots |

### What Each Role Sees

| Data | Owner | Admin | Member | Viewer |
|------|-------|-------|--------|--------|
| Org settings & billing | Full access | Read-only | Hidden | Hidden |
| Member list | Full access | View names + roles | View own membership | Hidden |
| Aggregate task data (counts, frequencies, scores) | Yes | Yes | Own tasks only | Yes |
| Individual task playbooks (steps, descriptions) | Yes | Yes | Own only | Yes (no screenshots) |
| Screenshots | Only if member consented | Only if member consented | Own only | Never |
| Raw recordings/captures | Never (not exposed) | Never (not exposed) | Own device only | Never |
| Export/reports | Yes | Yes | Own data only | Read-only |
| Privacy policy settings | Edit | View | View (what applies to them) | Hidden |
| Audit log | Yes | View own actions | Hidden | Hidden |

Key point: **nobody sees raw captures or screen recordings through the web dashboard**. Admins see AI-extracted task playbooks, step descriptions, and optionally screenshots — never continuous video or raw capture streams.

---

## Team Features

### 1. Invite & Onboarding Flow

**How members join:**
- Admin creates engagement → generates invite link or sends email invites
- Employee clicks link → downloads Nimbus desktop app (if not installed) → creates account or signs in → auto-joins org + engagement
- On first launch after joining: shown org privacy policy summary, what will be captured, what admin can see → employee confirms

**Domain-restricted invites** (optional, enterprise):
- Org owner can restrict membership to specific email domains (e.g., `@acmecorp.com`)
- Prevents accidental invites to wrong people

**Invite states**: pending → accepted → active → deactivated (engagement ended)

### 2. Org-Level Privacy Policies

Admins/owners configure policies that apply to all members. Members can always add more restrictions on top.

| Policy | Example | Member Override? |
|--------|---------|-----------------|
| Mandatory blocked apps | "Never capture Slack, Teams DMs, HR systems" | Can add more blocked apps, cannot remove mandatory ones |
| Mandatory blocked URLs | "Never capture banking, healthcare, personal email" | Can add more, cannot remove |
| Screenshot sharing default | "Share AI text only" or "Share screenshots + text" | Can restrict to "text only" even if org allows screenshots |
| Capture frequency | "Every 5 seconds" (org default) | Can increase interval (less frequent), cannot decrease below org minimum |
| Recording hours | "Only during business hours (9-5)" | Can narrow further |
| Data retention | "Delete after 90 days" | Cannot extend beyond org policy |

**Policy push**: When a member's desktop app syncs, it pulls the latest org policies and merges them with personal settings. Org policies are the floor.

### 3. Member Privacy Controls

Beyond org policy, each member controls:

| Control | Default | Description |
|---------|---------|-------------|
| **Screenshot consent** | Text only | Toggle whether screenshots are visible to admins, or only AI-extracted text/descriptions |
| **Pause recording** | Available | Pause anytime without notifying admin. Dashboard shows "X active recorders" but not who paused |
| **Block additional apps** | Empty | Personal blocklist on top of org policy |
| **Block additional URLs** | Empty | Personal URL blocklist on top of org policy |
| **Task review gate** | Off | When on, AI-extracted tasks are held locally until member approves them for sharing |
| **Delete my data** | Available | Remove all your data from the org at any time |

### 4. Engagement Management

**Creating an engagement:**
- Name, description, target date range
- Assign members (from org member pool or send new invites)
- Set engagement-specific settings (can override org defaults to be more restrictive)
- Optional: define focus areas ("we're specifically looking at expense reporting workflows")

**During an engagement:**
- Dashboard shows: active recorders, total workflows recorded, tasks discovered, engagement progress
- Admin can add/remove members mid-engagement
- Members can leave voluntarily at any time

**Ending an engagement:**
- Admin marks engagement as complete
- Options: archive data (read-only, retained per policy) or delete immediately
- Final report generated/available for export
- Member desktop apps stop syncing data to this engagement

### 5. Aggregate Analytics Dashboard

The dashboard is the consultancy's primary interface. Everything is aggregate-first, drill-down-second.

**Overview Page:**
- Engagement stats: X members, Y workflows recorded, Z tasks discovered
- Recording coverage: "8/10 members actively recording, avg 4.2 hours/day"
- Top tasks by frequency (bar chart)
- Automation readiness distribution (histogram: how many tasks score high/medium/low)

**Task Landscape:**
- Bubble chart: frequency vs automation readiness, bubble size = team coverage
- Filter by: platform, category, member count, confidence score
- Sort by: frequency, readiness score, time spent, variation

**Task Detail (drill-down):**
- Task name + AI description
- Occurrence count (total across team) + per-member breakdown
- Average duration (computed from execution startedAt/endedAt)
- Step-by-step playbook: most common execution path across all members
- Variation view: where do different members diverge in their steps?
- Platform dependencies: which apps/websites this task requires
- Automation readiness score breakdown (frequency, consistency, confidence, simplicity)
- Screenshots (only from members who consented, with member name anonymized by default)

**Platform Map:**
- All platforms (apps/websites) used across the team
- Grouped by: category (communication, finance, CRM, etc.)
- Per platform: which tasks use it, how many members use it, first/last seen
- Identifies redundancy: "3 members use Notion, 4 use Confluence, 3 use Google Docs — all for documentation"

**Time Analysis:**
- How team time distributes across tasks
- Computed from TaskExecution durations, aggregated per task
- Identifies time sinks: "Expense reporting consumes 6 hours/week across the team"
- Per-member comparison (anonymized by default, de-anonymized if member consents)

**Member Activity (opt-in visibility):**
- Not a productivity tracker — shows task coverage, not hours worked
- Per member: tasks recorded, engagement activity level, consent status
- Purpose: identify if someone needs help onboarding or if their data is flowing correctly

### 6. Reporting & Export

**Export formats:**
- **PDF report**: Executive summary with charts, top tasks, automation recommendations, platform map. Branded with org name. Designed for client presentations.
- **CSV**: Raw task/step/platform data tables for spreadsheet analysis
- **JSON**: Structured data for programmatic consumption or feeding into agent builders
- **Shareable link**: Read-only dashboard view accessible without Nimbus account (time-limited, password-optional)

**Report sections:**
1. Executive summary (auto-generated from task landscape data)
2. Task inventory (all discovered tasks, ranked by automation readiness)
3. Automation candidates (top 5-10 tasks with highest readiness scores, each with playbook + rationale)
4. Platform landscape (apps/websites in use, dependency map)
5. Process variability (where the team does the same thing differently)
6. Time allocation (where hours go)
7. Recommendations (generated from readiness scores + variability + time data)

### 7. Automation Readiness Scoring

Each task gets a 0-100 score based on:

| Factor | Weight | How It's Computed |
|--------|--------|-------------------|
| **Frequency** | 30% | `occurrence_count` across all members. > 10/week = 100, 5-10 = 75, 1-5 = 50, < 1 = 25 |
| **Consistency** | 30% | Step similarity across executions. Measured by comparing step descriptions across different members' executions of the same task. High similarity = high score |
| **Confidence** | 20% | Average AI confidence across all executions. > 0.8 = 100, 0.6-0.8 = 75, < 0.6 = 50 |
| **Simplicity** | 20% | Inverse of platform count + step count. Fewer platforms and steps = easier to automate. 1 platform + < 5 steps = 100, 2 platforms + 5-10 steps = 75, etc. |

**Score interpretation:**
- **80-100**: Strong automation candidate. Frequent, consistent, well-understood, simple.
- **60-79**: Moderate candidate. May need some steps to remain manual.
- **40-59**: Partial automation possible. Consider automating sub-steps.
- **0-39**: Not a good fit for automation. Too variable, complex, or infrequent.

### 8. Notifications & Activity

**Admin receives:**
- New member joined engagement
- Engagement milestone: "10 tasks discovered" / "First week complete"
- Anomaly: "No recordings from 3 members in 48 hours" (gentle, not punitive)
- Report ready for export

**Member receives:**
- Invited to engagement (with privacy summary)
- Org privacy policy updated (if changes affect them)
- Task review requests (if review gate is on)
- Engagement ending soon / engagement ended

**Not included** (deliberately):
- No real-time activity monitoring ("John is recording right now")
- No productivity metrics ("Jane recorded 3 hours today")
- No idle time tracking
- No keystroke logging or continuous monitoring

### 9. Data Lifecycle

| Phase | What Happens | Data State |
|-------|-------------|------------|
| **Pre-engagement** | Org created, members invited | No process data yet |
| **Active engagement** | Members record, data syncs, tasks aggregate | Live, queryable, modifiable |
| **Engagement ended** | Admin marks complete, export available | Read-only archive |
| **Retention period** | Data retained per org policy (30-365 days) | Read-only, declining access |
| **Deletion** | Auto-delete after retention, or manual wipe | Gone. S3 screenshots deleted, PostgreSQL rows removed, embeddings purged |

**Member departure**: If a member leaves mid-engagement, their already-synced data remains (it's part of the aggregate). Their local data stays on their device. They can request deletion of their cloud data separately.

### 10. Audit Trail

Every data access is logged:

| Event | Logged Data |
|-------|-------------|
| Member invited/joined/left | Who, when, by whom |
| Privacy policy changed | Old → new values, changed by |
| Data accessed by admin | Which task/workflow/engagement, accessor role |
| Report exported | Format, scope, exported by |
| Data deleted | What was deleted, by whom, reason |
| Screenshot viewed | Which screenshots, by whom (admin-level tracking) |
| Engagement created/ended | Details, by whom |

Audit logs are retained independently of engagement data — minimum 1 year for compliance.

---

## What We're NOT Building

Explicit exclusions to keep Nimbus positioned as process discovery, not employee monitoring:

- **No real-time screen viewing** — admins never see a live screen
- **No productivity scoring** — no "productive vs unproductive" time categorization
- **No keystroke logging** — we capture screenshot + context, not keystrokes
- **No idle time tracking** — no "active vs away" metrics
- **No app/URL categorization as productive/unproductive** — all apps are neutral
- **No individual performance comparison** — no "John does this task faster than Jane"
- **No continuous recording** — interval-based captures, not video streams
- **No covert installation** — member must explicitly join and consent

This is a deliberate positioning choice. We're building a process intelligence tool, not a surveillance tool. The consultancy pitch depends on employees willingly participating, which requires trust.

---

## Desktop App Changes (Minimal)

The desktop app stays focused on recording. Team-specific additions:

1. **Join Organization**: Settings → Organization → "Join with invite code/link"
2. **Org Info Panel**: Shows current org name, your role, active engagement, org privacy policies
3. **Privacy Merge Display**: Settings → Privacy shows both org-mandated blocks (locked, can't remove) and personal blocks (editable)
4. **Recording Badge**: During recording, shows "Recording for: [Engagement Name]" in the floating pill
5. **Task Review Queue** (if review gate on): Notification badge + panel to approve/reject tasks before they sync to org
6. **Consent Toggles**: Settings → Sharing: "Share screenshots with org" toggle, "Share task descriptions with org" toggle

No changes to the capture engine, AI pipeline, or sync architecture. The desktop app just tags data with `organizationId` and `engagementId` before syncing.

---

## Web Dashboard (New Surface)

The consultancy admin dashboard is a **separate web app** (not part of Electron). Reasons:
- Consultants don't install Nimbus on their machines
- Web is accessible from any device
- Can be shared with clients via link
- Simpler deployment (no Electron packaging)

**Tech**: Could be a Next.js app hitting the same backend API, or a lightweight React SPA deployed to S3/CloudFront. Authenticates via Supabase Auth (same as desktop app).

**Pages:**
1. **Home**: Org overview, active engagements, recent activity
2. **Engagement Dashboard**: Stats, task landscape, platform map, time analysis
3. **Task Detail**: Playbook, variations, screenshots, readiness score
4. **Platform Detail**: Knowledge, related tasks, usage stats
5. **Reports**: Generate/export PDF, CSV, JSON
6. **Members**: Invite, manage roles, view consent status
7. **Settings**: Org privacy policies, retention, branding
8. **Audit Log**: Data access history
