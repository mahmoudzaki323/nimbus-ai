# Nimbus Pivot Strategy: Process Discovery Platform

## Context

Computer use agents aren't mature enough for Nimbus's original vision (MCP API for agents). But the core technology — **AI-powered screen recording that extracts structured task/step/platform data** — is valuable for a different market: helping businesses understand and automate their processes.

Two pivot directions emerged:
1. **Process discovery for AI consultancies** — replace user interviews with passive observation
2. **Agent-appropriate task discovery** — identify what to automate, generate agent blueprints

---

## 1. Total Addressable Market (TAM)

### The Markets Nimbus Touches

| Market | 2025-2026 Size | CAGR | Source |
|--------|---------------|------|--------|
| Process Mining Software | $3.7B → $5.5B (2025→2026) | 34% | Grand View Research |
| Task Mining Software | ~$500M (subset of process mining) | 85-95% growth | Everest Group |
| AI Consulting Services | $11B → $14B (2025→2026) | 26% | Future Market Insights |
| Digital Transformation Consulting | $383B (2025) | 11% | Straits Research |

### Where Nimbus Fits

Nimbus is **task mining**, not process mining. Process mining (Celonis) works from system logs (SAP, Salesforce event data). Task mining works from the **human screen** — it captures what people actually do regardless of what systems log.

**Nimbus's addressable slice:**

- **Task mining tools market**: ~$500M and growing 85-95%/yr. Competitors: UiPath Task Mining, Celonis Task Mining, Kryon, FortressIQ (acquired by Automation Anywhere). These are enterprise-priced ($50-200K/yr deals).

- **AI consultancy enablement**: $14B market where consultancies charge $200-500/hr for process discovery. If Nimbus replaces 2-3 weeks of interviews ($30-80K in consultant time) with a 1-week deployment, the tool justifies $5-15K per engagement. With ~50,000 AI/digital transformation consultancies globally, even 1% penetration at $10K/engagement = **$50M ARR opportunity**.

- **SMB process optimization**: Companies too small for Celonis ($100K+ deals) but big enough to have repetitive processes (10-500 employees). Massive underserved market.

### Realistic TAM Framing

| Segment | Target | Price Point | TAM |
|---------|--------|-------------|-----|
| AI Consultancies (tool license) | 50K firms globally | $500-2K/mo | $300M-$1.2B |
| Consultancy per-engagement | 10K active consultancies | $5-15K/engagement, 10/yr | $500M-$1.5B |
| SMB direct (self-serve) | 5M businesses (10-500 employees) | $50-200/seat/mo | $3B-$12B |
| Enterprise (team deployment) | 50K enterprises | $20-100K/yr | $1B-$5B |

**Serviceable addressable market (SAM)** for the next 2 years: **$50-200M** — consultancy enablement + SMB direct.

---

## 2. How It Scales

### Go-to-Market Scaling

**Phase 1: Consultancy Channel (0-12 months)**
- Consultancies deploy Nimbus at their clients → Nimbus becomes a tool in their toolkit
- Consultancy pays per-seat or per-engagement license
- **Why this scales**: Each consultancy serves 10-50 clients/year. One consultancy partnership = 10-50 deployments. Consultancies do the sales for you.
- **Network effect**: Consultancies share tools with each other. Word-of-mouth in the consulting community is strong.

**Phase 2: Self-Serve SMB (6-18 months)**
- Companies deploy Nimbus themselves to find automation opportunities
- Lower price point, higher volume
- **Why this scales**: Product-led growth. Free tier to discover tasks → paid to export reports and get automation recommendations.

**Phase 3: Enterprise + Agent Pipeline (12-24 months)**
- Team/org deployments with admin dashboards
- Agent blueprint export (partner with automation platforms)
- **Why this scales**: Enterprise contracts ($50-100K/yr), platform partnerships (rev share on automations built from Nimbus data)

### Technical Scaling

