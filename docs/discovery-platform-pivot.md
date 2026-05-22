# Discovery Platform — Separate Product Plan

## What This Document Is

A product plan for a new, separate product that maps how teams work and identifies what to automate. Built on the same underlying technology as Nimbus (capture engine, AI pipeline, sync, backend) but is its own app, its own brand, its own experience. Current Nimbus is untouched.

---

## The Core Idea

A separate product with two components:

1. **A desktop recording app** — employees install it, go through an AI interview, and record their work. The AI interview gives the recording engine context about who the person is and what they do, so it produces better, role-aware task descriptions.
2. **A web dashboard** — consultants or internal admins use it to see aggregated data across all users, score automation opportunities, generate reports, and export agent specifications for platforms like Sim.ai.

This works in two modes:
- **Consulting mode** — a firm like Cadre AI deploys it on a client team for a time-bounded discovery engagement
- **Internal mode** — a company deploys it on their own team permanently, collecting data over time to continuously identify automation opportunities and generate specialized agents

**Current Nimbus is a completely separate product and is not affected in any way.**

---

## The Desktop App (Separate from Nimbus)

### What It Is

A separate Electron app. Uses the same capture engine, AI pipeline, and sync infrastructure under the hood, but has its own onboarding, its own UI, and its own purpose. An employee using this app never sees or interacts with the personal Nimbus product.

### AI Interview at Onboarding

Before any recording starts, the user goes through a conversational AI interview. Not a form — a back-and-forth conversation that adapts based on answers.

**What the interview covers:**

1. **Role and team** — "What's your job title? What team are you on? Who do you report to?"
2. **Core responsibilities** — "What are the main things you're responsible for day-to-day?"
3. **Tools and systems** — "What apps and websites do you use most? Any internal tools your company built?"
4. **Repetitive work** — "What tasks do you do over and over? What feels like busywork?"
5. **Pain points** — "What takes too long? What's frustrating? Where do things break down?"
6. **Workflows with other people** — "What tasks involve handing things off to someone else? Where do you wait on other people?"
7. **Institutional knowledge** — "What do you know how to do that's hard to explain to a new hire?"

The interview is 3-5 minutes. The AI asks follow-ups based on answers ("You mentioned SAP — what do you use SAP for specifically?"). At the end, it produces a structured **User Profile**.

**What the User Profile contains:**
- Job title and team
- Core responsibilities (ranked by frequency)
- Known tools and what they're used for
- Self-reported pain points and repetitive tasks
- Key workflows and who they involve
- Domain-specific terminology the AI should recognize

### Accounts Are Separate from Nimbus

The discovery product has its own auth system — completely separate from Nimbus. No shared accounts, no overlap. A Nimbus user and a discovery product user are two different people in two different systems, even if it's the same human.

### Enrollment

The user enters an enrollment code provided by the consultancy or their company's admin. This links them to an engagement or organization.

For consulting engagements, the consultancy can pre-configure the interview with client-specific context — company name, department, known tools. The interview adapts: "We know your team uses Salesforce and NetSuite. Can you walk me through how you use each one?"

For internal deployments, the company's admin sets org-level context (industry, main tools, team structure). Each employee's interview builds on that baseline.

### Context-Aware Recording

The User Profile is injected into both Prompt A (real-time analysis) and Prompt B (session organization) as context.

**Without interview context, the AI produces:**
> "User is copying data from a spreadsheet into a web application"
> Task: "Data Entry" — Steps: 1. Open spreadsheet. 2. Copy values. 3. Paste into web form.

**With interview context, the AI produces:**
> "AP specialist is performing weekly invoice reconciliation — transferring line items from the vendor's Excel report (columns B-F: vendor name, invoice number, amount, date, GL code) into NetSuite's Purchase Order entry form. This matches the repetitive task they flagged during onboarding."
> Task: "Weekly Invoice Reconciliation" — with detailed steps referencing specific fields, specific screens in NetSuite, specific column mappings, and the validation step where the specialist checks the total against the vendor statement.

The difference between a vague process description and an agent-ready specification.

### Context Layers

The AI receives context in layers, each adding specificity:

1. **Org context** (from admin setup) — industry, company name, main tools
2. **User Profile** (from AI interview) — role, responsibilities, tools, pain points
3. **Platform knowledge** (accumulated from recordings) — how to navigate each tool
4. **Session history** (from prior recordings) — what tasks this person has done before
5. **Live screenshots** (current recording) — what's happening right now

