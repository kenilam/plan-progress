---
name: accuracy
description: Show how close plan-progress's time estimates have been to the time finished plans took.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run this command and tell the user what it printed:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/accuracy.mjs" "${CLAUDE_PLUGIN_DATA}"
```

Each estimate the row showed is kept until its plan finishes, then scored against the working time the rest of the plan took. Plans that never finish aren't scored.
