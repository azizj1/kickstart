# Kickstart: plan and design record

This file is the source of truth for what Kickstart is and why it is built the way it is. It was produced from a design interview with Nanya on 2026-11-11. Future sessions should read this before changing anything, and update it when a decision changes.

## 1. Purpose

Kickstart is a daily activation tool. Each morning Nanya lists the things he does not want to do but should, sorts them quickly, and gets a plan where every item ends in a ready to fire first action.

The problem it solves is mostly activation failure (knowing what matters and still not starting), with a smaller slice of triage failure (not knowing what to do first or what to hand off).

It is NOT a long lived todo list. He has other apps for that. Cards are meant to expire.

**Success metric:** the first dreaded task gets started within 15 minutes of finishing the morning ritual. Starting the 5 minute timer counts as starting.

**Time budget:** the whole morning ritual must take under 5 minutes.

## 2. The daily flow

### 2.1 Morning ritual (five steps, in this order)

1. **Clear the Expiring tray.** Cards left over from the previous session (see section 4). Skipped when the tray is empty.
2. **Dump.** Type one task at a time, with as much background as he likes, into a box that grows with the text (up to about 260px, then it scrolls). Enter makes a new line; Cmd+Enter (Ctrl+Enter off a Mac) or the Add button adds the card. The Add button is the way on a phone. Text still in the box when he leaves the step counts as a task, so nothing typed is lost.
   * **Tidying.** A line of 20 or more words, or one with parentheses or brackets, goes to Claude Haiku 5.5 (`tidyCard` in `src/ai/small.ts`, low effort, sent only about me, the roster, and learnings). It returns a short title starting with a verb, and context written as plain sentences that make sense alone, combining facts from inside and outside the brackets: "Jordan Lee (swim coach)" becomes "Jordan Lee is the coach at the swim club." A shorter plain line is kept exactly as typed, with no call.
   * While Claude works, the card shows a spinner and "Claude is writing a short title and moving the details into context" in the dump list, "Claude is summarizing this card" on the matrix, and a disabled context field in the delegation step. The working state lives in memory only; a reload leaves the card as typed.
   * The typed line is kept in the card's history ("Summarized by Claude"). If he retitles the card before Claude answers, his title stands and the answer is dropped. Without an API key, or when the call fails, the card keeps its text as typed.
   * Cost: one Haiku call of roughly 1,500 tokens in and 200 out per long card, about $0.0003.
3. **Matrix.** Drag every card onto ONE 2x2 matrix.
   * X axis: aversion, how much he does not want to do it (left is low, right is high).
   * Y axis: importance (bottom is low, top is high).
   * Positions are continuous (stored as 0 to 1 on each axis), not just a quadrant.
   * Labels read straight across, never rotated: "Important" and "Less important" up the side, "Don't mind doing it" and "Hate doing it" along the bottom. Each corner joins the two, for example "Important, and I hate doing it". The corners describe, they do not prescribe: no "Start here" or "Hand off or drop", so the label never nudges where a card goes.
   * The important, hated corner is drawn larger (60% of the width and height) because most cards land there. Only the drawing stretches: 0.5 is still the middle of each axis in the stored data, so the plan prompt's "bottom half of importance" still matches what he sees.
   * Corner colors: tomato for important and hated, moss for important and fine, and muted versions of each in the bottom row. Each chip carries a dot in its corner's color and wraps to two lines instead of cutting the title off.
4. **Delegation pass.** Done AFTER the matrix, with the board visible, so thinking is spent on the important cards. For each card, one tap:
   * Person (picked from the roster in settings)
   * Work AI
   * Personal AI
   * Can't delegate
   Anything but Can't delegate opens a one line "How?" field and a confidence choice: low, medium, high. Can't delegate skips both.
   Every card also has an optional "Context for Claude" field, filled by tidying at dump and editable here.
5. **Press the plan button.** Claude builds the plan.

A **ritual clock** is shown at the top of the ritual. It starts on the first keystroke or card move of the morning, counts up against the 5m budget (it turns red past it), and stops when the first plan is built. The final time is shown beside the plan.

The clock counts only time the page is open and visible. It pauses when the page is hidden or closed and resumes from the saved total when the page is visible again, including after a refresh. A tick that arrives more than 5 seconds after the previous one (laptop sleep) counts nothing. The running total is saved when the page hides, when the plan is built, and after every 20 seconds of counted time. Durations read as "45s" under a minute and "5m 30s" from a minute up.

