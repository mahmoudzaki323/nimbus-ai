# Releasing a New Version of Nimbus

A non-technical guide to shipping updates to your users.

---

## How It Works (The Big Picture)

When you release an update, here's what happens:

1. You run a single command on your computer
2. That command bumps the version number and pushes a tag to GitHub
3. GitHub Actions automatically builds the app, signs it with your Apple certificate, notarizes it with Apple, and publishes a release
4. Users who already have Nimbus installed get a notification that an update is available

You don't build anything locally. GitHub does all the heavy lifting.

---

## Before Your First Release

Make sure these are done (one-time setup):

- [ ] Apple Developer setup is complete (see [Apple Developer Setup/00-CHECKLIST.md](Apple%20Developer%20Setup/00-CHECKLIST.md))
- [ ] All GitHub Secrets are configured (see [Apple Developer Setup/02-CT-add-github-secrets.md](Apple%20Developer%20Setup/02-CT-add-github-secrets.md))
- [ ] `UPDATER_GITHUB_TOKEN` secret is added to GitHub (for auto-update on private repos)
- [ ] You've done at least one test release (see [Apple Developer Setup/04-test-ci-release.md](Apple%20Developer%20Setup/04-test-ci-release.md))

---

## Releasing an Update

### Step 1: Make sure your code is ready

- All your changes should be merged into the `main` branch
- If you have backend changes too, make sure those are deployed first (they auto-deploy when you push to `main`)

### Step 2: Pick your version bump type

| Type | When to use | Example |
|------|------------|---------|
| **Patch** | Bug fixes, small tweaks | 0.1.1 → 0.1.2 |
| **Minor** | New features | 0.1.2 → 0.2.0 |
| **Major** | Big breaking changes | 0.2.0 → 1.0.0 |

### Step 3: Run the release command

Open your terminal, make sure you're in the Nimbus project folder, and on the `main` branch:

```bash
# For a bug fix / small tweak:
npm run release

# For a new feature:
npm run release:minor

# For a major version:
npm run release:major
```

That's it. This command:
- Bumps the version in `package.json`
- Creates a git commit and tag (e.g. `v0.1.2`)
- Pushes both to GitHub

### Step 4: Wait for the build (~10-20 minutes)

1. Go to https://github.com/mabouzeid04/nimbus/actions
2. You'll see a "Desktop Release" workflow running
3. Wait for it to finish (the green checkmark)

Once it finishes, the release is automatically published at https://github.com/mabouzeid04/nimbus/releases. Users with Nimbus installed will see an update notification the next time the app checks (within 4 hours, or 10 seconds after they restart the app).

If it fails (red X), click into the workflow run to see the error. Common issues:

| Problem | Fix |
|---------|-----|
| "No identity found" | Re-add `CSC_LINK` secret in GitHub |
| "Unable to unlock keychain" | Re-add `CSC_KEY_PASSWORD` secret |
| Notarization timeout | Just re-run the workflow (Actions tab → Re-run) |
| "Invalid credentials" for notarization | Generate a new App-Specific Password at appleid.apple.com and update `APPLE_APP_SPECIFIC_PASSWORD` secret |

---

## Releasing a Test Version (Pre-release)

If you want to test the pipeline without doing a real release:

```bash
npm version prerelease --preid=rc
git push && git push --tags
```

This creates a tag like `v0.1.2-rc.0`. The same build process runs, but you can delete the release and tag afterward without affecting real users:

```bash
# Clean up after testing (replace the version with your actual tag)
git tag -d v0.1.2-rc.0
git push origin :refs/tags/v0.1.2-rc.0
```

Also delete the release on the GitHub Releases page.

---

## What About the Backend?

The backend deploys **separately and automatically**:

- Push to `staging` branch → deploys to staging
- Push to `main` branch → deploys to production

This only happens when files in `backend/` or `prisma/` are changed. You don't need to do anything special — just merge your PR to `main` and the backend deploys on its own.

**Important**: If your desktop update depends on backend changes, deploy the backend first (merge to `main`), then do the desktop release.

---

## Quick Reference

| What | Command |
|------|---------|
| Patch release (bug fix) | `npm run release` |
| Minor release (new feature) | `npm run release:minor` |
| Major release (breaking change) | `npm run release:major` |
| Test release | `npm version prerelease --preid=rc && git push && git push --tags` |
| Check build status | https://github.com/mabouzeid04/nimbus/actions |
| View releases | https://github.com/mabouzeid04/nimbus/releases |

---

## FAQ

**Q: Do I need to build anything on my computer?**
No. GitHub Actions builds everything. You just run the version bump command.

**Q: What if I need to release an urgent fix?**
Same process. Fix the bug, merge to `main`, run `npm run release`. It takes ~15 minutes total.

**Q: Can I undo a release?**
You can delete the GitHub release and tag, but users who already updated can't roll back automatically. Best to just release another patch with the fix.

**Q: The build failed. Do I need to bump the version again?**
No. Fix the issue, push the fix to `main`, then delete the failed tag and re-tag:
```bash
git tag -d v0.1.2
git push origin :refs/tags/v0.1.2
npm run release
```
Note: `npm run release` will bump the version again (to 0.1.3). If you want to retry the same version, manually tag instead:
```bash
git tag v0.1.2
git push --tags
```

**Q: How do users get the update?**
The app checks for updates 10 seconds after launch and every 4 hours. When an update is found, the user sees a notification and can choose to download and install it.