**What scales well already:**
- AI processing is on-device (Gemini) — no server-side GPU costs per user
- S3 + PostgreSQL backend handles data at scale
- pgvector search works across any number of users
- MCP API is already structured for external consumption

**What needs work:**
- Single-user architecture → multi-tenant (biggest lift)
- No aggregation/reporting layer
- No team/org data model
- Privacy controls need enterprise-grade policies

### Unit Economics

| Metric | Current | At Scale |
|--------|---------|----------|
| AI cost per user | Gemini API key (shared) | ~$2-5/user/mo (on-device, just API calls) |
| Storage per user | S3 + PostgreSQL | ~$1-3/user/mo (screenshots + metadata) |
| Infrastructure | Single-tenant Lambda | Multi-tenant, ~$0.50/user/mo |
| **Total COGS** | — | **~$4-8/user/mo** |
| **Price point** | Free (consumer) | **$50-200/seat/mo (B2B)** |
| **Gross margin** | — | **90-95%** |

---

## 3. Platform Pivot — What Changes

### Current Architecture Strengths

What Nimbus already has that's hard to build:

1. **7-layer privacy filter** — enterprise-sensitive screen recording needs this
2. **On-device AI processing** — no raw screenshots leave the device (huge for enterprise privacy)
3. **Structured task extraction** — Prompt A/B already produces task/step/platform data
4. **Semantic search** — pgvector + embeddings already queryable via MCP API
5. **AES-256-GCM encryption** — field-level encryption on sensitive data
6. **Platform knowledge accumulation** — learns how users navigate each app over time

### What Needs to Change (Ordered by Priority)

#### Priority 1: Multi-Tenancy (Foundation)
- Add `Organization` and `OrganizationMember` models to Prisma schema
- Scope all data queries by `organizationId` instead of just `userId`
- Add role-based access: owner, admin, member, viewer
- Desktop app: org selection during onboarding, org context in auth

**Effort**: ~2-3 weeks. Touches ~50-70 backend handlers + schema migration.

#### Priority 2: Aggregation & Reporting API
- New backend endpoints that aggregate across users within an org:
  - Task frequency analysis (which tasks are most common across the team)
  - Time distribution (how long tasks take, which are bottlenecks)
  - Platform dependency map (which tools each task requires)
  - Process variability (do different people do the same task differently?)
- Export as JSON/CSV for consultancy consumption

**Effort**: ~1-2 weeks. New handlers, no schema changes.

#### Priority 3: Consultancy Dashboard
- Web dashboard (not Electron) for consultancy admins
- Visualizations: task landscape, frequency charts, platform maps, bottleneck highlights
- "Automation readiness score" per task (based on occurrence count, step consistency, confidence)
- Shareable reports (PDF/link)

**Effort**: ~3-4 weeks. New React app or extension of existing renderer.

#### Priority 4: Enterprise Privacy Controls
- Admin-defined blocklists (push policies to all org members)
- MDM/SSO integration (Okta, Azure AD)
- Data residency options (EU vs US)
- Audit trail (who accessed what, when)
- Complete the GDPR right-to-delete implementation

**Effort**: ~3-4 weeks. Auth system overhaul + new admin controls.

#### Priority 5: Agent Blueprint Export
- "Automation readiness" scoring model
- Export task playbooks as structured specs for agent platforms
- Integration with automation platforms (UiPath, Zapier, n8n)
- API for agent builders to pull task definitions

**Effort**: ~2 weeks. New export format + API endpoints.

### What Stays the Same

- Desktop capture engine (unchanged)
- AI processing pipeline (Prompt A/B, Gemini)
- Local SQLite + cloud sync architecture
- MCP server (still works, just scoped to org)
- Privacy filter (enhanced, not replaced)
- Screenshot encryption (unchanged)

---

## 4. The Consultancy Meeting — Concrete Pitch

**Their pain**: Weeks of user interviews to understand client processes. Output is biased, incomplete, expensive.

