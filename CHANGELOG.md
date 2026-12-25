# Changelog

Korev shows the section of each version in its "What's new" window, and korev.ai/changelog shows every version, so write for the people who use Korev. Under each version, write a one-sentence summary, then a `### New` list and a `### Fixed` list. Leave out a list that has no entries. Start each entry under New with a short bold title, such as `**Grid view.**`. An entry goes under Fixed when it describes something that did not work before.

## [Unreleased]

The Pull requests page now opens on what needs your review, and explains pull requests without leaving the list.

### New

- **Explain from the list.** **Explain** on the Pull requests page now works in the background, so you can start several in a row. The button changes to **Open explanation** when an explanation is ready.
- **Needs review comes first.** After a restart, the Pull requests page shows only the pull requests that wait for your review. **All** and the other views are one click away.

## [0.54.0] - 2026-12-22

Korev now asks before it runs a command that a repository added or changed, and it keeps the branch of an archived workspace until its work is merged.

### New

- **Korev asks before a repository runs commands.** When a file in a repository, such as `.korev/settings.toml`, adds or changes a setup, run, archive or check command or an environment variable, Korev shows it to you and waits. Choose **Allow and run**, **Don't run** or **Decide later**. Korev asks again only when something changes. Commands that your repositories have when you update are allowed, and commands that you type in Korev never ask.

### Fixed

- **Delete branch on archive** now deletes a branch only when its work is merged and the workspace has no uncommitted changes. Otherwise Korev keeps the branch and tells you why. Before, it could delete work that nobody had merged.
- When a pull request goes into a merge queue, Korev no longer says that it is merged.
- Korev no longer merges a pull request into the branch of another pull request when GitHub does not show the two as a stack. It asks you to merge the lower one first.
- When a workspace or a question cannot start because of an error, Korev shows the error and gives your text back. Before, the text was lost.
- Korev saves the last messages of every chat before it quits.
- The Changes tab shows new changes at once. Before, it could say "No changes yet" for up to four seconds.
- A comment on a removed line of a pull request now shows at that line in the Changes tab.
- Files with letters such as "ç" in their name now show the correct name in the Changes tab and in explanations.
- When an explanation cannot update, Korev no longer shows the old text next to the new changes.
- Links are easier to read with a light accent color, such as yellow, in light mode.
- Escape in an open menu in Settings closes only the menu. Before, it also closed Settings.
- Enter in the command palette no longer adds a line break to the message box of the page that it opens.

## [0.53.1] - 2026-12-18

Lane coordinators now archive themselves, and a failed setup script no longer marks the workspace as needing you.

### Fixed

- When you archive the last lane of a plan, Korev also archives the workspace that coordinated the lanes. It follows the repository's **Archive on merge** setting and the workspace's **Keep after merge**.
- A failed setup script no longer puts the workspace in **Needs you** or shows red text in the sidebar. The terminal's **Setup** tab shows the error, next to **Rerun setup**.

## [0.53.0] - 2026-12-17

Workspaces can now run unattended, from a queued task to a draft pull request, while you are away.

### New

- **Unattended tasks.** Turn on **Unattended** in New workspace, and Enter adds the task to a queue instead of opening it. Korev starts the next queued task when fewer unattended workspaces run than **Unattended workspaces at once** allows. The command palette, the Queue page, automations and plan lanes can queue tasks too.
- **Run unattended.** Choose **Run unattended** in the **Agent review** menu, and the workspace goes from the task to a draft pull request without stopping for you. It skips plan mode, decides questions by itself and lists its choices in `.context/decisions.md`. When the agent hits a usage limit, Korev continues the run one minute after the limit resets.
- **Goal mode.** An unattended workspace with a goal keeps working, one turn after another, until the agent says the goal is done or 20 turns pass. The board shows how many turns it has used.
- **Check before agent review.** Set `[workflow] check` for a repository, for example `npm test`, and Korev runs it before each agent review round. When it fails, the builder gets the output and fixes it, up to 3 times.
- **Codex reviews its own escalations.** When Codex needs to leave its sandbox, for example to write outside the workspace, its own auto-reviewer decides. Turn this off in Settings → Agents to deny these requests instead.
- **Attachments when you start from the phone.** New workspace and Ask a question on the phone have an **Attach** button for photos and files.
- **Pull request stacks on the board.** When a workspace has a stack of pull requests, **By task** shows each one in its own row under the workspace, from the bottom of the stack up, with its own stages and next step. Click one to open the workspace on that pull request.

### Fixed

- A slow scroll in the phone chat no longer opens the actions of the message under your finger.

## [0.52.0] - 2026-12-14

The Board can now show your work by task, and a second agent can review a build before you open a pull request.

### New

- **Board by task.** The Board has a new **By task** layout. Each task is a box, and each workspace of the task is a row of stages: Plan, Build, To test, PR checks, PR review, Ready to merge and Merged. The stage the workspace is at now is highlighted, and amber when it needs you. Lanes hang from the planning workspace that split them off, and a stacked pull request hangs from the one it is stacked on. Choose **Show on board** in the menu of a folder or a linked group to jump to its task.
- **Agent review.** Turn on `[workflow] agent_review` for a repository, and the build of each plan you approve gets a review from a second agent before you open a pull request. Blocking findings go back to the builder, for up to 2 review rounds. You get one notification when it ends, with the reason. **Agent review** in the workspace header runs or pauses it. Try it alone with `.korev/settings.local.toml`.

## [0.51.0] - 2026-12-14

Agents can now send a message to any open workspace, not only to the workspaces in their run.

### New

- **Send a message to any workspace.** `korev send --to <workspace name>` now reaches any open workspace, also when the agent is not in a run. Before, Korev refused with "You are not part of any run." If two repositories have a workspace with that name, Korev picks the one in the repository of the sender.

## [0.50.0] - 2026-12-11

The planning chat now coordinates the lanes of a plan, you can pick a Claude account for a new workspace or Ask, and each agent message shows its time.

### New

- **Pick a Claude account for a new workspace or Ask.** The **New workspace** (⌘N) and **Ask** pages now have the Claude account button next to the effort, once you have added a Claude account. The workspace or Ask starts on the account you pick, and the model menu lists the models of that account. **Start workspace** in an Ask now keeps the Ask's account.
- **The planning chat coordinates the lanes.** When you approve a plan with lanes, every lane is now ticked by default and gets its own linked workspace. The planning chat builds no lane. It answers your questions about the lanes, and it can merge their branches into its own branch so you can run them together. Untick a lane to build it in the planning chat instead.
- **Time under each agent message.** In the desktop chat, each agent message now shows the time the agent wrote it, as your own messages already do.

### Fixed

- A long running command in the chat activity row is now cut off with an ellipsis. Before, the whole command showed on one line and the chat scrolled sideways.

## [0.49.0] - 2026-12-10

The desktop chat now folds the agent's steps into one line, a workspace can stop tracking a pull request, and reviews can use another Claude account.

### New

- **Agent activity folds into one line.** In the desktop chat, each run of tool calls, thinking and todos now shows as one line, such as "Explored 1 file, edited 2 files, ran 1 command". Click the line to see the steps. While the agent works, the line shows the current step and the todo list stays visible. To show only messages, set **Settings → Chat → Agent activity** to **Hidden**.
- **Stop tracking a pull request.** The menu next to the PR number in the workspace header now has **Stop tracking #N**. Use it when a workspace shows a pull request that is not its own. Ask Korev and your terminal can do the same with `korev prs untrack`.
- **A Claude account for reviews and explanations.** **Settings → Pull requests → Review model** and **Explain model** now have a Claude account choice once you have added a Claude account. For example, you can code on your personal account and review on your team account with a Mythos model. The model list shows the models of the account you pick.

