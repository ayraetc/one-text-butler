# One Text Butler · 一句话管家

Merry Shipmas 2026 entry (Linq · One Text Away main challenge).
Builder: Ayra. Deadline: 2026-12-20 07:59 UTC (15:59 Asia/Singapore).

## What it is
Text one messy sentence; the butler splits it into tasks, times and people,
then texts you back when it matters. No app to install — it lives in
iMessage / RCS / SMS via the Linq Partner API. This folder is the live
web demo of the same brain: everything runs in the browser, nothing typed
leaves the page, the plan is saved only on the visitor's device.

## Files
- `index.html` — demo page (EN/中文), chat-style input, plan list.
- `parser.js` — pure sentence parser (EN + ZH), shared by demo and,
  later, the Linq webhook handler.

## Shipmas week plan
1. v1 demo live at a public link (day one). [this folder]
2. Sign in at app.merryshipmas.com with the Luma email, pick the Linq
   challenge, unlock partner credits (incl. OpenAI starter credits).
3. Get Linq sandbox token + number; wire webhook: inbound text ->
   parseSentence -> reply with the tidy plan; store reminders.
4. Reminder tick: when a task time arrives, text the user back.
   Replies like "done" / "snooze 1h" update the plan.
5. Feedback 2/2/1 gate: test 2 builders' projects, receive 2 notes,
   ship 1 change from feedback.
6. Real users: share the public link outside the event (X, friends);
   verified outside users are 20 of 100 points.
7. Submit before 2026-12-20 07:59 UTC with live link + proof.

## Scoring reminder (100)
Progress from starting point 40 · Works 20 · Real outside users 20 ·
Memorable craft 20. Keep dated versions/screenshots to show progress.