**Your pitch**: "Deploy Nimbus on your client's team for a week. Get a complete process map with:
- Every recurring task, ranked by frequency
- Step-by-step playbooks with screenshots
- Platform dependencies (which tools each task needs)
- Automation readiness scores (which tasks are automatable)
- Zero user interviews needed."

**Business model options**:
1. **Per-engagement license**: Consultancy pays $5-15K per client engagement
2. **Monthly SaaS**: $200-500/seat/mo for consultancy's toolkit
3. **Rev share**: Nimbus is free for discovery, take % of automation implementation fees
4. **White-label**: Consultancy brands Nimbus as their own tool

**What you can demo today** (no code changes):
- Record a workflow → show the structured task/step/platform output
- Query via MCP tools → show how an AI agent retrieves process knowledge
- Show the privacy filter → address the "screen recording at work" concern

**What you'd need for a pilot** (2-4 weeks of dev):
- Multi-user org model (so consultancy can see all their client's users)
- Basic aggregation API (task frequency, platform usage across users)
- Export to CSV/JSON

---

## 5. What Team Support Looks Like

### The Personas

**Consultancy Admin** (the person at the AI consultancy firm)
- Doesn't install Nimbus on their own machine
- Creates an "engagement" (org) for each client project
- Invites client employees to join
- Views aggregate process data across all members
- Exports reports for client presentations
- Never sees raw screenshots unless employee consents

**Team Member** (employee at the client company)
- Installs Nimbus desktop app, joins the org via invite link
- Records their workflows as normal
- Sees their own data locally
- Controls what's shared: can pause recording, block apps/URLs
- Optionally reviews AI-extracted tasks before they're visible to admin

**Org Owner** (the client company's point of contact)
- Approves the engagement, manages who's invited
- Sets org-wide privacy policies (mandatory blocked apps/URLs)
- Can shut down the engagement (delete all data)

### How It Works End-to-End

```
1. Consultancy creates engagement
   └─ "Acme Corp Q1 Process Discovery" org created in Nimbus cloud

2. Invite links sent to 10 Acme employees
   └─ Each installs Nimbus, clicks invite link, joins org
   └─ Org privacy policies pushed to their desktop app

3. Employees record for 1-2 weeks (normal Nimbus usage)
   └─ AI extracts tasks/steps/platforms per user (existing Prompt A/B)
   └─ Data syncs to cloud, tagged with orgId
   └─ Employee sees own data + "shared with: Acme Corp engagement"

4. Consultancy admin opens web dashboard
   └─ Sees aggregate view: top tasks across all 10 employees
   └─ "Submit expense report" — performed by 8/10 people, avg 12 min, 6 steps
   └─ "Update CRM" — performed by 5/10 people, high variation in steps
   └─ "Generate weekly report" — 3/10 people, 25 min avg, low confidence

5. Admin drills into specific tasks
   └─ Sees step-by-step playbook (aggregated from multiple users)
   └─ Platform dependencies: Concur, Chrome, Salesforce
   └─ Automation readiness score: 0.87 (high frequency, consistent steps)
   └─ Screenshots available if employee consented

6. Admin exports report
   └─ PDF/CSV with: task landscape, bottleneck analysis, automation recommendations
   └─ Hands to client: "Here are your top 5 automation opportunities"
```

### Data Model for Teams

Building on the existing schema where everything is scoped by `userId`:

```
Organization (NEW)
├── id, name, type (consultancy|internal|pilot)
├── createdAt, settings (JSON: privacy policies, retention)
│
├── OrganizationMember (NEW, join table)
│   ├── userId → User
│   ├── role: owner | admin | member | viewer
│   └── joinedAt, invitedBy
│
├── Engagement (NEW, optional — groups recordings by project)
│   ├── name ("Q1 Process Discovery")
│   ├── startDate, endDate
│   └── status: active | completed | archived
│
└── Existing data gets orgId FK:
    ├── Workflow.organizationId  (which org was this recorded for?)
    ├── Task.organizationId      (aggregated across org members)
    ├── Platform.organizationId  (shared platform knowledge)
    └── Capture.organizationId   (for access control)
```

**Key design decision**: Tasks can be **org-scoped** or **user-scoped**.
- When a consultancy admin views tasks, they see org-level aggregates (merged from all users who performed "Submit expense report")
- When an employee views their own tasks, they see their personal executions
- The aggregation layer computes org-level task stats on read (no new write path needed)

### Privacy in Team Context

This is the make-or-break for enterprise adoption:

| Control | Who Sets It | What It Does |
|---------|------------|--------------|
| **Org-level blocklist** | Org owner/admin | Mandatory blocked apps/URLs for all members (e.g., "never capture Slack DMs") |
| **Personal blocklist** | Employee | Additional personal blocks on top of org policy (always additive, never less restrictive) |
| **Screenshot sharing consent** | Employee | Toggle: share screenshots with org admin or only share AI-extracted text |
| **Recording pause** | Employee | Can pause recording anytime, no notification to admin |
| **Task review gate** | Employee (optional) | Review AI-extracted tasks before they're visible to admin |
| **Data deletion** | Employee | Can delete their own data from the org at any time |
| **Engagement end** | Org owner | Wipes all engagement data after project completes |

**The privacy hierarchy**: `Org policies (floor) + Employee preferences (additive) = Final privacy settings`

An employee can always be MORE restrictive than the org policy, never less.

### What the Dashboard Shows (Consultancy View)

**Task Landscape** (main view)
- Scatter plot: X = frequency (occurrence count), Y = automation readiness score
- Each bubble = one task, size = number of employees who perform it
- Color = category (data entry, communication, reporting, etc.)
- Click a bubble → drill into task details

**Task Detail**
- Name, description (AI-generated, merged from all users)
- Platforms involved (with icons)
- Step-by-step playbook (most common execution path)
- Variation analysis: "3 employees do steps 1-5, 2 employees skip step 3"
- Screenshots (if consented) showing each step
- Automation readiness breakdown: frequency ✓, consistency ✓, complexity ✗

**Platform Map**
- Network graph: platforms as nodes, tasks as edges
- Shows which apps are central to the most processes
- Identifies platform consolidation opportunities ("3 teams use 3 different tools for the same task")

**Time Analysis**
- Bar chart: time spent per task category across the team
- Identifies biggest time sinks
- Comparison view: same task, different employees, different durations

**Export**
- PDF report with executive summary
- CSV with raw task/step data
- JSON for programmatic consumption (feeds into agent blueprint pipeline)

### What Changes in the Desktop App

Minimal changes — the app stays focused on recording:

1. **Onboarding**: After signup, option to "Join an organization" via invite link/code
2. **Settings → Organization**: Shows current org, role, org privacy policies
3. **Recording indicator**: Small badge showing "Recording for: Acme Corp engagement"
4. **Task review** (optional): Before tasks sync to org, employee can review/approve
5. **Privacy controls**: New section showing org-mandated blocks + personal additions

The heavy lifting is in the **web dashboard** (new surface) and **backend API** (new aggregation endpoints), not the desktop app.

---

## 6. Implementation Roadmap

### Phase 1: Multi-Tenancy Foundation (Weeks 1-3)

**Goal**: Multiple users in one org, consultancy admin can see all their client's data.

**Schema changes** (`prisma/schema.prisma`):
- Add `Organization` model (id, name, ownerId, createdAt)
- Add `OrganizationMember` model (orgId, userId, role: owner|admin|member|viewer)
- Add `organizationId` FK to: Workflow, Task, TaskExecution, Platform, Capture
- Migration: Create default org for each existing user, backfill FKs

**Backend changes** (`backend/src/`):
- Extend `AuthContext` in `backend/src/lib/auth.ts` with `organizationId`, `role`
- New middleware: `withOrgAuth` — verifies org membership + role
- Update all ~50-70 handlers to filter by `organizationId` instead of just `userId`
- New handlers: `POST /organizations`, `POST /organizations/invite`, `GET /organizations/members`

**Desktop app changes**:
- Org selection in auth flow (`src/renderer/stores/auth-store.ts`)
- Send org context with sync requests (`src/main/sync/api-client.ts`)

### Phase 2: Aggregation & Reporting API (Weeks 3-5)

**Goal**: Answer "what does this team spend time on?" with data.

**New backend endpoints** (`backend/src/handlers/reports/`):
- `GET /reports/task-landscape` — All tasks across org, ranked by frequency + total time
- `GET /reports/platform-usage` — Which apps/sites the team uses, time per platform
- `GET /reports/automation-readiness` — Per-task score based on: occurrence count, step consistency, confidence, platform count
- `GET /reports/process-variability` — Same task, different users → how much do steps vary?
- `GET /reports/export` — CSV/JSON dump of all structured process data

**Automation readiness scoring** (new module):
```
Score = weighted average of:
  - Frequency (occurrence_count > 5 = high)           × 0.3
  - Consistency (step variance across executions < 20%) × 0.3
  - Confidence (AI confidence > 0.8)                    × 0.2
  - Simplicity (< 3 platforms involved)                 × 0.2
```

### Phase 3: Consultancy Dashboard (Weeks 5-8)

**Goal**: Web interface for consultancy admins to view aggregate process data.

**Options**:
- A) New pages in existing Electron app (faster, limited reach)
- B) Separate web app (Next.js or similar, accessible without installing Electron)
- C) New pages in Electron app + web portal that hits same API

