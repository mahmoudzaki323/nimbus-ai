# Available Tools

When you connect Nimbus to your AI assistant, it gets access to 7 tools. You don't need to call them directly — your AI uses them automatically when you ask it to do something.

You prompt your agent. Your agent uses Nimbus to learn how you do it. Then it does it for you.

---

### nimbus_search_tasks

Your agent searches for tasks you've recorded so it knows how to do them your way.

**When you prompt your agent with:**
- "Submit my expense report on Concur"
- "Onboard this new vendor in SAP"
- "Deploy the app to staging"

Your agent searches Nimbus to find how you've done it before.

---

### nimbus_get_task

Your agent pulls up the full playbook — every step, every screen, with screenshots from your actual workflow.

**When you prompt your agent with:**
- "Set up a new project in Jira"
- "Run the client onboarding for Acme Corp"
- "File a support ticket for this bug"

Your agent gets the exact platforms, steps, and screenshots, then executes them.

---

### nimbus_search_workflows

Your agent finds a specific recording session to use as context for what you're asking it to do.

**When you prompt your agent with:**
- "Do the same thing I did for the Acme onboarding"
- "Set up this client's account like I did for the last one"
- "Finish what I started this morning"

Your agent finds the session and uses it as a reference.

---

### nimbus_get_workflow

Your agent gets the full breakdown of a recording session — what you did, in what order, and which apps were involved — so it can replicate it.

**When you prompt your agent with:**
- "Handle this new client the same way I handled Acme"
- "Repeat what I did in that session for this account"
- "Do the same setup I did last week"

Your agent pulls the full session context and follows it.

---

### nimbus_search_platforms

Your agent looks up how you navigate a specific app or website — where things are, how the interface works, your usual paths through it.

**When you prompt your agent with:**
- "Update the forecast in Salesforce"
- "Change the assignee on this Jira ticket"
- "Add a new row to the budget tracker in Google Sheets"

Your agent checks how you navigate that app before taking action.

---

### nimbus_ask_user

When your agent can't find what it needs in your recordings, it sends you a question directly in the Nimbus app. You get a notification and can answer whenever you're ready.

**Your agent might ask:**
- "Which expense category should I use for this receipt?"
- "Should I assign this ticket to the same team as last time?"
- "I found two ways you've done this — which do you prefer?"

---

### nimbus_get_question_status

Your agent checks back to see if you've answered its question. Questions stay open for 24 hours.

---

## Get Started

1. Open Nimbus → **Settings → Integrations**
2. Generate your API key
3. Add it to your AI tool ([Setup Guide](/docs/mcp-setup))
4. Start prompting your AI to do things the way you do them
