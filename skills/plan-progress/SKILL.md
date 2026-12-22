---
name: plan-progress
description: Write the whole plan down before starting any multi-step work, as tasks or in the session's plan file, so the status line can show how much is done and how long is left. Use at the start of any request that takes more than one step.
---

# Plan progress

The user's status line shows how many of this session's steps are done and how long the rest should take. It counts the session's plan and nothing else, so the plan has to hold every step.

Where the plan lives depends on the tools you have:

- If you have task tools (`TaskCreate` and `TaskUpdate`, or `TodoWrite`), the plan is the task list. Don't write the plan file.
- If you have none of them, the plan is this session's plan file, at the path given at the end of these instructions. Write one line per step as a Markdown checkbox, `- [ ] step`, and tick it as `- [x] step` when it's done. Change it with the Write and Edit tools only, since a shell command that edits it isn't counted until your turn ends.

When a request takes more than one step:

1. Before you start, write every step you expect into the plan, down to the last one. Don't list only the first few.
2. Keep each step about the same size: something that takes minutes, not seconds and not an hour. Split a large step, and fold a trivial one into its neighbour. The time estimate is the average of the finished steps, so uneven steps make it swing.
3. Mark a step done as soon as it's done, one at a time. Don't save the updates for the end of the turn.
4. When the work turns up a step you didn't plan for, add it at once. Remove a step you no longer need.
5. A question you need the user to answer is a step too. When the work runs on questions, such as a design interview or a skill that poses problems one at a time, write one step for each question you expect to ask, before you ask the first. Tick a question when the user has answered it. If you can't know how many there will be, write your best count, and add or remove steps as it changes.
6. A step that only waits, on someone else or on a long run of your own, starts with `(waiting)`: `- [ ] (waiting) the review`, `- [ ] (waiting) the 30 minute training check`. A review, a deploy, a reply and a background command that runs for minutes while you are idle are all waits. It's counted, and left out of the time estimate, which covers only the time you are working.

A request you can finish in one step needs no plan.

Some work belongs to a plan that runs over several sessions and lives in a note of the user's. Such a note has the line `<!-- plan-progress -->` in it. Its steps are its Markdown checkboxes, or, when it has none, the list right under that line, where a finished step starts with the word Done. When you work from one, mark a step finished in the note's own way as soon as it is, and add steps the work turns up. The status line counts that note as well, beside this session's own plan.
