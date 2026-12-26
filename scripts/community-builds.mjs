// Builds community plugins, each in a workflow run of its own, and collects
// what they made:
//   MATRIX='{"include":[…]}' COMMIT=<sha> node scripts/community-builds.mjs <out dir>
// writes <out>/<login>--<id>.tar. MATRIX is what plan.mjs of community-plugins
// prints. A plugin that does not build is left out and keeps its listed
// release. The archives come from strangers: they are not opened here.
import { execFileSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const WORKFLOW = 'community-build.yml'
const MAX_BYTES = 300 * 1024 * 1024
const POLL = Number(process.env.POLL_MS ?? 10_000)
const DEADLINE = Date.now() + Number(process.env.WAIT_MS ?? 40 * 60_000)

const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, COMMIT, MATRIX } = process.env
const api = `${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${GITHUB_REPOSITORY}/actions`
const out = process.argv[2]
if (!GH_TOKEN || !out || !/^[0-9a-f]{40}$/.test(COMMIT ?? '')) throw new Error('usage: GH_TOKEN=… MATRIX=… COMMIT=<sha> community-builds.mjs <out dir>')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function github(url, init = {}) {
  const response = await fetch(`${api}/${url}`, {
    ...init,
    headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url}: ${response.status} ${(await response.text()).slice(0, 300)}`)
  return response
}

/** Asks again after a failure: one bad answer must not lose a build. */
async function poll(ask) {
  for (;;) {
    let answer
    try {
      answer = await ask()
    } catch (error) {
      console.log(`trying again: ${error.message}`)
    }
    if (answer) return answer
    if (Date.now() > DEADLINE) throw new Error('the build took too long')
    await sleep(POLL)
  }
}

async function build({ folder, kind, version, os }, index) {
  const tag = `${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-${index}`
  const title = `Build ${folder} (${tag})`
  await github(`workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main', inputs: { folder, commit: COMMIT, kind, version, os, tag } })
  })
  const { id } = await poll(async () => {
    const { workflow_runs: runs } = await (await github(`workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=100`)).json()
    return runs.find((run) => run.display_title === title)
  })
  const run = await poll(async () => {
    const now = await (await github(`runs/${id}`)).json()
    return now.status === 'completed' && now
  })
  if (run.conclusion !== 'success') throw new Error(`the build ended with ${run.conclusion}: ${run.html_url}`)

  const { artifacts } = await (await github(`runs/${id}/artifacts?name=community`)).json()
  if (artifacts.length !== 1) throw new Error(`the build left ${artifacts.length} archives`)
  if (artifacts[0].size_in_bytes > MAX_BYTES) throw new Error('what it built is too large')
  const zip = Buffer.from(await (await github(`artifacts/${artifacts[0].id}/zip`)).arrayBuffer())
  const work = mkdtempSync(path.join(tmpdir(), 'community-'))
  try {
    const zipped = path.join(work, 'community.zip')
    const archive = path.join(work, 'community.tar')
    writeFileSync(zipped, zip)
    // Only the one file, whatever else the archive names.
    execFileSync('unzip', ['-q', zipped, 'community.tar', '-d', work])
    if (!lstatSync(archive).isFile()) throw new Error('what it left is not a file')
    copyFileSync(archive, path.join(out, `${folder.replace('/', '--')}.tar`))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  console.log(`${folder}: built`)
}

mkdirSync(out, { recursive: true })
const { include } = JSON.parse(MATRIX)
const results = await Promise.allSettled(include.map(build))
results.forEach((result, i) => {
  if (result.status === 'rejected') console.log(`::warning::${include[i].folder}: ${result.reason.message}`)
})
