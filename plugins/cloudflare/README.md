# Cloudflare

What is the code you just wrote doing in production? Deploy your Workers from SOCode, have each new
version watched for errors, roll it back or hand the error to an agent.

## Connect

Open **Cloudflare** in the right panel, or as a tab when you want more room. Press **Open the token
page**: the permissions are filled in. Add three by hand, because Cloudflare has no link for them:

- Workers Tail: Read, for live logs
- Workers Observability: Read, for stored logs and errors
- Workers Builds Configuration: Edit, for builds (Read is enough to only look)

Then paste the token. Leave out what you do not use; that part of the panel says what it is missing.
Tick **Only look** for a token that cannot change anything. Use a token of your user, not
one of the account: Cloudflare's builds need it.

## Deploy and watch

- The panel finds the `wrangler.jsonc`, `wrangler.json` and `wrangler.toml` files of your project, also
  in a monorepo. `cloudflare.config.ts` cannot be read yet.
- Before you deploy it shows which files changed since the live version, D1 migrations that are not
  applied, and Durable Object migrations you could not roll back across.
- **Deploy** runs your own deploy script, or Wrangler, in a terminal you can see. It uses Wrangler's
  sign-in, not the token. You can edit the command.
- For ten minutes the new version is compared with the day before it: error rate and CPU time. If errors
  rise you get a notice, and the panel offers **Roll back** and **Fix with agent**.
- Versions deployed from a terminal or by CI are watched too while the panel is open.
- Pages projects can be deployed and rolled back. They are not watched.

A rollback puts back code and settings. **Data in D1, KV, R2 and Durable Objects stays as it is.**

**Fix with agent** starts a session in a new worktree with the stack trace, the log lines around it
and what changed. That text goes to your agent's provider. The agent is told not to deploy.

## Look

Press the name at the top to choose a Worker, or **All Workers** for the whole account.

- **Overview**: traffic, errors, CPU time, addresses, cron triggers and bindings.
- **Deploys**: versions, Workers Builds with their logs, and previews.
- **Logs**: live, stored, or errors grouped. Press a line of a stack trace to open the file; set
  `"upload_source_maps": true` in the Wrangler config to get your own files there.
- **Data**: query D1 and SQLite Durable Objects, browse KV and R2, edit KV values, and restore a D1
  database with Time Travel. Anything that writes asks first.
- **Jobs**: queues with their backlog, and workflows with their steps.
- **Usage**: this month against what the paid plan includes, with an estimate. It is not your bill.

## Your agents

Agents can list Workers and read metrics, errors, logs, deployments and build logs. Deploying and
rolling back need your approval each time. They cannot query your data, read secrets, delete
anything or change DNS through this plugin. Logs can hold your visitors' data: turn off **Agents may
read logs and errors** in the settings to keep them from agents.

## Privacy

The token is kept in your keychain and sent only to `api.cloudflare.com`. Live logs come from
`tail.developers.workers.dev`. Nothing goes to SOCode. The panel and your agents see addresses without
their query, and bindings without their values. What your own code logs is shown as it is.

Cloudflare and its logo are trademarks of Cloudflare, Inc. SOCode is not affiliated with it.

## Testing

`node --test --test-force-exit main.test.mjs`