### Re-Interview

The profile isn't static. The app can prompt a brief follow-up interview after N recording sessions ("You've been using this for 2 weeks. Anything you'd add about your workflow? Any tools we haven't seen you use yet?"). The profile evolves.

### How This App Differs from Nimbus

| | Nimbus (current, unchanged) | Discovery Desktop App (new) |
|---|---|---|
| Purpose | Personal workflow memory for AI agents | Full personal experience + team-level process mapping for automation discovery |
| Onboarding | Sign up, start recording | Sign up, enter enrollment code, AI interview, then record |
| AI context | No user profile — AI interprets screenshots cold | User Profile injected — AI knows role, tools, pain points |
| User sees | Personal task library, chat, questions, recording history | All of the same (task library, chat, questions, history) — plus the AI interview context makes everything more accurate |
| Data goes to | Personal cloud account | Personal cloud account + team-level aggregation via canonical tasks |
| Who benefits | The individual user + their AI agents | The individual user + the consultancy or company's ops team |

---

## The Web Dashboard (Separate Web App)

Where consultants and admins do their work. Employees never see this.

### Organization Management
- Create orgs, invite members, assign roles (admin/analyst)
- Org-level settings: blocklists, data retention, anonymization

### Engagement Management
- Create engagements (name, client, duration)
- Generate enrollment codes
- Monitor participant activity (who's recording, how much, when)
- End/archive engagements

### Discovery Dashboard

**For consulting engagements:**

- **Overview** — participant count, recording hours, collection progress, total canonical tasks, top automation opportunities
- **Task Explorer** — all canonical tasks in a sortable table: name, # users, occurrences, avg duration, platforms, automation score. Drill into any task for per-user breakdown, step descriptions, representative screenshots, variations between users. Filter by platform, score category, team/role (from AI interview data).
- **Platform Map** — all tools and websites across the team. Per-platform: how many people, which tasks, how much time. Cross-platform patterns ("these 3 tools are always used together for invoice processing").
- **Time Analysis** — total team hours per task per week/month, projected annual cost, estimated savings per automation category.

**For internal deployments (same plus):**

- **Trend lines** — task frequency over weeks/months (growing? shrinking?)
- **New task detection** — tasks that appeared recently (new process?)
- **Automation coverage** — what % of team time is automated vs. still manual
- **Agent performance** — if agents have been deployed from specs, how do they compare to human recordings (feedback loop)

### Reports
- Generate discovery report (structured deliverable)
- Export as PDF
- Customize sections and branding

### Agent Spec Export
- Generate structured agent specifications from canonical tasks
- Export as JSON/markdown for Sim.ai or similar platforms
- Track which tasks have been exported/built

---

## Cross-User Task Aggregation

### The Core Challenge

When 15 people record their work, the system might identify:
- User A: "Submit expense report"
- User B: "Process reimbursement request"
- User C: "File expenses in Concur"

These are the same task. The system needs to recognize that and merge them into one **Canonical Task** with aggregated stats.

### How It Works

Same 3-tier matching logic that already exists in Nimbus for single-user matching across sessions, extended to cross-user matching in the cloud:

1. **Exact name match** — case-insensitive
2. **Fuzzy match** — one name contains the other
3. **Embedding similarity** — task descriptions converted to vectors, compared for semantic similarity. "Process reimbursement request" matches "Submit expense report" even though the words differ.
4. **AI semantic match** — batch AI call for anything the first three tiers miss. Only high-confidence matches (>0.8) accepted.

### What a Canonical Task Contains

- **Name** — most common name across users
- **Description** — merged from all users' playbooks (AI combines individual descriptions into a comprehensive one covering all variations and edge cases)
- **User count** — how many people perform this task
- **Total occurrences** — total times performed across all users
- **Average duration** — from individual execution timestamps
- **Platforms involved** — all tools and websites, aggregated
- **Variations** — where different users do it differently
- **Role context** — from AI interviews ("performed primarily by AP specialists and finance team leads")

---

## Automation Opportunity Scoring

Each canonical task gets scored on four dimensions:

| Dimension | Weight | What it measures |
|-----------|--------|-----------------|
| **Frequency** | 30% | How often, by how many people. Daily task × 12 people > monthly task × 2 people. |
| **Duration** | 30% | How long each execution takes. 45-minute task > 2-minute task. |
| **Repeatability** | 25% | How consistently steps match across users/executions. High similarity = more automatable. |
| **Platform Simplicity** | 15% | Fewer platforms = easier to automate. Single-app browser tasks are the sweet spot. |

Composite score 0.0–1.0. Weights adjustable per engagement or org.

### Recommendation Categories

- **Quick Win** — high score, low platform complexity. Single-app automations, browser extensions, simple agents. Build in days.
- **AI Agent Candidate** — high score, multi-platform. Custom agents that orchestrate across tools. Build in weeks. This is where Sim.ai-style generation shines.
- **Process Redesign Needed** — high frequency but low repeatability. Needs standardization before automation.
- **Monitor** — moderate score. Keep collecting data.
- **Not Worth Automating** — low score. Infrequent or fast enough that ROI is negative.

---

## Discovery Report (Exportable Deliverable)

The primary output for consulting engagements:

1. **Executive Summary** — key findings, headline number ("We identified 847 hours/month of automatable work across your team")
2. **Team Activity Overview** — participants, recording period, total sessions, tools landscape
3. **Top Automation Opportunities** (ranked by score) — task description, who does it, how often, avg duration, annual cost, score/category, recommended approach, key steps, platforms involved
4. **Platform Landscape** — complete tool inventory, overlap, integration opportunities
5. **Process Variations** — where different people do the same task differently
6. **Implementation Roadmap** — Quick Wins first (weeks 1-4), AI Agent Candidates (months 2-3), Process Redesigns (months 3-6)
7. **Methodology** — how data was collected, privacy controls, statistical confidence

---

## Agent Specification Export (The Sim.ai Bridge)

For each high-score canonical task, the system generates a structured spec that an agent-building platform can consume:

- **Task definition** — name, description, trigger, expected outcome
- **Input requirements** — what data the agent needs to start (from TaskExecution context.inputs across users)
- **Output requirements** — what the agent should produce (from context.outcome)
- **Step-by-step procedure** — merged canonical steps with decision points and branching
- **Platform access requirements** — which tools, with navigation knowledge (how to get to specific screens, what to click, what to fill)
- **Edge cases and exceptions** — from variations across users ("User A encountered a case where the vendor wasn't in the system — had to create a new vendor record first")
- **Human escalation points** — steps where users made judgment calls (from AI interview pain points + low-repeatability steps)
- **Success criteria** — how to verify the task was completed correctly
- **Representative screenshots** — visual reference for each key step

This is a blueprint for an AI agent. Sim.ai (or any agent builder) takes this and generates an agent that can execute the task — knowing which tools to access, what steps to follow, what decisions to make, when to ask a human.

**Feedback loop:** After agent deployment, the discovery app can continue recording the process (now automated). Compare agent execution to human recordings. Identify where the agent deviates or fails. Feed corrections back into the spec.

---

## Two Deployment Modes

### Mode 1: Consulting Engagement (Time-Bounded)

1. Consultancy creates an Engagement on the web dashboard
2. Gets an enrollment code
3. Client employees install the discovery desktop app, enter the code, complete the AI interview
4. Employees record their work for 1-2 weeks
5. System aggregates data across users, scores automation opportunities
6. Consultancy generates a Discovery Report and presents it to the client
7. Engagement ends, data retained per policy

**Who controls what:**
- Consultancy creates and manages the engagement
- Consultancy sees aggregated cross-user data on the web dashboard
- Employees see only the recording interface and their privacy controls
- Employees keep full privacy controls — block apps/URLs, delete sessions
- Consultancy cannot see raw screenshots unless the employee's settings allow it

### Mode 2: Internal Deployment (Ongoing)

1. Company creates an Organization on the web dashboard
2. Employees join the org (invite link, SSO, admin provisioning)
3. Employees install the discovery desktop app, complete the AI interview
4. Recording is ongoing — part of normal work, not a sprint
5. Data accumulates continuously: new tasks appear, existing ones get more occurrences, patterns emerge
6. Internal team (ops, IT, AI team) monitors the web dashboard
7. When opportunities hit thresholds, the system flags them
8. Company exports agent specs into Sim.ai (or similar) to generate specialized agents

**The Sim.ai connection:**

The discovery product produces structured task playbooks — step-by-step descriptions of how people perform tasks, which tools they use, what decisions they make, edge cases. This is exactly the input agent-building platforms need.

1. System identifies a high-score opportunity (e.g., "Process vendor invoice" — 8 people, 45 min avg, highly repeatable)
2. Exports the canonical task spec: description, steps, platform knowledge, screenshots, decision points, edge cases
3. This becomes the specification for a specialized agent on Sim.ai
4. Agent builder configures the agent — tools, steps, decisions, escalation rules
5. Discovery app continues recording to monitor agent performance (quality feedback loop)

The discovery product is the **data collection and specification layer**. Sim.ai is the **agent generation layer**.

---

## Privacy Model

### Employee Controls
- Block any app or URL from being recorded
- Delete any recording session
- See exactly what was captured
- Withdraw from an engagement — removes their data from the aggregated view
- Review before sharing — option to review session data before it enters aggregation (opt-in)

### Consultancy/Admin Controls
- **Can see employee AI interview answers** — the User Profile (role, tools, pain points, responsibilities) is visible to admins on the web dashboard. Helps consultants understand the team structure and context.
- Org-wide blocklists (e.g., "never record HR systems")
- Data retention policies (auto-delete after N days)
- Anonymization mode (User 1, User 2 instead of names)
- Cannot access individual raw screenshots unless employee allows
- Audit log of all data access

### Internal Deployment Controls
- Department-level data boundaries
- Role-based dashboard access (managers see team, directors see department)
- SSO integration

---

## Pricing Model

### Consulting Engagement Pricing
- Per engagement — base price includes N participants for M weeks
- Per-participant overage for larger teams
- Report generation included or add-on

### Internal Deployment Pricing
- Per-seat monthly
- Tiered: **Team** (recording + aggregation + dashboard) → **Business** (adds scoring, reports, agent spec export) → **Enterprise** (adds SSO, department boundaries, custom integrations, API access for agent platforms)

### Agent Platform Partnerships
- Integration revenue when specs feed into Sim.ai and agents are generated
- Anonymized, aggregated process patterns across industries (with consent) as training data for agent platforms

---

## Relationship to Current Nimbus

| | Nimbus | Discovery Product |
|---|---|---|
| **Status** | Unchanged. Not touched. | New, separate product. |
| **Desktop app** | Current Nimbus app | Separate Electron app with AI interview + enrollment |
| **Web presence** | None (desktop only) | Web dashboard for consultants/admins |
| **Backend** | Current AWS infrastructure | Separate backend (own Lambda functions, own API Gateway) |
| **Database** | Current PostgreSQL | Separate database (own Supabase project) |
| **Auth** | Current Supabase Auth | Separate Supabase Auth (no shared accounts) |
| **Capture engine** | Shared code | Same code, imported as shared module |
| **AI pipeline** | Shared code | Same code, but with User Profile context injection |
| **Brand** | Nimbus | TBD (separate name and identity) |
| **Audience** | Individual knowledge workers | Consultancies + enterprise ops teams |
| **Pricing** | Per-user subscription | Per-engagement or per-seat |

---

## What This Means for the Cadre Meeting

**The pitch:**

"We're building a separate discovery product on top of our recording technology. You deploy it on a client team — each person installs the app, goes through a 3-minute AI interview about their role and tools, and then records their work for a week or two. The AI interview means the system knows who it's watching, so it produces role-specific task descriptions, not generic screen observations.

On the back end, the system automatically matches the same task across different users — even when they call it different things — and scores each one for automation potential. You get a ranked list of what to build, how long it'll save, and a detailed specification your engineers can use to actually build the agent.

And this isn't just for consulting engagements. Companies can deploy it internally, collect data continuously, and feed the specs directly into agent-building platforms like Sim.ai to generate specialized agents automatically."

**What to ask Cadre:**

1. "In your discovery process, how much time does your team spend mapping client workflows through interviews and shadowing? What if that was automated?"
2. "When you build agents for clients, what's the hardest part — figuring out what to build, or building it?"
3. "Would you want to use this on your own team first, or deploy it directly on client teams?"
4. "What would the report need to contain for you to present it to a client executive and have them sign off on a build phase?"
