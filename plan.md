# Kickstart: plan and design record

This file is the source of truth for what Kickstart is and why it is built the way it is. It was produced from a design interview with Nanya on 2026-11-11. Read it before changing anything, and update it when a decision changes. Each decision is also logged, with the section that holds it, in `decisions.md`.

## 1. Purpose

Kickstart is a daily activation tool. Each morning Nanya lists the things he does not want to do but should, sorts them quickly, and gets a plan where every item ends in a ready to fire first action.

The problem it solves is mostly activation failure (knowing what matters and still not starting), with a smaller slice of triage failure (not knowing what to do first or what to hand off).

It is NOT a long lived todo list. He has other apps for that. Cards are meant to expire.

**Success metric:** the first dreaded task gets started within 15 minutes of finishing the morning ritual. Starting the 5 minute timer counts as starting.

**Time budget:** the whole morning ritual must take under 5 minutes.

## 2. The daily flow

### 2.1 Morning ritual (four steps, then the plan)

1. **Clear the Expiring tray.** Cards left over from the previous session (see section 4). Skipped when the tray is empty.
2. **Dump.** Type one task at a time, with as much background as he likes, into a box that grows with the text (up to about 260px, then it scrolls). Enter makes a new line; Cmd+Enter (Ctrl+Enter off a Mac) or the Add button adds the card. The Add button is the way on a phone. Text still in the box when he leaves the step counts as a task, so nothing typed is lost.
   * **Tidying.** A line of 10 or more words, or one with parentheses or brackets, goes to Claude Haiku 5.5 (`tidyCard` in `src/ai/small.ts`, low effort, sent only about me, the roster, learnings, and the card's earlier titles and context when it has any, so "put it up" gets a title that names what "it" is). It returns a clear title starting with a verb, with no word limit (being easy to understand matters more than being short), and context written as plain sentences that make sense alone, combining facts from inside and outside the brackets: "Jordan Lee (swim coach)" becomes "Jordan Lee is the coach at the swim club." A shorter plain line is kept exactly as typed, with no call. A call that fails or runs past 12 seconds leaves the line as typed and says why under the card, with "Try again". The prompt has no word limit, since a number becomes the length to aim for; its examples vary in length instead. It leaves out the general product description, which made Claude draft messages in the context.
   * While Claude works, the card shows a spinner and "Claude is writing a short title and moving the details into context" in the dump list, "Claude is summarizing this card" on the matrix, and a disabled context field in the delegation step. The working state lives in memory only; a reload leaves the card as typed.
   * The typed line is kept in the card's history ("Summarized by Claude"). If he retitles the card before Claude answers, his title stands and the answer is dropped. A new title typed over a card follows the same rule: 10 or more words, or brackets, and it is tidied too. Without an API key, or when the call fails, the card keeps its text as typed.
   * Cost: one Haiku call of roughly 1,500 tokens in and 200 out per long card, about $0.0003.
3. **Matrix.** Drag every card onto ONE 2x2 matrix.
   * X axis: aversion, how much he does not want to do it (left is low, right is high).
   * Y axis: importance (bottom is low, top is high).
   * Positions are continuous (stored as 0 to 1 on each axis), not just a quadrant.
   * A dropped card lands centered on the point where he let go. A card that would spill past the field's edge is nudged just inside. A drop outside the field leaves the card where it was.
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

Then he presses the plan button and Claude builds the plan.

A **ritual clock** is shown at the top of the ritual. It starts on the first keystroke or card move of the morning, counts up against the 5m budget (it turns red past it), and stops when the first plan is built. The final time is shown beside the plan.

The clock counts only time the page is open and visible. It pauses when the page is hidden or closed and resumes from the saved total when the page is visible again, including after a refresh. A tick that arrives more than 5 seconds after the previous one (laptop sleep) counts nothing. The running total is saved when the page hides, when the plan is built, and after every 20 seconds of counted time. Durations read as "45s" under a minute and "5m 30s" from a minute up.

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
* A card that has been rewritten repeatedly (see lineage in section 4.3) gets called out: hand it off or drop it.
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
* **Coming change:** section 9 saves unanswered suggestions for the next morning, adds Reword, and brings suggestions to the tray. Until it is built, the rules below hold.
* **What comes next after Done.** Finishing any step (Done, It's done, Already done) asks Claude what could come next, and the stage shows one to three suggestions, each with a title, a day, and Add. He picks one with a click on Add, and the plan goes on. The others are discarded.
  * **The day can be changed.** Each suggestion starts on the day Claude prefers. Clicking it opens the `DatePicker` (today or later). Picking a day changes only that suggestion and does not add it. "Now" goes right after the finished card, "Today" at the end of today's plan, and a later day sleeps until then.
  * **Type my own** opens a form with an EMPTY field, When, and Hand this off. **Nothing more** moves on. Both work while Claude is still thinking. Going to a step in the plan list also leaves the suggestions behind.
  * **Silence is normal.** Claude returns nothing when the task is simply finished, and the screen is skipped. Made up steps would turn the app into a long lived todo list.
  * **Done may cover only part of it.** Claude takes the title at its word, unless the card names something that could have stopped it (a daily limit, a retry, a reply to wait for). Then the first step checks whether it went through or tries again, and steps that need it to have worked are left out. Finishing the prep for a talk leads to the talk, never to what comes after it.
  * **No filler, and no private facts passed on.** No writing down what happened, saving a record, or rereading his own finished work. Never a step that shows reviews, ratings, or pay to a report or a coworker.
  * **A message to a person on the roster always gets a check in**, two working days later unless Claude picks another day. "Done" may mean the message was sent or that they answered, so Claude can offer a step for each. The check in is a card of kind `followup`, so the tray treats it like any follow up.
  * **Timing.** One call, when he presses Done. Nothing is asked for ahead of time and nothing is saved. Claude gets 12 seconds. On a timeout, an error, or no API key the screen is skipped, except that a message to a person on the roster shows the check in the app writes itself. A refresh loses the suggestions; "Next step" on the done card asks again.
  * **Undo** shows after an Add until he starts or finishes something. It removes the new card and brings the suggestions back.
  * Dropped cards, cards cleared from the tray, and cards finished through chat get no suggestions.
* **How a next step is made**, suggested or typed:
  * The new card descends from the finished one (`parentId`) and keeps its matrix position, context, and rewrite count. The finished card is recorded as "Done, continued with a next step" and shows in the new card's history. The bigger task itself is never stored.
  * A long typed next step is tidied like a long dump line (section 2.1), with a 12 second limit. While Claude works, the stage shows the title dimmed with "Claude is shortening this step into a title and context", and the 10 second count waits. The step text takes the short title. On failure or timeout the card keeps the line as typed and the stage says why. The ready action is written after tidying, from the short title.
  * **Shorten title.** A link next to History on the stage, for a title of 10 or more words, or with brackets, that Claude did not write. It runs the same tidying with the same busy stage. The 10 second count stops and starts over after, or stays off if he had held it off; a running 5 minutes keeps running. The first 5 minutes text is not rewritten.
  * **Ready action.** Every next step shown today gets one from Claude, written after tidying. While Claude writes, the stage shows the slot it will fill ("First 5 minutes", "Message for Priya", "Prompt for Work AI") with a spinner, and the 10 second count waits.
    * His own task is the default: Claude writes the first 5 minutes for the timer step, with a 12 second limit. On failure, timeout, or no API key, the step stays a timer on the title, with no error shown.
    * "Hand this off" (a person, Work AI, Personal AI): Claude writes the message or prompt. If that fails, the timer step stays and the error is shown.
    * A step saved for a later day gets its ready action from that day's plan.
  * **When.** Now: the card takes the place after the finished one and shows on the stage, with the usual 10 second count. Later today: it goes to the end of the plan and the stage moves on. Tomorrow or a picked date: it sleeps until that day and comes back in the tray (section 4.2).
  * Any running clock on the finished card stops.
  * A done card opened from the plan list offers "Next step", which asks for suggestions.
  * "Nothing more, it is finished" closes the form and leaves the card done.
* **One click hand off.** "Copy prompt" (or "Copy message") copies the draft as it stands in the box and moves the step to the end of today's plan, so the next step comes up. The card stays open until he marks it done when the result comes back, from the plan list or when the step comes around again. The button then reads "Copy again". Done sits beside it.
* **The plan follows the board.** Once the plan exists, every active card on today's board has a step. A card that lands on the board later (a tray exit, a new dump line, Bring to today, a restore from the Archive) gets a placeholder 5 minute step at the end of the plan. A card that leaves the board (removed, moved to a later day) loses its step. The rule lives in `syncSteps` in `src/lib/planSteps.ts`.
* **Cards added from the plan list** ("Something else came up") are slotted into the current plan by Claude without regenerating it or touching finished steps. A long one is tidied first (section 2.1), so Claude places it by its short title; the plan row reads "Claude is shortening this" meanwhile.

### 2.4 Chat agent

* The agent is an **editor**, not an advisor. It has tools that act on the app: reorder the plan, rewrite a draft message or prompt, change a card's delegation target, shrink or split a card, add a card, mark things done or dropped, finish a card and add its next step ("done, next is X"), and write to memory.
* Changes apply immediately. Affected items flash so he sees what moved. There is a one step undo.
* **Claude never sends anything anywhere.** Messages and prompts are always copied and pasted by Nanya.
* **Pointing at a card.** Highlighting text on a card (its title, the reason, or the action text in the focus view; any step can be opened there from the plan list) brings up a small box beside the selection with a one line input. The box appears without taking focus, so the highlighted text can still be copied. Sending opens the chat tab and attaches a reference to the message: the card, the field, and the exact highlighted text. The transcript shows the quote above the message. Claude gets the reference with that turn and with every replay of it, and edits only the highlighted part when asked for a change.
* Context given to the agent: today's board, the plan, the Expiring tray, each card's rewrite count and earlier text, and the memory page.
* The conversation resets each day along with the board.

## 3. Work versus personal

* The built in Claude sees everything, including work task details. This was an explicit decision by Nanya (option 1 of 3). There is no confidentiality filter and no "headline only" rule.
* The Work AI target exists purely for routing: his work AI has more context, skills, and abilities for work tasks, so those tasks produce a prompt that he pastes into it. It is not a security boundary.
* For work tasks the output must be JUST the prompt, clean, ready to paste.

## 4. Across days: the Expiring tray

Kickstart does not carry tasks forward on the board. Rules, evaluated every time the app opens on calendar day D (local time):

1. Any card that entered the tray on a day before D is **archived** (soft delete, recoverable from the Archive page).
2. Any unfinished card from a board before D is moved to the **Expiring tray** and stamped with D.
3. Any sleeping card whose wake day is D or earlier is moved to the tray and stamped with D.
4. Any finished card (done or dropped) from a board before D is archived, so the board starts clean.

Every rule reads the state from before this open. The rules live in `rollover` in `src/lib/rollover.ts`.

Consequence: a card from day X, with the app untouched on X+1, lands in the tray on X+2 and is archived on the next open after that. Missed days never cost a card. Every card gets exactly one session of visibility in the tray.

### 4.1 Getting a card out of the tray

| Card in the tray | Exits |
| --- | --- |
| His task | Done, Drop, Keep but smaller, Keep as is (only when written under 15 hours ago), Hand it off, Turn into a new task |
| Delegated task (a person, Work AI, or Personal AI) | Done, Drop, Keep, Follow up, Turn into a new task |
| Task saved for a later day (a next step with a date, or Do different day) | The exits of his task or a delegated task, with Keep as is reading "Add to today" and offered at any age |
| Follow up that came due | It came back, done; Follow up; Turn into a new task |
| "Did they respond?" check | They responded, done; Nudge again; Turn into a new task |

A card left in the tray archives on the next open. The table lives in `trayExits` in `src/lib/rollover.ts`.

* **Keep, but smaller.** He rewrites the task smaller, sized to finish by end of day, then places it fresh on the matrix. The old text is shown above an EMPTY field (not prefilled, or he would just press enter). "Shrink it for me" asks Claude for a smaller version he can accept or edit. The rewrite count goes up by one. His line is often written against the old title ("just the intro"), so Claude Haiku 5.5 (`tidyCard` with the earlier titles and the card's context) rewrites it as a title that reads on its own while keeping the smaller scope, and moves leftover facts to the context. His typed line stays in the card history. While Claude works the card shows as busy; on failure or after 12 seconds the line stays as typed.
* **Keep as is** (or Keep, or Add to today). The same card goes back on today's board with its text, matrix position, delegation answers, lineage, and rewrite count unchanged. A delegated task skips the smaller rewrite because its size is not what held it up. A task saved for a later day was written for the day it wakes.
* **Hand it off.** He picks a delegation target; no rewrite needed. A copy goes on today's board as a handoff.
* **Follow up [today].** The word "today" is clickable and opens a date picker.
  * Today: a small new card ("Check in with X about Y") goes on today's board, no rewrite required.
  * A later date: the app shows a hint to schedule a send later message to that person right now, for that date or the day before, with a drafted check in message ready to copy. Then:
    * "Scheduled it": the card sleeps and comes back in the tray **the day after the scheduled send date**, asking "Did they respond?".
    * "Just remind me": the card sleeps and comes back in the tray on the chosen date as a follow up.
* **Turn into a new task**, for when the old card is finished and has left new work behind. The old text is shown above an EMPTY field where he types the new task. The new card goes on today's board as a plain task, unplaced and with delegation unanswered, so it runs through the matrix and delegation steps. A long line is tidied like a dump line (section 2.1). The old card is marked done, recorded as "Done, turned into a new task", with its text and delegation details intact. The new card descends from it (`parentId`) and carries its rewrite count unchanged. A next step after Done (section 2.3) is the same move on the same day.

### 4.2 Sleeping cards and the Upcoming page

Sleeping cards are the only future dated items in the app: follow ups, next steps saved for a later day, and steps moved with Do different day. Each wakes into the tray on its day. The chat agent does not see them.

**The Upcoming page** lists every sleeping card, grouped by the day it wakes, soonest first. Each row shows the title, whether it is a next step, a follow up, or a check for a reply, who it is handed to, and its History. Exits:
* A date control moves the wake day to any later day.
* "Bring to today": a next step goes on today's board as is; a follow up becomes today's "Check in with X about Y" card, as "Follow up today" does in the tray.
* "They replied" (follow ups only): archived as "They replied".
* "Drop": archived as "Dropped before its day".

### 4.3 Lineage and card history

**Lineage:** a rewritten card remembers which card it descends from and how many times it has been rewritten. Claude gets both, so the plan can say "this is your third rewrite of the same thing, hand it off or drop it." Without it, rewriting is a loophole. A card also counts how many times it was moved to a later day (Do different day, or a new date on the Upcoming page), and Claude gets the same push to hand it off or drop it.

**Card history:** every earlier version of a card's text stays recoverable, so a detail written on the first version (a phone number, a name) survives a smaller rewrite.

* A tray action that makes a new card (keep smaller, hand off, follow up, turn into a new task) retires the old card and points the new one at it with `parentId`. The archived ancestors of the live cards are loaded when the app opens.
* An edit in place (retitling a card in the dump list, the chat agent shrinking or rewording a card, or Claude tidying a long dump line) records the replaced text on the card itself in `revisions`.
* `cardHistory` in `src/lib/history.ts` merges both into one list, newest first: the text, when it was current, what happened to it, and where an ancestor stood (for example "handed to Work AI"). A version whose words the next version still carries is left out.
* A card with earlier versions shows a quiet "History" control in the tray, the focus view, the plan list, the Upcoming page, and the Archive page. Opening it lists the earlier text, selectable for copying.
* Claude sees up to three earlier titles per card in its context.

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
| Hosting | GitHub Pages, deployed by a GitHub Action on push to main | Requested by Nanya |
| Auth | Firebase Authentication, Google sign in | Same data on work laptop and personal laptop |
| Data | Firestore | Synced across devices |
| Security | Firestore rules lock every document to the signed in user's own uid | Single user app |
| LLM | Claude only, called directly from the browser | Quality matters |
| API key | Nanya's own Claude API key, stored in his Firestore user document, entered once in settings | No server to hold a secret |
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
  title
  note                for a follow up, the task it follows up
  context             background for Claude, kept out of the title
  kind: task | followup | responseCheck
  status: active | done | dropped | expiring | sleeping | archived
  boardDay            YYYY-MM-DD, the board this card belongs to
  createdAt           when its text was written (a handoff copy keeps the original's)
  x, y                0..1 matrix position (x aversion, y importance), null if unplaced
  target: person | workAi | personalAi | none | null
  personId, how, confidence (low | medium | high)
  expiringSince       day it entered the tray
  wakeDay             the day a sleeping card wakes; kept while it sits in the tray, which is how
                      a task saved for a later day is told apart from one left on an earlier board
  moves               how many times he moved it to a later day
  parentId, generation   lineage for rewritten cards
  revisions: [{ title, note, at, reason }]   text replaced by an edit in place, oldest first;
                      at is when it was replaced, reason is edit | chat | followUp | tidy
  startedAt, completedAt
  endedAs             what became of it, shown on the Archive page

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
src/lib/rollover.ts       the Expiring tray rules and each tray card's exits (pure, unit tested)
src/lib/cards.ts          card transitions: make, finish, archive, successor, back to the board, sleep
src/lib/planSteps.ts      plan step edits and keeping the plan in step with the board
src/lib/ritualClock.ts    ritual clock arithmetic and duration format (pure functions, unit tested)
src/lib/history.ts        a card's earlier versions from its ancestors and revisions (pure, unit tested)
src/lib/nextOptions.ts    suggested next steps: checking what Claude returns, days, the built in check in (pure, unit tested)
src/lib/dates.ts          local calendar day helpers
src/lib/chatRef.ts        card references for chat: locating a highlight, the block Claude reads (pure, unit tested)
src/store/storage.ts      storage interface, Firestore and local storage backends
src/store/app.ts          app state and all actions (zustand)
src/ai/client.ts          Claude client (browser, user's key)
src/ai/context.ts         builds the context block sent with every call
src/ai/plan.ts            plan generation (rule C)
src/ai/chat.ts            chat agent with board editing tools
src/ai/small.ts           shrink a card, suggest next steps, draft a handoff or a check in message, consolidate memory
src/components/           SignIn, Ritual steps, Matrix, Focus view, Timer, side panel, Chat, Settings, Upcoming, Archive, DatePicker
src/components/*.browser.test.tsx  layout tests in headless Chromium (Vitest browser mode): long card titles stay inside the dock and the field
firestore.rules           security rules
.github/workflows/deploy.yml   build and deploy to GitHub Pages
```

### 6.3 Visual design: Morning paper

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

* Second matrix (importance by ease of delegation): rejected. Importance would be placed twice, and a position on a delegability axis does not say who the task goes to, which is the fact the plan needs.
* Learning from diffs of hand edited drafts: rejected in favor of the memory approach (section 5).
* Confirmation prompts on every agent edit: rejected; undo covers it.
* Carrying cards over in their old matrix position with an age badge: rejected in favor of the Expiring tray.
* Fresh board each day with retyping: rejected.
* Gemini through Firebase AI Logic: rejected; Claude only.
* A Cloud Function proxy for the API key: rejected; it needs the paid plan and the app stops being static.
* Next.js on AWS Amplify: rejected as unnecessary for a static app.
* Phone tuned layout: deferred.

## 9. Decided, not built yet: next steps in the morning

Decided with Nanya on 2026-12-31. When it is built, move these rules into sections 2.1, 2.3, 4, 4.1, 6.1 and 6.2 and delete this section.

**Goal:** a suggestion he never answered comes back the next time he opens the app, and a leftover task he marks done in the tray gets suggestions too. Each finished task leads to ONE best next step.

### 9.1 Answering a set of suggestions

The suggestions for one finished task are a set. These rules hold on the stage and in the tray.

* **Add** takes one suggestion and dismisses the rest of the set. Picking one says the others are not the best next step, and finishing it brings new suggestions.
* **Nothing more** dismisses the set for good.
* **Reword** opens the title in a field, filled with the current text. The new wording is saved on the suggestion. On Add, a reworded title is tidied by the usual rule (10 or more words, or brackets, section 2.1). A title he did not reword is Claude's and is never tidied. A reworded check in stays a check in.
* **Type my own** and changing the day work as they do now.
* **Ask me next time** (new, stage only) keeps the set for the next morning and brings up the next step in the plan. It works while Claude is still thinking.
* A set also stays unanswered when he goes to another step, or closes the app with the options showing. If Claude answers after he moved on, the answer is saved. If he closes the app before Claude answers, there is nothing to save.

### 9.2 The tray step

"Clear the tray" has two parts, leftovers first. It shows when either part has something, and its count covers both.

**Left over from last time.** Pressing Done (or "It came back, done", or "They responded, done") asks Claude for next steps and shows them inside the same card. While Claude thinks, the card says so and he can keep clearing the others. When there is nothing to suggest, the card just says it is done. Dropped cards get none.

**Next steps from what you finished.** Every unanswered set from an earlier day, grouped under the finished task and the day it was finished, newest first. All of them show, with no limit. "Dismiss all" clears the list.

* **Every set shows on the next open, whatever its dates.** He never acknowledged the suggestion, so he never agreed to its date either. "Now" reads as Today, and so does a day that has passed. A later day keeps its date.
* **Add** on Today puts the card on today's board. On a later day it sleeps until then and shows on Upcoming.
* **One morning only.** A set he leaves is gone on the next day he opens the app. Days the app is not opened never cost a set, as with the tray.
* A set from a leftover finished in the tray and left unanswered shows once more, on the next open.
* A card added here keeps the finished card's matrix position and is his own unless the suggestion hands it to someone. He can change both in the later ritual steps. Its ready action comes from the plan, or is written right away when today's plan already exists.

**"Turn into a new task" is removed.** Done followed by "Type my own" does the same job.

### 9.3 How it fits the code

* The finished card gains `next?: { options: NextOption[]; shownDay?: Day }`, so a set survives a refresh and shows on both laptops. It is removed once the set is answered.
* `rollover` keeps a finished card that has an unanswered set: with no `shownDay` it is stamped with D and stays loaded; with a `shownDay` before D it is archived without its set. As with the other rules, each card is judged on its state before this open.
* Still one Claude call per Done, and none in the morning. "Next step" on a done card shows its saved set when there is one, and asks Claude only when there is not.
* The offer is keyed by card instead of a single one on the stage, since several tray cards can be waiting on Claude at once.
* `trayFinish` with done asks for suggestions. `trayConvert`, `ConvertForm`, and the `convert` exit are removed. Old cards keep "Done, turned into a new task" in their history.

### 9.4 Tests

Add clears the rest of the set; Nothing more clears it; an unanswered set shows on the next open after skipped days and is gone on the open after that; a late answer is saved; past days read as Today and later days keep their date; Done in the tray asks and two cards can wait at once; a long reworded title is tidied and an unchanged one is not; "Next step" reuses a saved set; the tray step shows with only suggestions.