### Fixed

- A workspace now tracks only the pull requests it opened on its own branches. Before, a coordinator also tracked its workers' pull requests, and an agent that only read a link to a teammate's new pull request tracked it too. The workspace then showed their checks and stayed open until they merged.

## [0.48.0] - 2026-12-09

A Claude chat now lists the models of its own account, and searching ⌘K for a PR number shows only that PR.

### New

- **Models for each Claude account.** A Claude chat now lists the models that its account can use, so a model that only your team account has, such as a Mythos model, shows up when the chat uses that account. If you switch a chat to an account that cannot use its model, the chat moves to that account's default model.

### Fixed

- Searching ⌘K for a PR number, such as `#292` or `292`, now shows only the workspaces whose pull request has exactly that number. Before, it also showed workspaces whose name or PR only had those digits somewhere, such as PR #2920.

## [0.47.1] - 2026-12-08

A workspace now leaves Waiting for you when nothing needs you, and a bar in the workspace shows each pull request that needs you.

### Fixed

- A workspace no longer stays under **Waiting for you** with nothing to answer. When the agent withdraws a question or a tool approval, the workspace leaves the list. Clicking a workspace opens the chat that asks you something, also when it is not the last chat. When a pull request is the reason, the row shows the problem. A bar in the workspace lists each pull request that needs you, with buttons to fix the checks, resolve the conflicts or open the comments. Click **Dismiss** to take the workspace out of the list until a new problem shows up.

## [0.47.0] - 2026-12-08

You can now add more than one Claude subscription and switch between them, for every chat or for one chat.

### New

- **Claude accounts.** If you have more than one Claude subscription, for example a personal one and a team one, add each extra one in Settings > Agents with the token that `claude setup-token` prints. Pick one under Claude account, and every Claude chat, terminal and title uses it from its next turn. Switch when one account runs out of usage. To use another account in one chat only, pick it from the account button in that chat's message box. The usage bar shows the limits of the account in use.

## [0.46.0] - 2026-12-08

Repository settings now combine key by key from `.korev/settings.toml` on a clearer settings page, and the sidebar can hide repositories that have nothing open.

### New

- **Repository settings combine key by key.** A key in `.korev/settings.toml` replaces only that key, so a file that sets only the setup script keeps the run scripts and archive script from the app. Korev always reads the file from the repository folder you added, so every workspace uses the same values. Korev no longer reads `korev.json`; move its keys to `.korev/settings.toml`.
- **A clearer repository settings page.** Every key of `.korev/settings.toml` now has a control, grouped into General, New workspaces, Run, Archive, Git overrides and Prompts. Each control shows where its value comes from. Save a change on this Mac, or write it to `.korev/settings.toml` to share it with your team. A repository that still has a `korev.json` gets a button that converts it.
- **Hide repositories with nothing open.** Turn it on from the Customize sidebar menu, the command palette or Settings > Appearance. A repository stays out of the sidebar until it has a workspace or an Ask chat. New workspace still lists every repository.

### Fixed

- `branch_prefix_type = "github_username"` in a repository file now uses your GitHub login.
- `run_mode = "concurrent"` in a repository file now overrides a run mode saved in the app.
- The Spotlight button now follows `spotlight_testing = false` in a repository file, and Korev refuses to start spotlight for a repository that has it turned off.

## [0.45.0] - 2026-12-07

Pull request reviews now have their own place in the sidebar, show the explanation inside the review chat, and check again when the pull request changes.

### New

- **Reviews have their own fold.** Review chats now show under **Reviews** in each repository, next to **Asks**. **Review a pull request** (⌘⇧R) now starts the same review as the **Review** button in the pull request inbox, and opens the review chat.
- **Explanation inside the review chat.** **Explain** in a review chat now opens an **Explanation** tab in that chat. Korev does not add a new chat to the sidebar. A question that you type on the **Explanation** tab goes to the review agent.
- **Know when a re-check is done.** When a re-check finishes, Korev plays the notification sound and shows the unread dot on the review chat. If the Korev window is not in focus, Korev also sends a notification.

### Fixed

- Most review chats did not check the pull request again. Now each open review checks again when the pull request has new commits, or a new reply from someone who is not you. You do not need to post a review on GitHub. Korev approves a pull request only when you already have a review on it on GitHub.

## [0.44.0] - 2026-12-04

The spoken briefing now keeps playing while you work in other chats, and a review chat can open the explanation of its pull request.

### New

- **Keep listening while you work.** The briefing now keeps playing when you open another chat, another page or another app. A card in the sidebar shows the briefing and its current chapter, with Play, Pause and Stop. Click the title to go back to the explanation. When you open the same explanation again, the briefing continues from where it was.
- **Explain a pull request from its review.** A review chat now has an **Explain** button that opens the explanation of the pull request. Turn on **Explain pull requests I review** in **Settings → Git** to start the explanation with each new review, from the Pull requests page, from your phone or from `korev review start`.
- **Get a natural voice for the briefing.** When your Mac has only a basic voice for the briefing language, the player tells you so. Press **Open System Settings** to download an Enhanced or Premium voice in Read & Speak.

### Fixed

- Two Ask chats that started at the same time on one repository, such as a review and an explanation, could fail with "Could not write new index file". The second chat now waits for the first one to finish preparing.

## [0.43.0] - 2026-12-04

Korev can now read you a short spoken briefing of each pull request explanation, on your Mac and on your phone. The phone part is in Korev for iPhone 1.7.0 and needs Korev 0.43.0 on your Mac.

### New

- **Listen to a pull request.** Each explanation now has a **Listen** card with a spoken briefing a few minutes long. It tells you what the pull request does, how it works, and what you need to know to maintain it. Then it has one chapter for each review area with something to report, worst news first, and ends with the questions to ask the author. Press **Play**, use the arrows or the chapter list to move between chapters, and change the speed between 1×, 1.25× and 1.5×. Set the review areas and the language in **Settings → Models** with **Audio briefing focus** and **Audio briefing language**. Explanations written before this version show **Update** in place of the player. On your phone, tap **Play** on the **Listen** card.

## [0.42.0] - 2026-12-04

Your phone can now review changes, search, mention files, follow runs, manage automations and organize workspaces, and it stays fast with large repositories. The phone changes are in Korev for iPhone 1.6.0 and need Korev 0.42.0 on your Mac.

### New

