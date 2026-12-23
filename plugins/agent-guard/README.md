# Agent Guard

Sits between agents and your project.

- **Stops risky commands**: `rm -rf` of a root or home folder, forced pushes, `git reset --hard`,
  `git clean -f`, dropping tables and overwriting disks. The agent is told why, and that it should
  ask you to run the command yourself.
- **Protects files**: right-click a file or folder, or use the shield in the editor, and agents'
  editing tools can no longer change it.
- **Checks replies**: the shield under an agent's reply looks for risky commands in it.
- **Trims trailing spaces** when you save. Turn this off in the plugin's settings.

The status bar counts what was stopped. Agents get a read-only tool, `guard_status`, to see what is
guarded.

It is a safety net, not a sandbox: it recognizes common dangerous commands by their text, and a
command written another way can get past it.