There was originally a second matrix (importance by ease of delegation). It was dropped: importance would be placed twice, and a position on a "delegability" axis does not say WHO the task goes to, which is the fact the plan needs.

### 2.2 The plan (ordering rule C)

Claude orders the day with this default rule:

1. **Handoffs first**, highest confidence first. They take a minute or two each and then run in parallel while he works.
2. **One hard start:** the single most important high aversion task that only he can do, opened with the 5 minute timer.
3. **Momentum:** the important low aversion tasks.
4. **Low importance cards get an explicit verdict:** delegate, defer, or drop. A plan that never says "drop this" is just a longer list.

Every step carries a ready action:

| Target | Ready action |
| --- | --- |
| Person | A drafted message to that person, ready to copy |
| Work AI | A complete prompt, ready to copy and paste into the work allowed AI |
| Personal AI | A complete prompt, ready to copy and paste into the personal AI |
| Can't delegate | A concrete first step small enough for 5 minutes, plus the timer |

Additional plan behavior:

* Claude may challenge **up to two** Can't delegate cards with a concrete handoff suggestion. As a manager of 11, the tasks he holds by default are likely the biggest wins.
* A card that has been rewritten repeatedly (see lineage in section 4) gets called out: hand it off or drop it.
* The default order can be overridden any day through chat ("I have a meeting at 10, put the hard one after").

### 2.3 During the day

* **Focus view.** The screen shows ONE step: the current one, large, with its single action button. Finishing it, moving it with Do different day, or Drop it brings up the next. Do different day opens the date picker (Tomorrow first, any later day allowed); the card sleeps until that day and leaves today's plan. Claude's "Let it wait" verdict opens the same picker. To work on a different step, open it from the plan list. A progress count ("3 of 9") shows momentum without showing the pile.
* The full list, the matrix, and the chat are in side panels, one click away.
* **Any step can be opened from the plan list.** Clicking a step shows its action on the stage (including finished and dropped steps, read only, with reopen), with a link back to the current step. Acting on an opened step is allowed: it is how he works out of order.
* While Claude builds the plan, a full screen loading indicator is shown.
* **Timer.** Available on EVERY step, including handoffs (talking to an AI, sending or scheduling a message, and waiting on a response are actions too). On a handoff the clock runs in a compact strip above the draft so the copy buttons stay in reach. 5 minutes by default, counting down in the focus view AND in the browser tab title. At zero: a soft chime and two choices.
  * **It starts on its own.** Going to an open step (the next one coming up, or one picked from the plan list) counts down 10 seconds on the timer button ("5 minutes start in 8"), then starts the 5 minutes. Clicking the button during the count holds it off; the button then reads "Start 5 minutes" and starts at once. Going to another step during the count moves it there. A running 5 minutes is never interrupted by going to another step, and a finished or dropped step gets no count. The card counts as started only when the 5 minutes begin.
  * "Keep going": switches to counting up, no pressure.
  * "Stop here": the card is marked started, and Claude offers to shrink what remains (on tasks only he can do; on a handoff it just stops the clock).