- **Start reviews from the korev command.** `korev review start --pr <number>` starts a review chat for a pull request, the same as **Review** on the Pull requests page. Ask Korev can now start reviews for a list of pull requests for you. If a pull request already has a review chat, Korev says so and does not start a second one.
- **Review on your phone.** Tap a line in a diff on your phone to leave a comment, then send all your comments to the agent as one message. **Review changes** in the workspace menu starts a code review chat. Under a finished turn, tap **N files changed** to see that turn's changes. Tap a file path in an agent reply to read the file.
- **Mentions on your phone.** In a chat on your phone, type `@` to pick a file, `#` to pick a pull request or `/` to pick a slash command or skill, the same as on the Mac. Tap a suggestion to put it in your message.
- **Search on your phone.** Tap the search icon on the Workspaces tab to find workspaces by name and chats by what you and the agent wrote in them, the same as the command palette on the Mac. Type a PR number such as `#292` to find the chats that mention it and the workspace that tracks it. Tap a result to open the chat.
- **Runs on your phone.** When a workspace agent coordinates other agents, the Runs icon at the top of the Workspaces tab opens the Runs page. It lists each run's tasks with their state, the worker's report, and the worker's workspace, which you tap to open. Tap Resume on an interrupted task, and Resume run in the coordinator's chat or on the Runs page when a run pauses after 100 messages.
- **Automations on your phone.** Tap the calendar icon on the Ask tab to see your automations, with their schedule, next run and last five runs. Tap a run to read its chat, or a workspace it opened to go there. Run now, turn an automation on or off, edit it, delete it, or create a new one with the same fields as on the Mac.
- **Rename, retarget and restore workspaces on your phone.** The menu at the top right of a workspace has **Rename** and **Target branch**, which lists the repository's branches with a search field. **History** at the end of the Workspaces tab lists your archived workspaces. Tap one to unarchive it or delete it. These need the latest Korev on your Mac.
- **Workspace folders, Start workspaces and Open as workspace on your phone.** **By repository** now shows the workspace folders inside each repository. Press and hold a workspace to move it to another folder, out of one, or into a new folder, and press and hold a folder to rename or delete it. An Ask chat's menu has **Start workspaces**, and a workspace's pull request that an agent opened for another branch has **Open as workspace**, the same as on the Mac. These need the latest Korev on your Mac.

### Fixed

- **Phone slows down with large CI.** Korev no longer sends the phone every check of every pull request each time something changes. With hundreds of checks per pull request, each update was about 4 MB and the phone app froze. Now it is about 0.5 MB, and the phone loads a pull request's checks when you open them.
- **One entry per Antigravity model.** The model menu showed each effort level of an Antigravity model as its own model, such as "Gemini 4 Hydrogen (Low)" and "Gemini 4 Hydrogen (High)". Korev now shows "Gemini 4 Hydrogen" once, and you pick the effort with the effort chip, as for Claude and Codex.
- **Phone composer after the keyboard closes on Android.** On Android 16, when a system window such as the share sheet or a permission prompt closed the keyboard, the message box could stay two-thirds of the way up the screen with the chat showing below it. The message box now goes back to the bottom of the screen when the keyboard closes.
- **Phone freezes with many workspaces.** With many workspaces on your Mac, the phone app could stop responding: the spinner never finished and taps did nothing. Large updates from the Mac no longer block the phone.
- **Dark tab headers on Android.** In dark mode on Android, the Workspaces, Ask and Pull requests tabs had a white bar at the top that hid the title and the header icons. The bar is now dark.

## [0.41.0] - 2026-12-01

Korev now runs Google's Antigravity, lets you search the model menu, and starts pull request reviews without leaving the Pull requests page.

### New

- **Start many reviews at once.** **Review** on the Pull requests page now starts the review and keeps you on the page, so you can start reviews on several pull requests one after the other. A spinner on the row shows that the review is running. When the agent finishes, the button changes to **Open review**.
- **Search the model menu.** Type when the model menu is open to filter it. "hydrogen low" or "codex" narrows the list as you type, and Enter picks the first match.
- **Antigravity chats.** Korev now runs Google's Antigravity, through its `agy` CLI, as a fourth agent for Gemini models. Sign in once by running `agy` in Terminal. Then pick it in the model picker or as the default agent in Settings. Korev lists the models that `agy models` reports. Plan mode runs `agy --mode plan`, shows the plan Antigravity writes, and ends with **Approve plan**. Each Antigravity model name includes its effort level, so Korev hides the effort chip.

## [0.40.1] - 2026-11-27

Two fixes: Try again stays on screen when a workspace fails to start, and the phone's offline notice no longer covers screen titles.

### Fixed

- **Try again after a long prompt.** When a workspace with a long first message fails to start, the message now scrolls in its own box, so the Try again button stays on screen. You can also select and copy the message.
- **Phone loading and offline notice.** The phone's loading spinner is now in the middle of the screen, not under the Workspaces title. "Not connected to your Mac" is now a strip under the nav bar that pushes the content down, instead of a pill over the screen's title. Tap it for the offline help. This fix is in Korev for iPhone 1.5.1.

## [0.40.0] - 2026-11-24

Korev now runs opencode, keeps your agents running after you quit, and takes commands from your terminal and from links.

### New

