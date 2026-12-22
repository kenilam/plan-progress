---
name: setup
description: Switch on the plan-progress row in the status line. Run it once after installing the plugin.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this command and tell the user what it printed:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.mjs" "${CLAUDE_PLUGIN_DATA}"
```

It edits `statusLine` in the user's `settings.json`. An existing status line command stays in the setting and keeps running; the plugin's row is added under it.
