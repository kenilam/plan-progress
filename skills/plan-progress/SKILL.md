---
name: plan-progress
description: Write the whole plan down before starting any multi-step work, as tasks or in the session's plan file, so the status line can show how much is done and how long is left. Use at the start of any request that takes more than one step.
---

# Plan progress

The status line counts this session's plan to show how much is done and how long is left, so the plan must hold every step.

Where the plan lives:

- With task tools (`TaskCreate` and `TaskUpdate`, or `TodoWrite`): the task list. Don't write the plan file.
- Without them: this session's plan file, named at the end. One Markdown checkbox per step, `- [ ] step`, ticked as `- [x] step`. Change it with Write and Edit only; a shell edit isn't counted until your turn ends.

For a request of more than one step:

1. Write every step you expect before you start, down to the last.
2. Keep steps about the same size, minutes each. Split a large one, fold a trivial one into its neighbour.
3. Mark each step done as soon as it is, one at a time.
4. Add a step the work turns up at once. Remove one you no longer need.
5. A question the user must answer is a step, ticked when they answer. When the work runs on questions, write one step per question you expect before asking the first.
6. A step that only waits starts with `(waiting)`: `- [ ] (waiting) the review`. That covers a review, a deploy, a reply, and a background command that runs for minutes while you are idle. It's counted and left out of the time estimate, which covers only your working time.
7. A step you tried and can't finish stays unticked and starts with `(failed)`, with the reason: `- [ ] (failed) run the tests: node needs approval`. It's shown as failed and left out of the estimate. Drop the mark if it later succeeds.

A one-step request needs no plan.

A note of the user's with the line `<!-- plan-progress -->` is a plan that runs over several sessions. Its steps are its checkboxes, or with none, the list right under that line, where a finished step starts with Done. When you work from one, mark steps finished in its own way as you go and add the steps the work turns up.