- **Ask Korev.** Choose **Ask Korev** in the command palette (⌘K) to open a chat that acts on your other chats. For example, ask it to "re-run the review on all my review chats", and it does that in one step. Korev keeps one Ask Korev chat.
- **Claude Ship.** Open Claude Code's `/ship` or `/steward` from the workspace header or the command palette. Korev opens a terminal tab with the command typed, and you press Enter. Set **Settings → Git → Create PRs with** to **Claude Ship** to make **Create PR** do the same. Keep PRs ready waits while the tab is open.
- **Agents keep running after you quit.** Quitting Korev closes its window and leaves agents and automations running. Korev stays in the menu bar with the number of working agents. Open Korev again from the menu bar, the Dock or Spotlight. Choose **Quit Korev** in the menu bar to stop everything. To quit the old way, turn off **Keep agents running after you quit** in Settings.
- **Updates wait for your agents.** **Install and restart** keeps the Korev window open while agents work and asks whether to install now or once they finish.
- **Find in terminals.** Press ⌘F in a terminal to search its output. Korev outlines every match and shows "3 of 12". Press Enter or ⇧Enter to go to the next or previous match, and Esc to close.
- **`korev` in your own terminal.** Run `korev new --task "..."` to create a workspace from Terminal while Korev is open. `korev chats list`, `korev chats send`, `korev chats stop` and `korev review rerun` act on your chats. See "Use Korev from your terminal" in the docs to put the command on your PATH. Agents that Korev starts can't use it unless they already have their own `korev` access.
- **opencode chats.** Korev now runs [opencode](https://opencode.ai) as a third agent. Pick it in the model picker or as the default agent in Settings. Korev lists the models that `opencode models` reports, including its free ones, so it works without a login. Plan mode uses opencode's `plan` agent and ends with **Approve plan**. opencode has no effort or fast mode, so Korev hides those chips.
- **Re-check reviews without a re-request.** Re-check reviews no longer waits for the author to click Re-request review. Korev also re-checks when every review comment you left is resolved or has an answer from someone else. Answers from bots do not count.
- **Start a workspace from a link.** A `korev://new-workspace?prompt=<text>` link brings Korev to the front, opens New workspace and puts the text in the message box, ready for you to press Enter. Add `&repo=<name>` to select a repository. Use it from a script or a Stream Deck button to start a task from text you selected in another app. A link never sends the message for you.

## [0.39.0] - 2026-11-23

The phone app is redesigned: it shows what needs you first, and you can read changes, review comments and script output and manage queued messages from your phone.

### New

- **Phone home sorted by what needs you.** The Workspaces tab groups your workspaces into Needs you, Working, Ready to merge and Everything else, with the same rules as the Mac. Each row shows one status line, such as "Needs your answer".
- **Native iOS look on the phone.** The phone app uses the iOS tab bar, with Workspaces, Ask and Pull requests. New workspace and Ask a question open as sheets with a Cancel button, and Settings is now its own screen.
- **One chat header on the phone.** The PR bar and chat bar are now one header. It shows the workspace name and its status, for example "Working · 1m 12s" or "Checks failing". The menu holds the chats, Explain changes, the next pull request step, Checks and Open on GitHub.
- **Activity cards on the phone.** The tool calls between two messages fold into one card, such as "Explored 3 files, edited 1 file, ran 2 commands". While the agent works, the card shows the current step and the to-do list. Tap the card to see each step.
- **Chips in the phone composer.** A row above the message box shows the model, Plan, the effort and Fast. Tap Plan or the effort to change them at once. A ring shows how much of the context the chat uses.
- **Changes and diffs on the phone.** Open Changes from the chat menu or the branch capsule to see each changed file with its added and removed lines. Tap a file to read its diff.
- **Queued messages, revert and close chat on the phone.** Queued messages wait in a tray above the composer, with Send now and Remove. Tap one of your messages to copy it, share it or revert the workspace to before it. The Chats menu can close a chat.
- **Review comments and script output on the phone.** The chat menu opens the pull request's review threads, with the number that have no answer yet. You can start and stop the Setup and Run scripts and read their output. The phone never shows or types into a shell.

These phone features need Korev 0.39.0 on your Mac.

### Fixed

- **Junk text in the terminal.** Switching workspaces, tabs or grid view no longer types text such as `1;49R11;rgb:1a1a/1919/1818` into the shell.
- **Queued messages at quit.** Quitting Korev while an agent works no longer sends your queued messages as a new turn. They stay queued for the next launch.
- **Phone composer and the keyboard.** The composer stays on top of the keyboard, and the chat keeps its full height. A downward swipe closes the keyboard.
- **Repository avatars at large text sizes.** The initials on the phone no longer overflow their box at the largest text sizes.

## [0.38.0] - 2026-11-19

Messages you send while an agent works now wait their turn, and you choose when they go.

### New

- **Queued messages.** A message you send while the agent works now waits in a tray above the message box until the agent finishes. Use the arrow to send it now and steer the agent, or the x to remove it. To steer at once, as before, turn off Settings → Agents → Queue messages while the agent works.

### Fixed

- **Repository prompts and scripts.** Text you type in a repository's Prompts or Scripts settings is no longer erased every few seconds before you save.

## [0.37.0] - 2026-11-18

Use the new GPT-6.2 Astra and GPT-6.2 Sol models, and the max and ultra effort levels, in Codex chats.

### New

- **Effort levels for each Codex model.** The effort menu now shows the levels the chosen Codex model supports, including max and ultra. Update the Codex CLI to see GPT-6.2 Astra and GPT-6.2 Sol in the model menu.

### Fixed

- **Codex effort that the model does not support.** Codex no longer offers minimal effort, which current models reject. If a chat has an effort that its model does not support, Korev runs it at medium.

## [0.36.0] - 2026-11-17

See the skills and commands of your Claude Code plugins when you type `/`.

### New

- **Plugin skills in the `/` menu.** Typing `/` in the composer now also lists the skills and commands of the Claude Code plugins you have installed and enabled, such as `/superpowers:brainstorming`. Before, the menu showed only the ones in `.claude/skills` and `.claude/commands`.

## [0.35.1] - 2026-11-13

See at a glance which pull requests in a stack are merged.

### Fixed

- The PR dropdown in the workspace header now shows which pull requests in a stack are merged or closed. Open ones come first, merged and closed ones move to the bottom under a "Merged" or "Closed" header, and each icon has its status color. Before, every entry looked open.

## [0.35.0] - 2026-11-13

Choose how often Korev checks pull requests, and Korev no longer uses up your GitHub rate limit.

### New

- **Choose how often Korev checks pull requests.** Settings → Git → Check pull requests sets how often Korev asks GitHub about the pull request of a workspace whose agent is working: every 30 seconds, minute, 2 minutes or 5 minutes. Other workspaces are checked 4 times less often.

### Fixed

- Korev no longer uses up your GitHub rate limit, which slowed down `gh` in your agents. It checks all open pull requests with one request, stops checking merged and closed ones, checks workspaces without a working agent every 2 minutes instead of every 30 seconds, and waits when GitHub says the limit is reached.
- Keep after merge and Keep PR ready in the workspace header now look different when they are on: an on toggle has the accent tint and border. Before, on and off looked almost the same.
- On the New workspace page, the base branch chip now reads "new branch off origin/main", so it no longer looks like the same control as Create from....

## [0.34.0] - 2026-11-12

See which chat messages Korev sent, and open the pull request from a review chat's header.

### New

- **Messages from Korev.** Korev sends many prompts into a chat for you: Keep PR ready fixes, re-reviews, automation runs, lane and worker messages, and the prompts behind the Fix checks, Create PR, Resolve conflicts, Start review, Approve plan and Explain buttons. These messages now have a tinted bubble and a "Korev" caption, on your Mac and on your phone. Text you type or say stays a normal bubble.
- **Open the pull request from a review chat.** The header of a review chat has a `#<number>` button that opens the pull request on GitHub. You no longer have to scroll the chat to find a link.

### Fixed

- Needs review on the Pull requests page no longer shows pull requests that someone already approved. Before, a review request to your team kept a pull request there after a teammate approved it. A code-owner request that still waits for your review stays in the list. This also applies on your phone.

## [0.33.0] - 2026-11-12

Pick a theme and an accent color, and keep one pull request ready from its row on the Pull requests page.

### New

- **Keep one pull request ready.** Each row on the Pull requests page has a Keep ready button. It lets the agent fix that pull request's merge conflicts, failing checks and review comments, also when Settings → Git → Keep PRs ready is off. If no workspace has the pull request, Korev checks it out in a new one first. Click it again to stop.
- **Themes and accent colors.** Settings → Appearance has theme presets for dark and light mode: Korev, Graphite (neutral grey), Midnight (true black) and Warm for dark, and Korev, Neutral and Warm for light. Pick an accent color from the swatches or any color with the picker. Each change shows in the window right away. The terminal follows the theme too.

### Fixed

- The Pull requests page refreshes again when many pull requests wait for your review. GitHub took too long to answer the single request for both lists, so the page kept showing "Couldn't refresh". Korev now asks for each list on its own, at the same time.
- `/compact` now shows "Compacted the conversation" in the chat, and the context meter drops to what is left. Before, Claude compacted the chat but Korev showed nothing, and the meter kept the old size. Replies from `/compact`, such as "Not enough messages to compact.", now show too. A slash command also runs after you switch agents mid-chat.
- Icon buttons show their tooltip every time you rest the pointer on them, or move to them with the keyboard. Before, the tooltip often showed only once. The buttons on each row of the Pull requests page now also say what they do, for example "Start a chat that reviews this pull request".

## [0.32.0] - 2026-11-11

Archive review chats once you approve, and let Korev re-check a review when the author asks for it again.

### New

- **Archive reviews when done.** Turn on Settings → Git → Archive reviews when done, and Korev archives a review chat when your latest review approves the pull request, or when the pull request is merged or closed. Archived review chats move to History at the bottom of the sidebar, where you can restore or delete them. If you review the same pull request again from the inbox, Korev restores its chat. It is off by default.
- **Re-check reviews.** When the author of a pull request you reviewed clicks Re-request review, Korev can ask the review chat to check the new commits. Choose in Settings → Git → Re-check reviews. **Re-check and tell me** sends one message to the review chat: the agent reads only the commits after your last review and says, for each earlier finding, whether it is fixed. It posts nothing to GitHub. **Re-check and approve** does the same, and approves the pull request on GitHub when every finding is fixed. The default is Off.
- **Roomier Pull requests page.** The Pull requests page has more space at the sides and top, and fewer lines above the first row. The Review, Explain, Check out and Open on GitHub buttons on a row now change color when the pointer is on them.

## [0.31.0] - 2026-11-11

See which pull requests need you, let Korev keep them ready to merge, and scan every pull request in one table.

### New

- **Waiting for you shows PRs that need you.** A workspace now shows under Waiting for you when its pull request has merge conflicts, a failed required check, or a review comment that waits for your answer. The row shows a comment icon with the number of unanswered threads, on your Mac and on your phone. The workspace leaves the list when the pull request has no more problems.
- **Keep PRs ready.** Turn on Settings → Git → Keep PRs ready, and Korev asks the workspace's agent to fix conflicts, failed checks and new review comments on its pull request, then commit and push. Answering reviewers sets what the agent posts on GitHub after it handles a comment. It is off by default, and each workspace has its own Keep PR ready toggle.
- **Pull requests in one table.** The Pull requests page is now one table with a status label for each pull request, such as Conflicts, Checks failing or Ready. Views at the top show All, Needs review, Needs attention, Ready to merge and Mine, and a Filters menu filters by status. A pull request whose base branch is another pull request in the list shows under it as a stack.

## [0.30.0] - 2026-11-11

Pick Fable 5.2 for Claude Code, and discard a voice recording while Korev turns it into text.

### New

- **Fable 5.2.** You can now pick Fable 5.2 in the model menu for Claude Code. It needs a `claude` CLI that offers it.

### Fixed

- You can now discard a voice recording while Korev turns it into text, not only while you record. The discard button sits next to the stop button, and Esc works in both steps. Before, a slow transcription had no way out, and a discarded recording held up the next one.

## [0.29.0] - 2026-11-09

Let the chat fill a large screen, and open the Pull requests page without a wait.

### New

- **Wide chat.** On a large screen, click the new Wide chat icon at the right of the tab bar to let the chat fill the window. In the normal width, a wide table or code block now grows into the empty space on both sides instead of squeezing into the column.
- **Pull requests open at once.** The Pull requests page shows the last list it loaded right away, also after a restart, and refreshes it in the background. If the refresh fails, the list stays and "Couldn't refresh" shows next to the title.
- **Shorter Move to folder menu.** The Move to folder menu shows at most two folders, with the current folder first. When you have more, **More folders…** opens a dialog with every folder and a search field.

### Fixed

- Tables in the chat no longer split short words like "Workspace" across lines. Each column is now at least as wide as its longest word, and the long column wraps instead.
- When a page fails to load, for example Pull requests after a GitHub error, it now shows a clear error with a Try again button. Before, it showed one line of raw red error text.
- On your phone, you can now scroll a wide table sideways in a chat reply. Before, its last columns stayed hidden.

## [0.28.0] - 2026-11-05

See work that spans repositories in one place, and find your Ask chats in their repository, on your Mac and on your phone.

### New

- **Across repos.** Workspaces linked across repositories, and Ask chats about two or more repositories, now show once in a new Across repos section at the top of the sidebar. Each entry shows a chip per repository with its state, and each row starts with its repository. Before, a linked group showed only under its first repository.
- **Ask chats in their repository.** An Ask chat about one repository now sits in that repository, under a list you can fold. Ask chats without a repository sit in No repository. An Ask chat that asks you something also shows in Waiting for you. The Ask page in the sidebar is now New Ask.
- **The same on your phone.** The Workspaces tab shows linked workspaces across repositories once, in Across repos. The Ask tab groups your Ask chats the same way, marks the ones that ask you something, and counts them on its tab.
- **An Ask moves into its workspace.** When you press **Start workspace** on an Ask chat, the Ask chat leaves the sidebar once its conversation is in the new workspace. If Korev cannot create the workspace, the Ask chat stays.

## [0.27.0] - 2026-11-05

Find a pull request fast with search and filters, and loading screens that look calmer.

### New

- **Search pull requests.** The Pull requests page has a filter box. Type `#1234` to find one pull request, or words to match the title, author, branch or repository. ⌘F jumps to the box and Esc clears it. Tabs, a repository menu and status toggles narrow the list further.
- **New loading indicators.** Spinners, list placeholders and the "Working…" line in the chat have a new look, and a fast load no longer flashes a spinner.

### Fixed

- Opening the Customize sidebar menu no longer freezes the window. Before, no click worked until you pressed Escape.

## [0.26.0] - 2026-11-05

Review pull requests in one click from the new Pull requests page, and shape the sidebar the way you work.

### New

- **Pull requests.** A new Pull requests page, on your Mac and on your phone, lists the pull requests that wait for your review and the ones you opened, across all your repositories. Review starts a review at once, with no prompt to type. Each row also lets you explain the pull request, check out its branch in a workspace, or open it on GitHub. On your phone, tap the pull request icon on the Ask tab.
- **Resume run in the chat.** When a run pauses after 100 messages, the coordinator's chat now shows a Resume run button, so you no longer have to find the run on the Runs page.
- **Customize the sidebar.** The new Customize sidebar icon hides the pages you do not use and can show the rest as one row of icons, so your workspaces start higher up. Your Ask chats now sit under Ask, at the end of the pages.
- **Waiting for you.** Workspaces that ask you something, failed, or finished while you were elsewhere now also show at the top of the sidebar, so you no longer scroll down to a repository to find them. A collapsed repository or folder shows a dot when a workspace in it waits for you.

### Fixed

- In a short window, the bottom of the sidebar no longer gets cut off. The whole sidebar now scrolls, and Settings stays visible at the bottom.

## [0.25.0] - 2026-11-04

Copy a plan before you approve it, and Korev no longer stalls git on a slow repository.

### New

- **Copy plan.** The "Plan ready for review" card has a Copy plan button next to Hand off. When you paste the plan into Slack or a doc, its headings and lists keep their format.

### Fixed

- On a slow repository, Korev no longer starts hundreds of git processes and stalls git for every workspace.
- On your phone's New workspace screen, a long task no longer pushes Create and start off the screen. The task field stops growing and scrolls inside.

- An Ask chat that waits for you to approve a command now shows the yellow question icon in the sidebar, like a workspace does.
- "Review a pull request" now adds your repository's Code review prompt to the message.
- On your phone, approving a plan or answering the agent now shows the agent working right away, in the chat and in the workspace list, before your Mac replies.

## [0.24.0] - 2026-10-28

See when you sent each message, pick your own notification sound, and let Ask chats run commands without asking.

### New

- **Message times.** Each message you send shows the date and time you sent it, and the line under a finished turn shows when the turn finished. This works on your Mac and on your phone.
- **Your own notification sound.** In Settings → General → Sound file, choose an MP3, M4A, WAV or AIFF file, and Korev plays it instead of the Glass sound. Korev plays the file once when you choose it, so you can hear it.
- **Ask chats without approvals.** When "Ask before tool calls" is off, turn on "Ask chats follow the same behavior" in Settings → Agents, and Ask chats run commands without asking you first. Ask chats still cannot edit files.

### Fixed

- Two workspaces that you create at the same time no longer get the same worktree.

## [0.23.0] - 2026-10-27

See when Korev hears you in hands-free mode, from any app, and Korev now hears its name in more accents.

### New

- **Listening wave.** In hands-free mode, a colored wave shows at the bottom of the screen, over every app, when Korev hears "Korev". It moves while Korev thinks, while it waits for your command, and while it speaks.

### Fixed

- Hands-free mode now hears "Korev" in more accents. Before, Korev often ignored a sentence because it wrote the name as "Koriv", "Corevi" or "Core F".
- After you say "Korev" and hear the chime, Korev no longer ignores a command that you start within 8 seconds but finish later.

## [0.22.0] - 2026-10-26

Turn on hands-free mode with ⌘⇧H to talk to Korev and hear when an agent needs you.

### New

- **Hands-free mode.** Talk to Korev and hear when an agent needs you. Korev says out loud when an agent asks a question, has a plan ready, wants to run a tool, or finishes. To turn it on, press ⌘⇧H, click the microphone at the top of the sidebar, or pick **Hands-free mode** in the command palette (⌘K). The first time, Korev downloads its voice model of 550 MB. Start each sentence with "Korev", for example "Korev, create a new workspace on the acme-web repo to plan a login page", "Korev, option two" or "Korev, approve the plan". Or say "Korev", wait for the chime, then say the command. Korev ignores everything that does not start with "Korev". It needs the `claude` CLI, even when your agent is Codex.

## [0.21.0] - 2026-10-25

Automations open workspaces on pull requests that are already open, and file links say why a file can't be shown.

### New

- **Automations open pull requests.** When an automation finds work on a pull request that is already open, the workspace it opens checks out that PR's branch and tracks the PR. Before, it always made a new branch, so the workspace had no link to the PR.

### Fixed

- An automation opens every workspace its run asks for. Before, a run opened at most five and skipped the rest.
- The runs on the Automations page wrap their workspace buttons inside the card. Before, a run with many workspaces ran past the card's edge.
- A file link in a chat that Korev can't show, such as a video, now says why: the file is missing, or it is too big or not text. For a file that is too big or not text, it offers **Open outside Korev**. Before, every case said only "This file can't be shown here," and small binary files showed as garbled text.
- A new workspace in a repo with no commits now opens. Korev makes an empty first commit on the base branch. Before, it failed with "invalid reference: main".

## [0.20.0] - 2026-10-23

Run automations at set times of day and on chosen weekdays, and start from an example.

### New

- **Automation schedules.** Run an automation at set times, such as 09:00 and 17:30, or repeat it every few minutes or hours. Pick the days it runs on, such as weekdays only, and limit a repeating automation to a time window, such as 09:00 to 18:00. Each automation shows when its next run starts. Before, an automation could only repeat every few minutes, every day.
- **Automation examples.** With no automations yet, the Automations page says what an automation does and offers three examples to start from, such as a morning review of your pull requests.

### Fixed

- A workspace whose setup script fails shows the spinner while its agent works, next to the "Setup script failed" text. Before, it showed only the red triangle, so it looked like nothing was running.
- A new workspace no longer starts a shell in the side panel by itself. The shell starts when you click **Terminal**.

## [0.19.0] - 2026-10-22

Run prompts on a timer with Automations, and answer agent questions and plans from the message box.

### New

- **Automations.** Click **Automations** in the sidebar to run a prompt every few minutes while Korev is open, for example "check my support tickets". At the end of each run the agent lists the workspaces to open, and Korev opens them in the repositories you picked. Each workspace has a key, such as a ticket id, and Korev never opens two workspaces with the same key. The Automations page shows what each run did, and each run's chat.
- **Questions above the message box.** When an agent asks a question, it shows in a panel right above the message box, on the desktop and the phone. Pick options, type your own answer in the message box, or both, then press send. Before, the question was a card in the chat with its own text field.
- **Plan feedback from the message box.** While a plan waits for review, what you send from the message box goes to the agent as feedback on the plan, so you can use @files, #PRs, /commands and attachments in it. The plan card no longer has its own text box.

### Fixed

- Agent questions show their markdown, such as bold text, lists and code, on the desktop and the phone. Before, they showed the raw characters and lost their line breaks.

## [0.18.0] - 2026-10-22

Share a chat as one HTML file, reuse worktrees from a pool, and find chats by what was said in them.

### New

- **Share a chat.** Press **Share chat** at the right of the tab bar, or in an Ask chat's header, to save the chat as one HTML file. Anyone can open it in a browser. It has your messages, the agent's answers, plans and each tool call, but not tool output or thinking.
- **Worktree pool.** Set **Worktree pool** in a repository's settings, or `worktree_pool_size` in `.korev/settings.toml`, and new workspaces reuse free worktrees instead of creating one each time. A reused worktree keeps its gitignored files, such as `node_modules`, so setup is fast. Archiving a workspace frees its worktree for the next one.
- **Search chat history.** The command palette (⌘K) now finds chats by what you and the agent wrote in them, not only by workspace name. Type a PR number such as `#292` to find the chats that mention or link that PR, and the workspace that tracks it.
- **Recent repositories.** The repository pickers on desktop and on the phone list up to three repositories you used recently first, marked **Recent**, then every other repository by name. Ask from the sidebar now starts with no repository picked, so you choose one. Ask from a repository's row still picks that repository.

### Fixed

- A workspace whose git hook, such as `post-checkout`, fails after the checkout now starts: Korev runs the setup script, sends the first message and shows the hook's output as a warning. Before, the workspace showed as failed.

## [0.17.0] - 2026-10-21

Review a teammate's pull request from Ask, and retry a failed workspace in place.

### New

- **Review a pull request.** Press ⌘⇧R, press **Review a pull request** on the Ask page, or choose **Review a pull request…** in the command palette, and pick a teammate's pull request. Korev opens a read-only Ask about it, with the pull request already in the message. Say what to review, or type `/` to run a review skill.

### Fixed

- **Try again** on a workspace that failed to start creates that workspace again in place and sends the task. Before, it archived the workspace and opened the New workspace page, so you had to create it again by hand.
- A composer that opens with text already in it puts the cursor at the end of that text. Before, what you typed went in front of it.

## [0.16.2] - 2026-10-21

Workspaces start on machines that set a custom CA bundle in the login shell.

### Fixed

- Korev now passes the CA certificate variables from your login shell (`SSL_CERT_FILE`, `SSL_CERT_DIR`, `NODE_EXTRA_CA_CERTS`, `REQUESTS_CA_BUNDLE`, `GIT_SSL_CAINFO`) to git, its hooks and agents. Before, a hook that installs packages, such as `pnpm install`, could fail with a certificate error, and the workspace showed as failed.

## [0.16.1] - 2026-10-21

A workspace that fails to start shows a short error and a Try again button.

### Fixed

- When Korev cannot create a workspace, it shows only the end of git's output, in a box that scrolls. Before, a long error from git or a repository hook pushed the task and the Archive button off the screen. **Try again** archives the failed workspace and opens a new one with the same task.

## [0.16.0] - 2026-10-20

Get a pull request or a whole stack explained in plain words before you review it.

### New

- **Explain a pull request.** Press **Explain** in the Changes tab, or choose **Explain a pull request…** in the command palette or on the Ask page, to get a walkthrough of a change in plain words. It has a one-sentence summary, before and after, the steps in the order that makes sense with the real code under each one, what to look at closely, questions for the author and the words it uses. A teammate's pull request opens in a read-only Ask chat, so nothing is checked out. Korev lists every changed file the explanation leaves out, and offers **Update** when the change moves on. Switch to **Chat** to ask the agent about it.
- **Explain model.** **Settings → Default models → Explain model** picks the agent, model and effort for explanations, apart from the review model.
- **Explain a stack.** When a pull request builds on other open pull requests, Korev explains it together with every pull request below it. **The stack** section says what each pull request adds, and each walkthrough step shows the pull request its code comes from.
- **Explanations on your phone.** A chat with an explanation opens on it in the phone app too, with an Explanation and Chat switch. Tap **Explain** on the pull request bar of a workspace, or the book icon on the Ask tab to pick a pull request that waits for your review. Tap an underlined word to see what it means.
- **Share an explanation.** **Export HTML** saves the explanation as one HTML file that opens in any browser, in light or dark, with no scripts. Send it to someone who does not use Korev or attach it to the pull request.

## [0.15.0] - 2026-10-15

Let one agent run a team of other agents, and see every workspace on one board.

### New

- **Agent board.** Click **Board** in the sidebar or press ⌘⇧B to see every workspace from every repository in four columns: Needs you, Working, Done and Idle. Each card shows the branch, the pull request step and the last line the agent wrote. Click a card to open the workspace.
- **Orchestration.** Ask a workspace agent to coordinate a job. It splits the job into tasks, starts a worker agent in a linked workspace for each one, and gets each worker's report back in its chat. Workers can message and ask the coordinator. Turn it off in Settings → Agents.
- **Runs page.** Runs in the sidebar lists each run's tasks, their state, their workers and their reports. Resume a task that stopped when Korev quit.
- **Decisions.** An agent can ask you to choose between options before a task goes on. Pick in the chat, on the Runs page or in the phone app.

## [0.14.0] - 2026-10-15

Put workspaces in folders, give them names, and copy code blocks with one click.

### New

- **Folders in a repository.** Put workspaces of one repository in a folder from the workspace's menu, or drag a workspace onto a folder. Click a folder to collapse it. Lanes that you split off a plan go into a folder named after the workspace that made the plan.
- **Rename a workspace.** Choose **Rename** in the **…** menu of a workspace in the sidebar and type any name. The name shows under the branch in the sidebar, in the workspace header and in the phone app. The branch and the worktree folder stay the same.
- **Copy code blocks.** Hover a code block in a chat, plan or markdown file and click the copy button in its corner to copy the code.
- **Sub-agent tool calls.** When Claude starts a sub-agent, the tool calls of the sub-agent show under its Task row in the chat. They are collapsed to a count, such as "12 tool calls". Click the count to see them. The phone app does not show them.

## [0.13.1] - 2026-10-15

Files in the file viewer show the right colors for their language.

### Fixed

- The file viewer highlights code in every common language, such as SQL, Rust and YAML. Before, it used TypeScript colors for most files, and comments and strings over several lines lost their color.
- Cmd+A in the file viewer selects only the file. Before, it selected the whole window.
- Branch names in inline code, such as `origin/main`, are no longer links. Before, a click tried to open a file with that name.

## [0.13.0] - 2026-10-14

See the files that agents save in a new Artifacts tab, and see markdown as you type it.

### New

- **Plans saved as files.** Korev saves each plan in the workspace's `.context/plans` folder, under a name taken from the plan's title.
- **Artifacts.** The new Artifacts tab in the right panel lists the plans, notes and images that agents save in the workspace's `.context` folder. Click one to open it, or right-click it to reveal it in Finder or open it in its default app. Drag one into the message box, or type `@` and its name, to point the agent at it.
- **One pull request tab.** The right panel's Checks and Comments tabs are now one tab, named after the pull request's number. It shows the checks first and the review comments under them.
- **Markdown in your messages.** Your own messages in the chat show their formatting, like the agent's answers do. The Copy button on an agent's answer is now under its text.
- **Markdown in the message box.** The message box shows bold, code, headings and links in color as you type. The markdown stays visible and you can edit it.

## [0.12.0] - 2026-10-13

Copy an agent's answer from the chat with its formatting.

### New

- **Copy agent answers.** Hover an agent's answer in the chat and click Copy. Editors and terminals paste the markdown. Slack, Docs and Notes paste the headings, lists and code.

### Fixed

- `git log` shows commits that agents sign with the Korev key as verified. Before, git showed the key as unknown. If you turned on "Sign agent commits with a Korev key" before this version, turn it off and on again once.
- When a plan starts with work that every lane needs, the agent does that work first. It splits the work into lanes in a second plan, so each lane gets the results. In a task in several repositories, the other workspaces wait until that second plan.

## [0.11.0] - 2026-10-10

Agents can sign commits while your Mac is locked.

### New

- **Sign commits while your Mac is locked.** Turn on "Sign agent commits with a Korev key" in Settings. Korev makes a key in the Secure Enclave of your Mac and adds it to your GitHub account as a signing key. Agents then sign their commits with this key, also when your Mac is locked. Your own terminal keeps its signing setup. When an agent commit fails to sign and the setting is off, the chat shows a notice that points to the setting.

### Fixed

- Agents can sign commits with Secretive or another SSH agent that your shell profile sets. Before, signing failed when you opened Korev from the Dock.

## [0.10.0] - 2026-10-10

A task in several repositories gets one plan, and each repository gets its own part of it.

### New

- **One plan for several repositories.** When you pick more than one repository for a new workspace, only the agent in the first repository starts. It reads every repository and writes one plan, with one lane for each repository that needs changes. The other workspaces wait. When you approve the plan, each lane goes to the workspace of its repository. On the lanes card, you can choose the repository of each lane.
- **One sidebar entry for linked workspaces.** Workspaces that are linked across repositories show once in the sidebar, under the repository of the first workspace. Each row shows its repository name. A workspace that waits shows "Waits for the plan in" and the name of that repository. The next version of the phone app shows the same entry.
- **Reorder from your phone.** In the next version of the phone app, long-press a repository or folder on the Workspaces tab, then drag the grips to change the order. The phone app needs this version on your Mac to do this.
- **Review your pull requests.** The Review button gives the agent the open pull requests of the workspace. The agent reviews each pull request against its own base branch, so a stack of pull requests gets a correct review.
- **Clickable pull requests.** When an agent reply mentions a pull request as "#239", "owner/repo#5" or a link, click it to open the pull request. This works on your Mac and in the phone app. "#239" links only when the repository is on GitHub.
- **Shorter names.** Branch names that the AI makes have 1 to 3 words, and chat titles have 2 to 4 words.

### Fixed

- Codex can reach GitHub in Plan mode and Ask chats. Before, commands such as `gh pr view` failed with "error connecting to api.github.com".
- Scrollbars are thin and dark in dark mode. Before, when macOS always showed scrollbars, they were wide and light, and the tab strip had a white scrollbar.
- Korev saves its state correctly when you quit. Before, the save could fail if Korev was already saving at that time.
- Codex can commit in a workspace. Before, `git add` failed with an error about `index.lock`.
- You can create a workspace from a pull request when a local branch with the same name already exists. Before, this failed with "Not possible to fast-forward" if the pull request had changed since you last worked on it.
- Search, New workspace, Ask and Grid in the sidebar stay highlighted while they are open.

## [0.9.1] - 2026-10-09

Notifications say what happened and in which workspace.

### New

- **Clearer notifications.** The title of a notification now says what happened: "Agent finished", "Agent failed" or "Agent needs your input". The text under it names the workspace. When an agent fails, the text also shows the error. Before, the title and the text often said nearly the same thing.

## [0.9.0] - 2026-10-09

Your phone gets a notification when an agent finishes or needs your input.

### New

- **Notifications on your phone.** A phone that is paired with the Korev app gets a notification when an agent finishes or needs your input while the Korev window is not in focus. Tap the notification to open its workspace. The message holds the workspace name and the chat title, and it passes through Expo and Apple or Google. **Revoke all** in **Settings → Remote access** stops the notifications too.
- **Works with the new phone app.** The newest Korev phone app needs this version on your Mac. With an older version, the phone app shows that it cannot reach your Mac.
- **Choose repositories with the keyboard.** When you press ⌘N and no repository is chosen, the repository list opens with the search box ready. Type to filter, use ↑ and ↓ to move, and press Space to check or uncheck a repository. Enter closes the list and moves you to the message box. If no repository is checked yet, Enter chooses the highlighted one.
- **New and Fixed in What's new.** The "What's new" window splits each version into new features and fixes, and links to every version on korev.ai/changelog.

### Fixed

- When you click a Mac notification, Korev opens its workspace. Before, the click sometimes only brought Korev to the front.
- The spinner next to a workspace stays on while its agent works. Before, it went off when the repository's setup script finished, even if the agent was still working.

## [0.8.0] - 2026-10-09

The grid view shows chats and terminals from several workspaces side by side.

### New

- **Grid view.** The new grid view shows chats and terminals from different workspaces side by side, in a 2×1, 1×2 or 2×2 layout. Click **Grid** in the sidebar or press ⌘G. Drag a workspace from the sidebar onto a pane, or click **Choose workspace** in an empty pane. The menu in the pane header switches the pane to another chat or terminal, or opens a new one. **Open in full view** on a pane opens that tab in its workspace, and ⌘G brings you back to the grid. The sidebar highlights the workspace of the pane you work in.
- **Ask in the grid.** A grid pane can show an Ask chat. Drag one from the sidebar onto a pane, or click **Ask** in an empty pane and start a new ask or pick a recent one.
- **Ask without a repository.** Clear all repositories in the Ask picker, and the agent answers in an empty folder.
- **Pairing finishes by itself.** The **Pair a device** dialog closes when your phone connects, and Korev shows the name of the new device.

### Fixed

- When you create a workspace from a pull request whose branch is already checked out in another worktree, Korev uses that worktree. Before, this failed with git's "already used by worktree" error.

## [0.7.0] - 2026-10-08

Remote access works from any Tailscale network, and each agent has its own settings tab.

### New

- **Remote access from any Tailscale network.** Remote access works whatever network your Mac's Tailscale app is on. Korev joins your phone's Tailscale network as its own device, so you can keep the Mac on your employer's network. The first time, click **Sign in** next to **Tailscale** in **Settings → Remote access**. Phones you paired before must scan the code again.
- **A settings tab for each agent.** **Settings → Agents** has a tab for each agent. It shows if the agent is connected, not signed in or not installed. Click **Refresh** after you sign in, so you do not have to restart Korev. Model menus show only the agents you can use.

### Fixed

- When you open a branch that is already checked out in another worktree, Korev uses that worktree for the workspace. Before, this failed with git's "already used by worktree" error. Files that are already in the worktree, such as .env, stay as they are.

## [0.6.0] - 2026-10-08

Pull request comments get their own tab, and plans are easier to review.

### New

- **Comments tab.** Pull request comments have their own Comments tab, next to Checks. Replies show in their thread, and you can switch between comments from people and comments from bots. "Open as tab" shows the comments next to your chats, with more room to read.
- **Speak your plan feedback.** The plan feedback box has the microphone and ⌘⇧S, like the chat. Enter sends your feedback, and Shift+Enter adds a new line.
- **Read a plan again.** After you approve a plan or send it back, click the "Plan" line to read the plan again.
- **You choose the repository.** ⌘N and the New workspace button no longer choose a repository for you, so a new workspace does not go into the wrong one by mistake. If you have only one repository, Korev still chooses it.
- **One Merge button.** The Checks tab no longer has its own Merge button. Use the button in the workspace header or the command palette.
- **Hourly update checks.** Korev checks for a new version every hour. Before, it checked every 6 hours.

### Fixed

- Comments on the pull request itself and review summaries now show too. Before, Korev showed only comments on lines of code, and none at all on pull requests with more than 30 of them.
- Your message shows in the chat as soon as you press Enter. Before, on a large repository, it stayed in the box for a moment.
- The "…" menu on a workspace in the sidebar no longer closes when the pointer leaves the row.

## [0.5.0] - 2026-10-08

Small fixes to the workspace header, the sidebar menus and archiving.

### New

- **Keep after merge in the header.** The workspace header has a "Keep after merge" toggle next to the target branch. It stays in sync with the toggle in the workspace's "…" menu in the sidebar.

### Fixed

- A "…" menu low in the sidebar is no longer hidden under History and the footer. When there is no room below it, the menu opens upward.
- When you archive a workspace, Korev shows "Archiving" and a spinner until the archive is done. Before, the Changes tab filled with deleted files while the workspace was removed.

## [0.4.0] - 2026-10-08

Korev tells you about new versions and installs them for you.

### New

- **Update notes.** When a new version of Korev is out, Korev tells you with a window that shows what changed. Before, the only sign was a small icon at the bottom of the sidebar.
- **Automatic updates.** Korev installs updates with the macOS updater that Electron includes. Before it installs a new version, it checks that Apple signed it for Korev.
- **Voice model download.** When you click the microphone or press ⌘⇧S and the voice model is not on your Mac yet, Korev asks before it downloads the model (about 550 MB). It shows the progress, then a "Start voice input" button.
- **Search GitHub in Create from.** In "Create from", the PR and issue tabs search GitHub. You can find any open PR or issue by its number or its text, not only the 50 newest.
- **Keep after merge.** With archive on merge turned on, you can keep a workspace after its PR merges. Click "Keep after merge" on the New workspace page, or use the workspace's "…" menu in the sidebar.

## [0.3.0] - 2026-10-08

Korev now opens like any other Mac app.

### New

- **Signed and notarized.** Korev is signed and notarized by Apple. A download opens like any other app, with no Open Anyway step.
- **Shorter sidebar.** A repository with no active workspace starts collapsed in the sidebar, so it takes one row. A repository with workspaces still starts open.

### Fixed

- Lists in "What's new" and in agent replies show bullets and numbers.

## [0.2.0] - 2026-10-08

Speak to your agents instead of typing.

### New

- **Voice input.** Click the microphone next to Send, or press ⌘⇧S, in a workspace chat, a new workspace or Ask. Korev turns your speech into text on your Mac with a local Whisper model. It understands Portuguese, English, and both in one sentence. The first time, Korev downloads the model (about 550 MB).
- **Voice input on your phone.** The phone app has the same microphone. Your Mac turns the recording into text.
- **Choose the language.** If Korev picks the wrong language on a short clip, set it in Settings → Voice input.

### Fixed

- A download from the releases page no longer opens as "Korev is damaged". macOS still asks before the first open: go to System Settings → Privacy & Security and click Open Anyway.

## [0.1.0] - 2026-10-07

The first release of Korev.

### New

- **Parallel agents.** Run Claude Code and Codex in parallel. Each task gets its own workspace: a git worktree on a new branch, with its own chats, terminal, diff and pull request.
- **Ask.** Ask about a repository without changing it, then start a workspace from the conversation.
- **Review and merge.** Review the diff, leave line comments for the agent, and go from **Create PR** to **Merge** and **Archive** from the workspace header.
- **Repository settings.** Configure setup and run scripts, preview URLs and environment variables per repository in `.korev/settings.toml`.
- **Korev on your phone.** Use Korev from your phone over Tailscale.