**Dashboard views**:
- Task landscape overview (frequency × automation readiness scatter plot)
- Platform dependency graph (which tasks use which tools)
- Time distribution (where does the team spend hours?)
- Individual task drill-down (steps, screenshots, executions)
- Export to PDF/CSV for client presentations

### Phase 4: Agent Blueprint Export (Weeks 8-10)

**Goal**: Turn Nimbus task playbooks into structured specs for automation platforms.

**Export format** (per task):
```json
{
  "task_name": "Submit expense report",
  "automation_readiness": 0.87,
  "frequency": "3x/week",
  "platforms": ["Concur", "Chrome"],
  "steps": [
    { "action": "Navigate to Concur", "platform": "Chrome", "screenshot_url": "..." },
    { "action": "Click New Report", "platform": "Concur", "screenshot_url": "..." }
  ],
  "variations": ["Sometimes uses mobile app instead"],
  "estimated_time_saved": "15 min/occurrence"
}
```

**Integrations** (future): Zapier, n8n, UiPath — API or webhook to push blueprints.

---

## 7. Risk Factors

| Risk | Mitigation |
|------|------------|
| "Screen recording at work" stigma | On-device AI processing, 7-layer privacy filter, encryption. No raw screenshots leave device unless synced to user's own cloud. |
| Enterprise procurement cycle (6-12 months) | Start with consultancies as channel — they handle enterprise procurement. |
| Celonis/UiPath already do task mining | They require enterprise contracts ($100K+). Nimbus can be 10x cheaper and deploy in days, not months. |
| AI processing quality | Gemini task extraction is good enough for discovery. Perfection not needed — consultancies verify findings. |
| Single-user → multi-tenant migration risk | Existing data model already scopes by `userId`. Adding org layer is additive, not destructive. |

---

## 8. What to Demo at the Consultancy Meeting (No Code Changes)

You can show the current product today:
1. **Record a workflow** → show the structured task/step/platform output
2. **Query via MCP** → show how `nimbus_search_tasks` and `nimbus_get_task` return structured playbooks
3. **Privacy filter** → demonstrate blocked apps, URLs, sensitive window titles
4. **Vision**: "Imagine this across 10 of your client's employees for a week — you'd get a complete process map without a single interview."

Then propose a pilot: "Give us 3-4 weeks to add team support + reporting. We'll run a pilot with one of your clients."
