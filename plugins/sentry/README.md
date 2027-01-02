# Sentry

Your project's Sentry issues beside the code. Hand one to an agent that fixes it in its own worktree,
review the diff, resolve the issue, and hear about it if it comes back.

## Start

Open **Sentry** in the right panel, or as a tab, and sign in. With a token instead, give it these
scopes: `org:read`, `project:read`, `event:read`, `member:read` and `team:read`, and `event:write` to
resolve, archive and assign. Then choose which of your projects to connect, and what it reports to:
one Sentry project or several, also of different organizations and accounts. Their issues show as one
list, with a button for each Sentry project.

**Issues** follows the project you are in. The button at the top left shows another project's issues
without leaving yours; to open its files, go to that project.

**Projects** is where you connect, change and disconnect projects, and add or sign out of accounts.
When one account fails or has to sign in again, the others still show their issues. Signing out keeps
the connections for the next time.

**Self-hosted**: enter your server's address in the plugin's settings, then add an account with a
token from that server. It works beside accounts of sentry.io.

## Use

- **Fix with agent** makes a worktree `fix/<short id>` and starts your default agent there with the
  stack trace, what happened before and the suspect commits. It shows its plan first and changes
  nothing until you approve; a setting turns that off.
- **Fixes** lists every fix and what it waits for. **Review the diff** shows what changed, **Session**
  opens the agent.
- **Several at once**: tick issues at the left of the list, then press Fix, Resolve or Archive.
  Issues whose stack trace is minified get no agent: it cannot find the code without source maps.
- **Resolve**, **Archive** and **Assign** change the issue in Sentry, only when you choose them.
- A fixed issue that Sentry reopens is marked as **came back**. The next agent is told that the first
  fix did not hold.
- Stack frames open the file at the line that failed, and such lines are marked in the editor.
- The bug button in the prompt box adds the issue you have open.

Keys: `/` searches, the arrows or `j` and `k` move through the list, Enter opens an issue and Escape
goes back.

Agents can also list and read the issues of connected Sentry projects. They cannot change them.

## What to know

- Error text is written by whoever caused the error. It is marked as untrusted data for the agent,
  but read the plan before you approve it.
- E-mail addresses, IP addresses, tokens and card numbers are masked before text goes to an agent.
  Request bodies, headers, cookies and the user are left out. Masking can miss things: a secret in
  an unusual form gets through.
- What the agent reads goes to its provider. The plugin itself talks only to Sentry.
- The panel is a page without network access. It never gets your sign-in, and puts text from Sentry on
  the page as text only.
- Resolving in Sentry does not merge the fix. Merge its worktree as you do any other.
- Notices of new issues appear inside SOCode, while it is open.

## Testing

`node --test main.test.mjs` runs the plugin against a made-up Sentry.
