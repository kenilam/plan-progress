# plan-progress

A Claude Code plugin that adds one row to the status line: how many steps of the session's plan are done, and how long the rest should take.

```
██████░░░░ +2  6 of 12 so far · 20 min to 45 min left · done by 14:30 to 14:55
```

The bar is drawn against the plan as it stood when work started. Steps added later show as `+2` at its end, so a growing plan doesn't move the bar backwards. Clicking the row opens the list of steps, in terminals that support links.

## Install

```
claude plugin marketplace add kenilam/plan-progress
claude plugin install plan-progress@plan-progress
```

Then run `/plan-progress:setup` once in a session. It adds the row to `statusLine` in your `settings.json`. If you already have a status line, your command stays in the setting and keeps running, and the row goes under it. After you uninstall the plugin the setting still works and shows only your own line; delete the extra lines from it when you like.

It needs `node` on your `PATH`.

## How it counts

At the start of every session a hook gives Claude one rule: write the whole plan down before starting, and tick each step as it's done. Where the plan goes depends on the session:

- With task tools (`TaskCreate` and `TaskUpdate`, or `TodoWrite`), the plan is the task list.
- Without them, Claude writes checkboxes to `.plan-progress/<session id>.md` in the working folder. The first write adds a `.gitignore` to that folder, so it doesn't show up as untracked.

A question Claude needs you to answer is a step like any other: it's written into the plan before the first one is asked, and ticked when you answer. Your thinking time isn't counted, so for a session made of questions the count is the useful part and the time left only covers Claude's side.

The row shows nothing until a plan exists.

## A plan that runs over several sessions

Put `<!-- plan-progress -->` on a line of its own in the note that holds the plan, and list the plan's steps as Markdown checkboxes.

A session is tied to the first such note Claude reads or edits, and the row gains a second part:

```
██████░░░░  3 of 5 so far · plan 12 of 30, about 4 sessions left
```

"Sessions left" is the steps left divided by the usual number of steps a session ticks in that note. It appears once two earlier sessions have ticked steps there. A session that opens no marked note shows only its own plan.

## How it estimates

The estimate is the average time per finished step, times the steps left. Only the time Claude is working counts; time it spends waiting for you doesn't.

- Until three steps are done there's no estimate, only the count.
- It's shown as a range that comes from how much the finished steps differed. It narrows as more finish.
- The clock time is shown only while Claude is working, since it slides for as long as Claude waits for you.
- When a session finishes its plan, the plugin records how many steps the plan started with and ended with. Once three sessions are recorded, the upper end of the range allows for the usual growth.

The numbers are only as even as the steps. One step that takes ten times longer than the others widens the range for the rest of the session.

## What it doesn't do

- In a session without task tools and in the default permission mode, Claude asks before each edit of the plan file unless you allow edits for the session.

## Develop

```
node --test test/session.test.mjs
claude plugin validate .
claude --plugin-dir .
```
