# Connect Claude Desktop to Your Nimbus Memory

This guide walks you through connecting Claude Desktop to Nimbus so that Claude can access your workflow history and help you with tasks you've done before.

## What You'll Need

- The **Nimbus desktop app** installed and signed in
- **Claude Desktop** installed (download from [claude.ai/download](https://claude.ai/download))
- About **2 minutes**

## Step 1: Get Your API Key

Your API key is a secret password that lets Claude access your Nimbus data.

1. Open the **Nimbus** app
2. Click the **gear icon** to open Settings
3. Scroll down to the **MCP API Key** card
4. Click **Generate API Key**
5. Click the **copy button** next to your key to copy it

> **Keep this key private.** Anyone with your API key can read your workflow data.

## Step 2: Add Nimbus to Claude Desktop

1. Open **Claude Desktop**
2. Go to **Settings** (gear icon) → **Connectors**
3. Scroll down to click **"Add custom connector"**
4. Fill in:
   - **Name:** `Nimbus`
   - **Remote MCP server URL:** `https://api.nimbusai.cloud/mcp`
5. Click **Add**

A browser window will open showing a Nimbus authorization page. 

## Step 3: Authorize

1. In the browser page that just opened, **paste your API key** from Step 1
2. Click **Authorize**
3. The page will redirect back to Claude Desktop automatically

That's it! You should now see **Nimbus** listed under your integrations in Claude Desktop.

## Try It Out

Start a new conversation with Claude and try asking:

- *"Search my Nimbus tasks for creating pull requests"*
- *"What platforms do I use most often?"*
- *"How do I usually deploy to production?"*

Claude will search your Nimbus workflow history and give you answers based on what you've actually done.

## What Claude Can Do With Nimbus

Once connected, Claude can:

- **Search your tasks** — Find tasks you've performed by describing them in plain language
- **Show step-by-step instructions** — See exactly how you did something, with screenshots
- **Look up apps and websites** — Find everything Nimbus knows about the tools you use
- **Search your workflows** — Find specific recording sessions by topic
- **Ask you questions** — Send you a question in the Nimbus app if it needs more information

## Troubleshooting

### The authorization page doesn't open

- Make sure you have an internet connection
- Try removing the connector and adding it again

### "Invalid API key" on the authorization page

- Your key might have been regenerated. Open Nimbus Settings and copy your current key
- Make sure you're pasting the full key with no extra spaces

### Tools don't appear after authorizing

- Try removing the Nimbus connector in Claude Desktop and adding it again
- Make sure Claude Desktop is up to date

### Still stuck?

Email us at [support@nimbusai.cloud](mailto:support@nimbusai.cloud) and we'll help you get set up.

---

## Alternative: JSON Config Method

If the custom connector method above doesn't work for you, you can also connect using a config file. This requires Node.js 18+ installed on your computer.

1. Open **Claude Desktop**
2. Click **Claude** in the top menu bar → **Settings** → **Developer** → **Edit Config**
3. Replace the file contents with:

```json
{
  "mcpServers": {
    "nimbus": {
      "command": "npx",
      "args": ["-y", "@nimbus-app/mcp"],
      "env": {
        "NIMBUS_API_KEY": "paste_your_key_here"
      }
    }
  }
}
```

4. Replace `paste_your_key_here` with your API key from Step 1
5. Save the file
6. Completely quit Claude Desktop (**Command + Q** on Mac) and reopen it

> **Already have other MCP servers?** Just add the `"nimbus": { ... }` block inside your existing `"mcpServers"` section. Make sure to add a comma after the previous server entry.
