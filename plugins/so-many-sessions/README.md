# So Many Sessions

Shows the open agent sessions of a project as cards: what each is about, where it stands and whether
you can close it. Archive what is done, one by one.

## Use

Open the command palette and run **So Many Sessions: Open So Many Sessions**. The tab follows the
project you are in; the menu at the top right shows another one.

- **Tags** say what a session wants from you: **Can close**, **Needs you**, **Waiting** (on CI or a
  review), **Unfinished** or **Running**. What you can close comes first. Work that is not committed
  or pushed counts as **Needs you**.
- **Filter** by tag, or type part of a title, a branch or a summary.
- **Archive** closes a session. One that is still working asks first.
- **Worktrees**: when no other open session uses the session's worktree, you can delete it too. A
  branch that is not merged is kept, and SOCode asks before uncommitted changes or local files are
  lost.
- **Open** goes to the session.

## Summaries

Summaries and tags come from your default provider and count toward its usage. Opening the tab
summarizes up to 25 sessions that are new or changed; a button does the rest. Others keep their saved
summary.

For each summary, the session's title, its first request and its latest messages go to that provider.
Tool output does not, and nothing is sent anywhere else. In the plugin's settings you can name a
smaller model and a language; without one, a summary is in the language you wrote in.

## What to know

- A model picks the tags and can be wrong: read the summary before you archive.
- **Outdated** marks a session that went on since its summary. Press its refresh button.
- Sessions in which nothing was said are not listed, only counted at the top.
- The chats of Monos and the workers they start are not listed.

## Testing

`node --test main.test.mjs`, and `socode-gpui plugin check .` for the views.