* **Done, next step.** A card is often one small step toward a bigger task that lives in his head. Beside every done control (Done, It's done, Already done) sits "Done, next step". It marks the card done and puts a form on the stage: the finished title above an EMPTY field for the next step. "Suggest one" asks Claude for it.
  * The new card descends from the finished one (`parentId`) and keeps its matrix position, context, and rewrite count. The finished card is recorded as "Done, continued with a next step" and shows in the new card's history. The bigger task itself is never stored.
  * It is his own task by default: a timer step on the title, with no Claude call. "Hand this off" (a person, Work AI, Personal AI) asks Claude for the message or prompt; if that fails, the timer step stays.
  * **When.** Now: the card takes the place after the finished one and shows on the stage, with the usual 10 second count. Later today: it goes to the end of the plan and the stage moves on. Tomorrow or a picked date: it sleeps until that day and comes back in the tray (section 4.1).
  * Any running clock on the finished card stops.
  * A done card opened from the plan list offers "Next step".
  * "Nothing more, it is finished" closes the form and leaves the card done.
* **Cards added after the plan exists** are slotted into the current plan by Claude without regenerating it or touching finished steps.

### 2.4 Chat agent

* The agent is an **editor**, not an advisor. It has tools that act on the app: reorder the plan, rewrite a draft message or prompt, change a card's delegation target, shrink or split a card, add a card, mark things done or dropped, finish a card and add its next step ("done, next is X"), and write to memory.
* Changes apply immediately. Affected items flash so he sees what moved. There is a one step undo.
* **Claude never sends anything anywhere.** Messages and prompts are always copied and pasted by Nanya.
* **One click hand off.** In the focus view, "Copy prompt" (or "Copy message") copies the draft as it stands in the box and moves the step to the end of today's plan, so the next step comes up. The card is open until he marks it done when the result comes back, from the plan list or when the step comes around again. The button then reads "Copy again". Done and "Done, next step" sit beside it.
* **Pointing at a card.** Highlighting text on a card (its title, the reason, or the action text in the focus view; any step can be opened there from the plan list) brings up a small box beside the selection with a one line input. The box appears without taking focus, so the highlighted text can still be copied. Sending opens the chat tab and attaches a reference to the message: the card, the field, and the exact highlighted text. The transcript shows the quote above the message. Claude gets the reference with that turn and with every replay of it, and edits only the highlighted part when asked for a change.
* Context given to the agent: today's board, the plan, the Expiring tray, each card's rewrite count and earlier text, and the memory page.
* The conversation resets each day along with the board.

## 3. Work versus personal

* The built in Claude sees everything, including work task details. This was an explicit decision by Nanya (option 1 of 3). There is no confidentiality filter and no "headline only" rule.
* The Work AI target exists purely for routing: his work AI has more context, skills, and abilities for work tasks, so those tasks produce a prompt that he pastes into it. It is not a security boundary.
* For work tasks the output must be JUST the prompt, clean, ready to paste.

## 4. Across days: the Expiring tray

Kickstart does not carry tasks forward on the board. Rules, evaluated every time the app opens on calendar day D (local time):

1. Any card marked "expiring" on a day before D is **archived** (soft delete, recoverable from the Archive page).
2. Any unfinished card from a board before D is moved to the **Expiring tray** and stamped with D.
3. Any sleeping card whose wake day is D or earlier is moved to the tray and stamped with D.

Rule 1 is evaluated before rules 2 and 3, using the state from before this open.

Consequence: a card from day X, with the app untouched on X+1, lands in the tray on X+2 and is archived on the next open after that. Missed days never cost a card. Every card gets exactly one session of visibility in the tray.

### 4.1 Getting a card out of the tray

**A task that is his (no delegation target):**
* Done
* Drop
* Keep: he must **rewrite it smaller**, sized to finish by end of day, then place it fresh on the matrix. The old text is shown above an EMPTY field (not prefilled, or he would just press enter). A "Shrink it for me" button asks Claude for a smaller version he can accept or edit.
* Keep as is: offered only for a card written less than 15 hours ago, such as one added the evening before with today in mind. The same card goes back on today's board with its text, matrix position, delegation answers, and lineage unchanged, and its rewrite count stays the same.
* Hand off: pick a delegation target; no rewrite needed.
* Ignore it: it archives on the next open.

**Any card in the tray** (delegated or not, including due follow ups and "Did they respond?" cards) can be turned into a new task, for when the old one is finished and has left new work behind. The old text is shown above an EMPTY field where he types the new task. The new card goes on today's board as a plain task, unplaced and with delegation unanswered, so it runs through the matrix and delegation steps. The old card is marked done, recorded as "Done, turned into a new task", with its text and delegation details intact. The new card descends from it (`parentId`) and carries its rewrite count unchanged. "Done, next step" in the focus view (section 2.3) is the same move on the same day, and carries the rewrite count the same way.

**Lineage:** a rewritten card remembers which card it descends from and how many times it has been rewritten. It is given to Claude, so the plan can say "this is your third rewrite of the same thing, hand it off or drop it." Without it, rewriting is a loophole. A card also counts how many times it was moved to a later day (Do different day, or a new date on the Upcoming page), and Claude gets the same push to hand it off or drop it.

**Card history:** every earlier version of a card's text stays recoverable, so a detail written on the first version (a phone number, a name) survives a smaller rewrite.

* A tray action that makes a new card (keep smaller, hand off, follow up, turn into a new task) retires the old card and points the new one at it with `parentId`. The archived ancestors of the live cards are loaded when the app opens.
* An edit in place (retitling a card in the dump list, or the chat agent shrinking or rewording a card) records the replaced text on the card itself in `revisions`.
* `cardHistory` in `src/lib/history.ts` merges both into one list, newest first: the text, when it was current, what happened to it, and where an ancestor stood (for example "handed to Work AI"). A version whose words the next version still carries is left out.
* A card with earlier versions shows a quiet "History" control in the tray, the focus view, the plan list, and the Archive page. Opening it lists the earlier text, selectable for copying. A card with no earlier versions shows nothing.
* Claude sees up to three earlier titles per card in its context.

**A delegated task** (handed to a person, Work AI, or Personal AI). Its size is not what held it up, so it skips the smaller rewrite:
* Done
* Drop
* Keep: the same card goes back on today's board unchanged, at any age.
* "Follow up [today]": the word "today" is clickable and opens a date picker.
  * If today: a small new card ("Check in with X about Y") goes on today's board, no rewrite required.
  * If a future date: the app shows a hint to schedule a send later message to that person right now, for that date or the day before, with a drafted check in message ready to copy. Then:
    * "Scheduled it": the card sleeps and reappears in the tray **the day after the scheduled send date**, asking "Did they respond?" with two exits: done, or nudge again (new draft, new date).
    * "Just remind me": the card sleeps and appears in the tray on the chosen date as a follow up.
* Turn into a new task (below).
* Ignore it: it archives like the rest.

**A next step saved for a later day, or a step moved with Do different day** (section 2.3), wakes into the tray on that day. It is a task with "Add to today" at any age: the same card goes on today's board unchanged. Done, drop, keep smaller, hand off, and turn into a new task are there too. Ignored, it archives like the rest.

Sleeping cards are the only future dated items in the app. They hold follow ups, next steps saved for a later day, and steps moved to a later day.

**The Upcoming page** lists every sleeping card, grouped by the day it wakes, soonest first. Each row shows the title, whether it is a next step, a follow up, or a check for a reply, who it is handed to, and its History. Exits:
* A date control moves the wake day to any later day.
* "Bring to today": a next step goes on today's board as is; a follow up becomes today's "Check in with X about Y" card, as "Follow up today" does in the tray. Either way it gets a plan step when today's plan exists.
* "Drop": archived as "Dropped before its day".

The chat agent does not see sleeping cards.

## 5. Memory and settings

One visible settings page with two parts, both included in every Claude call:

**Nanya's part (he writes it):**
* About me: role, what the team does, tone in messages.
* Roster: people he delegates to, each with name, role, and channel (chat or email). The Person tap picks from this list.
* Work AI notes: what it can do and reach, so prompts lean on its skills.
* Personal AI notes: same.

**Claude's part (learnings):**
* Dated entries, readable, editable, and deletable by Nanya.
* Claude writes here during the plan call (same request, no extra call) and during chat.
* Claude may also add a new person to the roster when a name appears on a card.
* A card's context is the main way Nanya teaches Claude. When it defines something lasting (an acronym, a process, a team, a tool), Claude saves the definition as a learning.
* A size cap forces consolidation of old entries instead of unbounded growth.

What gets remembered: who people are and how he talks to them, what each AI is good at, recurring task types and how he handles them, corrections to tone or format.

What does NOT get remembered: the day's tasks themselves. Those are meant to expire.

Hand edits to drafts are not captured. If a draft is off, he says so in chat and that is what gets remembered.

Settings also holds the Claude API key (masked, with a show and hide toggle) and the model choice.

The **Archive** is its own page in the top navigation, not part of settings: every card that left the board, grouped by day, searchable, each restorable to today's board.

## 6. Technical decisions

| Area | Decision | Why |
| --- | --- | --- |
| App type | Static single page app | Nothing needs a server |
| Stack | React, TypeScript, Vite | Drag and drop, multi step ritual, tool driven edits: too much UI state for plain script files |
| Hosting | GitHub Pages, deployed by a GitHub Action on push to main | Requested by Nanya. Next.js on AWS Amplify (as in his untangle web project) was considered and rejected as unnecessary |
| Auth | Firebase Authentication, Google sign in | Same data on work laptop and personal laptop |
| Data | Firestore | Synced across devices |
| Security | Firestore rules lock every document to the signed in user's own uid | Single user app |
| LLM | Claude only, called directly from the browser | Quality matters; Gemini through Firebase AI Logic was considered and rejected |
| API key | Nanya's own Claude API key, stored in his Firestore user document, entered once in settings | No server to hold a secret. A Cloud Function proxy was rejected: it needs the paid plan and is no longer static |
| Default model | Claude Sonnet 5.5 (`claude-sonnet-5-5`), changeable in settings | |
| Tidy model | Claude Haiku 5.5 (`claude-haiku-5-5`), fixed | Runs once per long dump line, so it is the cheap one; splitting a line is easy work |
| Structured answers | A single tool offered with automatic tool choice, plus an instruction to call it and one retry | Forced tool choice (`tool` or `any`) is rejected by the current models with a 400 error |
| Screens | Laptop first; usable on a phone but not tuned for it | |
| Local mode | When Firebase config is not filled in, or the URL has `?local`, the app runs against browser local storage with no sign in | Lets the app be tried and tested before any setup |

### 6.1 Data model (Firestore)

```
users/{uid}                      settings and memory (one document)
  apiKey, model
  aboutMe, workAiNotes, personalAiNotes
  roster: [{ id, name, role, channel }]
  learnings: [{ id, date, text }]

users/{uid}/cards/{cardId}       one document per card
  title, note
  kind: task | followup | responseCheck
  status: active | done | dropped | expiring | sleeping | archived
  boardDay            YYYY-MM-DD, the board this card belongs to
  x, y                0..1 matrix position (x aversion, y importance), null if unplaced
  target: person | workAi | personalAi | none | null
  personId, how, confidence (low | medium | high)
  expiringSince       day it entered the tray
  expiringFrom        the status it had before entering the tray (active or sleeping)
  wakeDay             for sleeping cards (follow ups, and tasks saved as a next step for a later day)
  parentId, generation   lineage for rewritten cards
  revisions: [{ title, note, at, reason }]   text replaced by an edit in place, oldest first;
                      at is when it was replaced, reason is edit | chat | followUp
  startedAt, completedAt

users/{uid}/days/{YYYY-MM-DD}    one document per day
  ritualStep
  plan: { summary, steps[], challenges[], generatedAt }
  chat: [{ role, text, edits, ref }]
    ref: { cardId, title, field, quote }   card text highlighted for a user message
  firstStartAt
  ritualStartedAt, ritualEndedAt   wall clock stamps for the first action and the first plan
  ritualActiveMs      ritual time with the page open and visible; the clock reads this, and treats a missing value as zero
```

### 6.2 Code map

```
src/types.ts              data model types
src/lib/rollover.ts       the Expiring tray rules (pure function, unit tested)
src/lib/ritualClock.ts    ritual clock arithmetic and duration format (pure functions, unit tested)
src/lib/history.ts        a card's earlier versions from its ancestors and revisions (pure, unit tested)
src/lib/dates.ts          local calendar day helpers
src/lib/chatRef.ts        card references for chat: locating a highlight, the block Claude reads (pure, unit tested)
src/store/storage.ts      storage interface, Firestore and local storage backends
src/store/app.ts          app state and all actions (zustand)
src/ai/client.ts          Claude client (browser, user's key)
src/ai/context.ts         builds the context block sent with every call
src/ai/plan.ts            plan generation (rule C)
src/ai/chat.ts            chat agent with board editing tools
src/ai/small.ts           shrink a card, suggest a next step, draft a handoff or a check in message, consolidate memory
src/components/           SignIn, Ritual steps, Matrix, Focus view, Timer, side panel, Chat, Settings, Upcoming, Archive, DatePicker
src/components/*.browser.test.tsx  layout tests in headless Chromium (Vitest browser mode): long card titles stay inside the dock and the field
firestore.rules           security rules
.github/workflows/deploy.yml   build and deploy to GitHub Pages
```

### 6.3 Visual design: Morning paper

Chosen 2026-11-14 from three directions (warm paper, all dark, tidied current look).

* Warm paper ground, ink text, Fraunces for headings, Figtree for body and numbers.
* One accent, tomato, for the main action on a screen and for the important, hated corner. Moss marks easy things. Selected chips and segments are ink, everywhere.
* The focus stage stays dark ink so the current step stands apart from everything else.
* Dates are picked in the app's own popover (`DatePicker`), never the browser's native date input: one tap shortcuts, past days greyed out, today outlined, the chosen day filled.
* Tokens live at the top of `src/styles.css`.

## 7. Setup split

**Nanya (needs his accounts):**
1. Create a Firebase project; turn on Google sign in and Firestore; add the GitHub Pages domain to authorized domains; paste the web config into `src/firebase-config.ts`; publish `firestore.rules`.
2. Create the GitHub repo `kickstart`; enable Pages with source "GitHub Actions"; push.
3. Create a Claude API key; paste it into the app's settings page on first run.

Details are in README.md.

## 8. Ideas explicitly deferred or rejected

* Second matrix for delegability: rejected (section 2.1).
* Learning from diffs of hand edited drafts: rejected in favor of the memory approach (section 5).
* Confirmation prompts on every agent edit: rejected; undo covers it.
* Carrying cards over in their old matrix position with an age badge: rejected in favor of the Expiring tray.
* Phone tuned layout: deferred.
* Fresh board each day with retyping: rejected.

## 9. Decision log

| # | Question | Decision |
| --- | --- | --- |
| 1 | Triage or activation? | Mostly activation, some triage. Ritual under 5 minutes. Every task ends in a ready action. 5 minute starter timer. |
| 2 | Work content boundary | Built in Claude sees everything. Work AI is routing only. |
| 3 | How a static site calls the LLM | Own Claude API key in Firestore, direct browser calls. |
| 4 | Second matrix | Dropped. |
| 5 | Delegation capture | One tap target, then "How?" and confidence for delegatable cards. Claude may challenge two Can't delegate cards. Delegation pass comes after the matrix. |
| 6 | Ordering rule | Rule C: handoffs, one hard start, momentum, verdicts. |
| 7 | Unfinished tasks | Expiring tray with archive on the following open; keeping requires a smaller rewrite; lineage tracked. |
| 8 | Delegated cards next day | Tray with done, drop, keep (no smaller rewrite), "follow up [date]", and turn into a new task; send later hint; "did they respond?" card the day after a scheduled send. |
| 9 | Chat agent power | Editor with immediate changes and undo; daily reset. |
| 10 | Standing context | Settings plus learning memory. |
| 11 | Memory visibility | One visible, editable page; Claude writes only its part plus roster additions; size capped. |
| 12 | Plan screen | Focus view, one step at a time; timer behavior as in 2.3. |
| 13 | Stack | React, TypeScript, Vite, GitHub Pages. |
| 14 | Name and location | Kickstart, in `~/projects/kickstart`. |
| 15 | Ritual clock | Counts only time the page is open and visible; a refresh resumes from the saved total. Durations read as "5m 30s". |
| 16 | Card history | Every earlier version of a card's text stays recoverable and shows behind a quiet History control. |
| 17 | Turn into a new task | Any tray card can become a new task; the old card is marked done and stays as the new card's history. Rewrite count carries over unchanged. |
| 18 | Keep as is | A tray card written less than 15 hours ago can go back on today's board unchanged. |
| 19 | Pointing the chat at a card | Highlighting text on a card opens a small box that sends a chat message with the card and the highlighted text attached. |
| 20 | Timer start | Going to an open step starts the 5 minutes on its own after a 10 second count; clicking during the count holds it off. |
| 21 | Context for Claude | Each card has an optional context field, written by Claude when it tidies a long dump line, and edited in the delegation step. Claude sees it on every call and saves lasting definitions from it to memory. |
| 22 | Done, next step | A card that was one step of a bigger task is finished with "Done, next step": he types the next step, and the new card descends from the old one. The bigger task is not stored. Mine by default, hand off on request. Shows now, later today, or in the tray on a later day. Rewrite count carries over unchanged. |
| 23 | Upcoming page | Sleeping cards are listed on their own tab, where he can move the day, bring one to today, or drop it. The chat agent does not see them. |
| 24 | Visual theme | Morning paper (section 6.3). Matrix labels straight across, descriptive corners, larger important and hated corner drawn without changing stored positions. Themed date picker replaces native date inputs. |
| 25 | Do different day | Setting a step aside means picking the day it comes back (Tomorrow first). The card sleeps until then, shows on Upcoming, and wakes into the tray where it can be kept as is. Each move is counted and shown to Claude. Steps have no waiting state. |
