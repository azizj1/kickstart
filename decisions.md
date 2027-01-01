# Kickstart: decision log

One row per decision, in the order they were made. The plan.md section named in each row holds the current rule. When a decision is made or changed, add a row here and update that section of `plan.md`.

| # | Question | Decision | plan.md |
| --- | --- | --- | --- |
| 1 | Triage or activation? | Mostly activation, some triage. Ritual under 5 minutes. Every task ends in a ready action. 5 minute starter timer. | 1 |
| 2 | Work content boundary | Built in Claude sees everything. Work AI is routing only. | 3 |
| 3 | How a static site calls the LLM | Own Claude API key in Firestore, direct browser calls. | 6 |
| 4 | Second matrix | Dropped. | 8 |
| 5 | Delegation capture | One tap target, then "How?" and confidence for delegatable cards. Claude may challenge two Can't delegate cards. Delegation pass comes after the matrix. | 2.1, 2.2 |
| 6 | Ordering rule | Rule C: handoffs, one hard start, momentum, verdicts. | 2.2 |
| 7 | Unfinished tasks | Expiring tray with archive on the following open; keeping requires a smaller rewrite; lineage tracked. | 4 |
| 8 | Delegated cards next day | Tray with done, drop, keep (no smaller rewrite), "follow up [date]", and turn into a new task; send later hint; "did they respond?" card the day after a scheduled send. | 4.1 |
| 9 | Chat agent power | Editor with immediate changes and undo; daily reset. | 2.4 |
| 10 | Standing context | Settings plus learning memory. | 5 |
| 11 | Memory visibility | One visible, editable page; Claude writes only its part plus roster additions; size capped. | 5 |
| 12 | Plan screen | Focus view, one step at a time. | 2.3 |
| 13 | Stack | React, TypeScript, Vite, GitHub Pages. | 6 |
| 14 | Name and location | Kickstart, in `~/projects/kickstart`. | |
| 15 | Ritual clock | Counts only time the page is open and visible; a refresh resumes from the saved total. Durations read as "5m 30s". | 2.1 |
| 16 | Card history | Every earlier version of a card's text stays recoverable and shows behind a quiet History control. | 4.3 |
| 17 | Turn into a new task | Any tray card can become a new task; the old card is marked done and stays as the new card's history. Rewrite count carries over unchanged. | 4.1 |
| 18 | Keep as is | A tray card written less than 15 hours ago can go back on today's board unchanged. | 4.1 |
| 19 | Pointing the chat at a card | Highlighting text on a card opens a small box that sends a chat message with the card and the highlighted text attached. | 2.4 |
| 20 | Timer start | Going to an open step starts the 5 minutes on its own after a 10 second count; clicking during the count holds it off. | 2.3 |
| 21 | Context for Claude | Each card has an optional context field, written by Claude when it tidies a long dump line, and edited in the delegation step. Claude sees it on every call and saves lasting definitions from it to memory. | 2.1, 5 |
| 22 | Done, next step | A card that was one step of a bigger task is finished with "Done, next step": he types the next step, and the new card descends from the old one. The bigger task is not stored. Mine by default, hand off on request. Shows now, later today, or in the tray on a later day. Rewrite count carries over unchanged. | 2.3 |
| 23 | Upcoming page | Sleeping cards are listed on their own tab, where he can move the day, bring one to today, or drop it. The chat agent does not see them. | 4.2 |
| 24 | Visual theme | Morning paper, chosen 2026-11-14 over all dark and a tidied current look. Matrix labels straight across, descriptive corners, larger important and hated corner drawn without changing stored positions. Themed date picker replaces native date inputs. | 2.1, 6.3 |
| 25 | Do different day | Setting a step aside means picking the day it comes back (Tomorrow first). The card sleeps until then, shows on Upcoming, and wakes into the tray where it can be kept as is. Each move is counted and shown to Claude. | 2.3, 4.2 |
| 26 | The plan follows the board | Once the plan exists, every active card on today's board has a step: a card that lands later gets a placeholder 5 minute step at the end, and a card that leaves the board loses its step. Decided 2026-11-15. | 2.3 |
| 27 | Tidying a next step | A long "Done, next step" line is tidied like a dump line. The stage shows it as busy and holds the count until Claude answers. Tidying gives up after 12 seconds and keeps the line as typed. Decided 2026-11-16. | 2.1, 2.3 |
| 28 | Ready action for a next step | Every "Done, next step" shown today gets its ready action from Claude after tidying: the first 5 minutes when it is his own, the message or prompt when handed off. The stage shows that slot with a spinner and holds the count. His own first step gives up after 12 seconds and stays on the title. Decided 2026-11-16. | 2.3 |
| 29 | Titling a smaller rewrite | Keep, but smaller always sends his line, the earlier titles, and the card's context to the tidy model, which writes a title that reads on its own at the smaller scope. Decided 2026-12-09. | 4.1 |
| 30 | Where a dropped card lands | Centered on the release point, nudged inside only when it would spill past the field's edge. Decided 2026-12-09. | 2.1 |
| 31 | When a line is tidied | From 10 words (was 20), or with brackets. Claude's title has no word limit (was 12): being easy to understand matters more than being short. It now also covers a title typed over a card, Turn into a new task, and Something else came up. Cards the chat adds or renames are left alone. Decided 2026-12-26. | 2.1, 2.3, 4.1 |
| 32 | How a title is written | Claude reads the card's earlier titles whenever it has any, not only for Keep, but smaller. The prompt says what to leave out and shows examples of different lengths, with no word limit and no product description. Checked on 28 of his real tasks. "Use the shortest wording" was tried and dropped: it made a task lose its subject. Decided 2026-12-26. | 2.1 |
| 33 | Shorten title, and showing why it failed | A link on the stage tidies a long title on demand. When tidying fails, the stage and the dump list say why, since a silent failure looked like a card that was never tidied. Without an API key only the link reports it. Decided 2026-12-26. | 2.1, 2.3 |
| 34 | Suggestions after Done | Finishing any step shows one to three suggested next steps right away; one tap on Add confirms one. Nothing to suggest skips the screen. A finished message always offers a check in. Decided 2026-12-29. | 2.3 |
| 35 | One Done button | "Done, next step" is removed. Done covers it, and "Type my own" opens the same form. Replaces the button in 22. Decided 2026-12-29. | 2.3 |
| 36 | Date on a suggestion | Each suggestion starts on Claude's preferred date, and he can change it before adding. Picking a date does not add the card. Decided 2026-12-29. | 2.3 |
| 37 | When suggestions are asked for | Once, when he presses Done, and never saved. Asking ahead when the 5 minutes start was rejected: the clock often runs on a task he finishes another day, and keeping saved suggestions correct is not worth it. Decided 2026-12-29. | 2.3 |
| 38 | What a good suggestion is | Rules added after running the prompt on all 58 of his real tasks: check a named blocker first, prep leads to the event itself, no filler, never pass private facts about people on. The built in check in needs a named person. Decided 2026-12-29. | 2.3 |
| 39 | Unanswered suggestions | Saved on the finished card and shown the next time he opens the app, whatever their dates, for one morning, with no limit on how many. "Ask me next time" puts a set off. Replaces "never saved" in 37; it is still one call per Done. Decided 2026-12-31. | 4.4 |
| 40 | One best next step | Adding one suggestion dismisses the others from that task. Finishing the added one brings new suggestions. Decided 2026-12-31. | 2.3 |
| 41 | Reword | A suggestion can be reworded before adding, and a long rewording is tidied. Decided 2026-12-31. | 2.3 |
| 42 | Done in the tray | A leftover marked done gets suggestions inside its card, without blocking the others. "Turn into a new task" is removed, since Done and "Type my own" do the same. Replaces 17. Decided 2026-12-31. | 4.4 |
| 43 | Reframe tip | One tip a day, floating in the bottom right corner and dismissable, about the hard start (the first step when there is none). The app picks the kind at random, never the same one twice in a row, and Claude writes it about that card in the plan call. A "get to" line on the stage and a CEO question on Do different day were rejected. Decided 2026-12-31. | 2.3 |
| 44 | How a tip is written | "Get to" and "Which would you regret?" are statements about what he has and what he could lose. "A CEO for the day" and "You, a year from now" are questions only, because he owns an answer he came up with himself. Each kind has good and bad examples in the prompt. No made up facts. Decided 2026-12-31. | 2.3 |
| 45 | Tips center on him | A tip says what he gains, how he will be seen, and what he could lose, with the fear named plainly. The CEO tip pushes toward high agency. Decided 2026-12-31. | 2.3 |
| 46 | Tips get their own call | Moved out of the plan prompt, which is back to what it was. Sharing it did not change plans in a test on 11 of his real days, but it added about 3 seconds and tied every tip edit to the plan. Decided 2026-12-31. | 2.3 |
| 47 | Four tips and an arrow | Claude writes all four kinds for the one card, and an arrow flips through them. Checked on 12 of his real tasks: each kind makes a different point. Replaces "one tip a day". Decided 2026-12-31. | 2.3 |
| 48 | Model | Opus 5.6 is the default, and the menu offers the 5.6 models instead of 5.5 (Haiku has no 5.6). An account with a saved model that is gone from the menu moves to the default. Decided 2026-12-31. | 6 |
| 49 | Chat prompt fixed within a turn | The system prompt is built once per chat message, and the edited board goes back to Claude in the tool result. Rebuilding it after each tool call made the API reject Claude's earlier thinking, so an error showed under edits that had worked. Dropping the rejected thinking was the other option, but it loses Claude's reasoning mid turn. Decided 2027-01-01. | 2.4 |
| 50 | Tips float on a phone too | On narrow screens the tip is pinned to the bottom edge over the page, where it used to sit in the page as a card. It hides while he types. Decided 2027-01-01. | 2.3 |
