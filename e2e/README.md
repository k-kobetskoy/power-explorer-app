# End-to-end tests

Playwright starts the built Electron app (`_electron.launch`) against one Dataverse sandbox that exists only for these tests. The tests run on a developer machine. They are not part of CI, because they need a signed-in account.

## One-time setup

1. Create `%USERPROFILE%\.power-explorer-e2e\config.json` (outside the repository, never commit it):

   ```json
   { "environmentUrl": "https://<sandbox-org>.crm.dynamics.com" }
   ```

   The address must be a bare `https://` Dataverse origin. The discovery service (`globaldisco.crm.dynamics.com`) is added by the app and does not go into the config.

   The tests of switching the environment need a second, clean environment that the same account can open. Add its address as `secondEnvironmentUrl`:

   ```json
   { "environmentUrl": "https://<sandbox-org>.crm.dynamics.com", "secondEnvironmentUrl": "https://<second-org>.crm.dynamics.com" }
   ```

   It follows the same rules as `environmentUrl` and must not be the same environment (its web and its API address count as one). Without it the tests that need it are skipped, and everything else runs as before. The tests only read from the second environment and create nothing there.

2. Run `npm run e2e:login`. It builds the app when the build is out of date (see "The build the tests run on") and opens it with the test profile (`%USERPROFILE%\.power-explorer-e2e\profile`). Sign in in the browser, pick the sandbox in the environment dialog, check that the tab shows it, then close the window.

3. Run `npm run e2e -- tests/connection.spec.ts` (name the spec files; `npm run e2e:full` runs everything). It builds what is out of date, waits for its turn, then runs the tests. The report is `playwright-report/` (open `index.html`), the artifacts are in `test-results/`; both are ignored by git and may show data of the sandbox.

Repeat step 2 when the sign-in expires.

## One run at a time

The app allows one instance per test profile, and a heavy check running next to a test makes it slow and flaky. So one queue (`scripts/e2e/e2e-queue.mjs`) serves the whole machine, for every working folder.

**Commands**

| Command | What it does |
|---|---|
| `npm run e2e -- tests/a.spec.ts tests/b.spec.ts` | A short run: the named spec files. Without a spec file it stops at once with exit code 2: a flag alone (`-- --grep x`) or a folder (`tests/`) is not enough |
| `npm run e2e:full` | The whole suite. Arguments after `--` go to Playwright |
| `npm run e2e:login` | Opens the app so the owner can sign in. It holds the profile lock, but takes no place in the queue |
| `npm run build:dev` | The development build (`ng build --configuration development`) through the queue. `npm start`, `npm run build` and `npx ng build` are not queued |
| `npm run lint`, `npm run test:ci`, `npm run build:extension` | The same commands as before, through the queue |
| `npm run test:e2e-lock` | The tests of the queue, the lock and the check of the build |

A heavy check is a development build, `build:extension`, `test:ci` and `lint`. The build that `npm run e2e` does when the output is out of date is not one of them: it is a step of the run. The run takes its place in the queue first, then builds, then tests, and keeps the place the whole time, so nobody slips in between the two steps and the run never waits for itself. The build is checked for being out of date only when the run has its turn. `npm run e2e:login` is the exception: it builds in a heavy slot, because it takes no place in the queue. Commands started by an entry of the queue do not queue again (`E2E_QUEUE_HELD`). In CI (`CI` is set) the heavy commands start at once.

**Rules of the queue**

- E2E runs and heavy checks never run at the same time. Heavy checks share the machine with each other, at most 2 at a time (`E2E_HEAVY_SLOTS` changes it). E2E runs go one by one.
- Entries are served in the order of arrival. Two exceptions: a short run passes a full run that has waited less than 10 minutes, and the full run steps aside for it for that time. The short run passes with its build and its tests together. After 10 minutes nobody passes the full run. The limit is shared: it counts the time of the full run, however many short runs, with or without a build, went before it. A heavy check (`lint`, `test:ci`, `build:dev`, `build:extension`) never passes an e2e run, and an e2e run never passes a heavy check, so neither side waits for ever.
- While it waits, a command prints every 30 seconds what is in the way: who runs now (command, working folder, branch, PID, start time) and who is ahead.
- The wait is limited to 60 minutes for every command (`E2E_LOCK_TIMEOUT_MINUTES` changes it, `0` means do not wait). When it runs out the command prints who is in the way and exits with code **75**. Run it again, or start it in the background. Code 1 stays what Playwright returns for failed tests.
- At the end `npm run e2e` prints where the time went: waiting in the queue, the build and the tests. A heavy command prints how long it waited and how long it ran.
- Every place in the queue is a named pipe on Windows (a unix socket in the temp folder elsewhere) with the arrival time in its name. The OS frees it when the process ends, so a success, failed tests, Ctrl+C or a killed process all leave the queue free, and there is no file to clean up. A killed process that waits just disappears from the queue.
- An e2e run also takes the older lock (`LOCK_NAME` in `scripts/e2e/e2e-lock.mjs`), so a task branch that still has the old script waits for it. The old script knows nothing of the queue: a heavy check started at the very moment such a run starts can still overlap with it. Heavy checks wait while that lock is held, except for `npm run e2e:login`, which they do not wait for.
- `E2E_QUEUE_NAME` and `E2E_LOCK_NAME` replace the names. Only the tests use them.

If only the top process is killed, its child (Playwright, `ng`) may keep running while the place is already free. Stop the whole process tree.

**Hung unit tests.** `npm run test:ci` can stop making progress and never end. In both cases below it now ends with an error of its own. That is not a failed test: run it again.

- A test page loses its connection to Vitest. Vitest waits for ever for the lost calls, so a plugin in `vitest-base.config.mts` ends the run when the page reconnects. The message starts with `[lost-test-page]` and lists the spec files that were running; the exit code is 1.
- Any other hang (for example [vitest#11243](https://github.com/vitest-dev/vitest/issues/11243)): `ng test` is stopped after 20 minutes, the wait in the queue not counted (`E2E_TEST_TIMEOUT_MINUTES` changes it). Everything it started is killed, the place in the queue is free and the exit code is **124**.

## The build the tests run on

The tests run on the production build (`npm run build`). `npm run e2e`, `e2e:full` and `e2e:login` build the window when `dist/` is missing, older than the sources, or not marked as a production build. The scripts write the mark, `dist/power-explorer/build-configuration.txt`, after their own build succeeds. `ng build` empties the folder first, so `npm run build:dev` or any other build removes the mark and the next run builds again. A `npm run build` by hand leaves no mark either: it costs one extra build. The main process (`dist-electron/`) has one configuration and is built when it is missing or older than the sources.

## The e2e mode

The app runs in the e2e mode when the environment variable `POWER_EXPLORER_E2E` is `1`. `npm run e2e:login` and the Playwright fixtures set it. In this mode `electron/main.ts`:

- uses the test profile as `userData` and `sessionData`, so the profile of the installed app is never read or written. A test may name a throwaway copy of the test profile instead (see "A throwaway copy of the profile");
- refuses to start, with a message on stderr and exit code 1, when the config is missing or `environmentUrl` is not a Dataverse origin;
- does not open DevTools and does not register the `powerexplorer://` protocol handler of the installed app;
- turns on the guard below.

Without the variable the app behaves as before.

## The size of the window

`launchApp` (`e2e/support/fixtures.ts`) sets every test window to 1536x816, the work area of a 1920x1080 screen at 125% with the Windows taskbar. The app itself opens at 1600x1000 (`electron/main.ts`). Lists and tooltips open on the side where they have room, so the size decides what they cover: in a larger window the same scenario can find an element covered that is free in a smaller one. A run whose window got another size prints an `[e2e] The window is ...` warning. A scenario that needs another size sets it itself.

## The clipboard

A run leaves the clipboard of the person at the machine as it was. `setEditorText` (`e2e/support/editor.ts`) sends the editor a paste event with data of its own and does not use the system clipboard. A test that copies or pastes for real runs inside `keepingClipboard` (`e2e/support/clipboard.ts`): the clipboard is empty while the test uses it and gets its contents back afterwards.

Limits:

- A test that is stopped by its timeout, or a killed run, may not put the contents back.
- A format that cannot be written back is lost; the text returns.
- Something copied by hand while such a test is inside `keepingClipboard` is replaced by the older contents, and can make the test fail.

## Three layers against the wrong environment

1. **Guard in the main process** (`electron/e2e-mode.ts`, rules in `shared/e2e-guard.ts`). `session.webRequest` cancels every request to a `*.dynamics.com` host except the sandbox and the second environment of the config (the web and API address of each) and, for the list of environments only (`/api/discovery/`), the discovery service. The `fetch` the main process uses for discovery and the connection check goes through the same rules. `auth-handler` refuses a token, silent or interactive, for any other resource. Unit tests: `src/app/services/e2e-guard.spec.ts`.
2. **Playwright** (`e2e/global-setup.ts`, `e2e/support/fixtures.ts`). Before the run the setup checks the config, the build, the sign-in and that the profile is connected to the sandbox. Every test records the requests of the window, reads what the main process blocked, and fails when a request left for a Dataverse host outside the allow-list. The allow-list of the main process is wider than that of most tests: a test that does not switch the environment is checked against the sandbox alone, so a request to the second environment fails it. Only a test on a profile copy (below) may use the second environment, and it reads which environment its requests went to with `network.requestedOrigins()` and `network.forgetRequests()`. A test that provokes a block on purpose declares it with `network.expectBlocked(origin)`.
3. **Claude Code hook** (`scripts/e2e/agent-env-guard.mjs`), for the machine where agents work. It blocks a Bash or PowerShell command that names a `*.dynamics.com` host other than the two environments of the config and discovery, and any write into the `.power-explorer-e2e` folder: Edit, Write, MultiEdit and NotebookEdit on a path inside it, and a shell command that mentions the folder and is not a plain read (`cat`, `ls`, `grep`, `Get-Content`, `Test-Path` and similar). Reading is allowed. Tests: `npm run test:e2e-hook`.

The hook looks at text only. A command that builds a host name at run time, or a script file that does, passes it; layer 1 is the barrier that holds. The hook also blocks reading-style commands that merely contain a host, for example `grep -r crm.dynamics.com src`: write the pattern without the host or search a narrower string.

The hook copy on the machine is not updated by a pull. After `scripts/e2e/agent-env-guard.mjs` changes, the owner copies it to the place the settings point at. Until then the old copy blocks every command that names the second environment.

### A throwaway copy of the profile

A test that changes the active environment or signs out would damage the sign-in of the test profile. Such a test runs on a copy: `test.use({ disposableProfile: true })` (see `e2e/support/fixtures.ts`).

- Every test, on the profile and on a copy, starts without the tabs of the one before it: the fixture removes the `Local Storage` folder, which also resets the settings of the window (theme, keys, hints), and the `IndexedDB` folder with the saved queries. A restart inside a test keeps them. The sessions of further tabs are in the settings file, so close extra tabs before you close the `e2e:login` window.
- Before the test, `e2e/support/profile-copy.ts` copies the test profile into `%USERPROFILE%\.power-explorer-e2e\profile-copies\copy-<random>` (browser caches and logs are left out). The app starts on the copy through `POWER_EXPLORER_E2E_PROFILE`. The copy is removed when the test ends, also after a failure, and `global-setup.ts` removes what a killed run left. The copy is made while the run holds the machine-wide lock, so no app uses the profile at that moment.
- The app accepts such a profile only in the e2e mode and only when it exists inside `profile-copies`. Any other folder, including the test profile itself, stops the app with exit code 1 (`disposable-profile.spec.ts`).
- The token cache is encrypted by the operating system, so the copy works only for the Windows user who signed in. The files are copied as they are and the app decrypts them as usual.
- On a copy the app never opens a link in the browser of the user, so a sign-in that needs the browser fails at once instead of opening it. The test reads the number of refused links with `refusedExternalLinks(app)`.
- After the test the fixture compares the settings file and the token cache of the main test profile with what they were before, and fails when they differ.
- A test that restarts the app on the same copy starts it with `launchApp(profileDir)` and closes it in a `finally` block. `profileDir` is a fixture.

### Connecting the hook

Add this to the Claude Code settings of the machine (user settings, `~/.claude/settings.json`). Point it at a copy of the script that stays in one place, for example the owner's checkout, not at a task worktree:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit",
        "hooks": [
          { "type": "command", "command": "node \"D:/path/to/power-explorer-app/scripts/e2e/agent-env-guard.mjs\"" }
        ]
      }
    ]
  }
}
```

The hook reads the sandbox from `%USERPROFILE%\.power-explorer-e2e\config.json` of the user it runs as. Without a readable config only the discovery host is allowed.

## What the scenarios check

| Spec | Needs |
|---|---|
| `connection.spec.ts`: the tab shows an environment and the dialog from the session menu lists the sandbox as active | the profile connected to the sandbox |
| `network-guard.spec.ts`: another environment and discovery outside the list are blocked in the app; a test that provokes a block without declaring it fails; the live site of the share links is blocked (PER-359) | nothing from the sandbox |
| `fetchxml-round-trip.spec.ts`: FetchXML pasted into the editor is parsed into the tree and rendered back | nothing from the sandbox data |
| `execute-query.spec.ts`: a query on `systemuser` runs and the result table shows rows; another query loaded while the answer is held does not change the columns (PER-246) | any environment has system users |
| `attribute-validation.spec.ts`: an unknown attribute gets an error icon from the metadata validator, a known one does not | metadata of `systemuser` |
| `load-all.spec.ts` (PER-345): Load all reads every page of a `systemuser` query with `count="3"` up to the total of Dataverse, with the query time in the footer; Stop during the first request (message, empty Raw JSON, focus) and during Load all (the received pages stay, the next run starts at the next page); the pause after 50,000 rows on made-up answers | more than six system users |
| `load-all.spec.ts` (PER-395): Load all of a wide made-up result (15,000 rows, 40 columns, a lookup, a column that only the last row has): the values of the first and the last row, and the filter | a `systemuser` table (no rows are read) |
| `disposable-profile.spec.ts` (PER-170): the copy of the profile is signed in and runs a query, only the copy of the test is on the disk, the app refuses a profile outside `profile-copies` | the profile connected to the sandbox |
| `environment-switching.spec.ts` (PER-170): switching to the second environment and back with a `systemuser` query in each and a check of where the requests went; logout, then a restart on the same copy shows no sign-in, and the main profile is unchanged | `secondEnvironmentUrl` that the account can open; the switching test is skipped with a reason without it |
| `session-migration.spec.ts` (PER-286): a copy of the profile rewritten to the settings of an earlier version (one active account and environment) starts connected to them, shows the user name in the session menu and runs a query without a sign-in | the profile connected to the sandbox |

The scenarios for the tasks of the integration branch (PER-160) are grouped by area. The name of a `describe` block carries the number of the task:

| Spec | Tasks | Needs |
|---|---|---|
| `fetchxml-parsing.spec.ts`: Parse, the Fetch form, flags, rejected XML, the editor (cursor, undo, Skip validation, completion), text in an element that does not hold text (warning in the editor and after Parse), errors for a tag that is not closed or a lost quote, spaces and line breaks around the text of `<value>`, comments kept by Parse (before and after the root, on the line of an element, inside an element, sorted with their element; an XML declaration is removed with a warning; a query with comments runs) | PER-72, 73, 122, 123, 124, 125, 129, 130, 131, 132, 133 | rows of `systemuser` (one query runs) |
| `condition-forms.spec.ts`: value field per operator, dates, `entityname`, several values, the values of In as chips (from the XML, the x of a chip, a pasted list of three lines with a comma inside a line, Remove all), two fields for Between and the fiscal period and year operators (From and To written in order, To filled first, the same value twice, an empty To removed on leaving and the error under the pair, the x of a field, a paste of two and of three lines, values beyond the second as chips and Remove all), order warnings, a column picked from the list when its name is already typed (click, Enter), In and Not In on choice, status and Boolean columns picked from a list of options (two picks and an uncheck written as a difference, a code not in the list, `true` from the XML checked as `1`, a letter typed in the list finds the option by its name, Enter codes instead, Between with two fields and without the list); the open list of a choice with 33 options (account Industry) has its selected option in view, with one value and with In | PER-102, 136, 137, 138, 139, 145, 169, 196, 204, 212 (PER-205) | metadata of `account` and `contact` |
| `condition-forms.spec.ts`: the clear button of From and of To of Between, pressed without leaving the field, is an Undo step of its own after the typing, and the field keeps the focus and no error | PER-271 | metadata of `account` |
| `condition-forms.spec.ts`: Remove all of the extra values of Between, pressed right after typing in From, is an Undo step of its own | PER-292 | metadata of `account` |
| `metadata-validators.spec.ts`: exact names, primary keys, alias message, Esc, form and tree, metadata that fails to load and is reloaded | PER-74, 94, 95, 100, 134, 135, 139 | metadata of `account` and `contact` |
| `result-and-dialogs.spec.ts`: Raw JSON panel width, the Request Failed dialog (the response is faked), the message in the Value list (the request is cancelled), a round trip with aggregate and nested link-entities, the row number column pinned after a horizontal scroll (position, opaque background, edge only after a scroll, selected cell keeps the edge), the Raw JSON panel is read-only: typing, paste and undo change nothing, Ctrl+F opens the search, Tab leaves the panel (PER-185) | PER-75, 77, 110, 112, 185 | metadata of `account`, rows of `systemuser` |
| `result-alias-with-dot.spec.ts`: a link-entity with the alias `a.b` and an earlier one with the alias `a`, both with `<all-attributes/>`, keep their own columns in the result table (the `a.b.*` columns come after all `a.*` ones), and a named attribute of a link with the alias `a.b` shows its value under `a.b.name` | PER-221 | rows of `systemuser`, joined to `businessunit` and to `systemuser` by `createdby` |
| `main-process-log.spec.ts`: `main.log` has the token line and no token, address or account name | PER-115 | any environment |

The scenarios for PER-209 (PER-156, PER-190, PER-191). They add to specs listed above:

| Spec | Tasks | Needs |
|---|---|---|
| `metadata-validators.spec.ts`: an alias with a hyphen, a non-ASCII letter, `#` or `$` is an error with the rule in the message; `_x1` and a dot inside an alias are accepted | PER-156 | metadata of `account` |
| `metadata-validators.spec.ts`: `<entity alias="a-b">` and `<entity alias="1a">` have no error mark, Execute is on and the query shows rows (Dataverse ignores the alias of the main entity); the same `a-b` on an attribute is still an error | PER-222 | metadata and rows of `systemuser` |
| `alias-collisions.spec.ts`: a column of a `matchfirstrowusingcrossapply` link named like a column of the main entity marks both (the same column of a plain link does not), a column named like the primary key of the main entity is marked although the key is not selected, the same column of two such links marks both, the same column twice in one such link stays a warning, an alias on a column of such a link is an error, changing the link type in the form takes the errors off and back on | PER-190 | metadata of `account`, `contact`, `businessunit` and `systemuser` |
| `link-entity-types.spec.ts`: `<all-attributes/>` under a `matchfirstrowusingcrossapply` link gives columns under the label of the link, not among those of the main entity, and no raw `Name` column | PER-191 | metadata of `systemuser` and `businessunit`, rows of `systemuser` |

The scenarios for the tasks of the integration branch (PER-165):

| Spec | Tasks | Needs |
|---|---|---|
| `condition-validation.spec.ts`: a new filter, `eq` without a value, `in` without values, `between` with one, two and three values, `between` with two filled values and an empty one, a value on `null`, Skip validation, `not-on` from the XML is an error under Operator (PER-208), a hierarchy operator on a lookup, on an id that is not the key and on the key of a table without a hierarchy is an error and on the key of `account` is not | PER-64, 168, 208 | metadata of `account` |
| `condition-validation.spec.ts`: a condition with a `value` and no operator is an error under Operator and Execute is off until an operator is picked; with an empty operator and no value the error names the operator only; a `valueof` of another type on `null` is not an error and Dataverse runs the query | PER-276 (PER-258, PER-259) | metadata of `account` |
| `alias-collisions.spec.ts`: the same alias on two link-entities or two attributes, an alias equal to another column name, the same attribute twice with one alias: an error icon on every node and Execute off, Skip validation turns it on, a new alias or a deleted node clears the other node; no mark for what Dataverse accepts (an attribute alias equal to a link-entity alias, the entity alias equal to a link-entity alias, the same attribute twice without an alias, aggregate aliases) | PER-69, PER-167 | metadata of `account` |
| `xml-placement.spec.ts`: `condition` under `entity` and a second `entity` cancel Parse, a nested `filter` and a `link-entity` inside a `filter` pass and survive the round trip | PER-71 | nothing from the sandbox data |
| `error-icon-tooltip.spec.ts`: while the list of tables is held back, a node with an unknown table has no error icon and Execute is off; when the list comes, the icon appears with its text and one hover shows it. The marks of the other scenarios are read with `expectError`, `expectWarning` and `errorText` of `support/builder.ts`, which hover once | PER-187 | the list of tables |
| `editor-completion.spec.ts`: the editor lists the values of an attribute; a pick in empty quotes and a pick over a value that is already there (single quotes kept), then Parse; no list for `alias`; the names of the environment (PER-183): an entity, a column of the main entity and the `from`, `to` and column of a link-entity are picked and Parse accepts the query, the list shows the display name, an `entityname` that refers to nothing gets no column list, the operator list leaves out `not-on` (PER-208), the column list of an entityname follows the rule of the form: an alias gives columns, a filtering link and an ambiguous name give none (PER-203) | PER-128, PER-183, 203, 208 | metadata of `systemuser` and `businessunit` |
| `editor-keyboard.spec.ts`: Tab indents and the focus stays in the editor; Esc, then Tab leaves the text as it was, focuses Parse and shows its tooltip with the way out; the editor has the screen reader description | PER-127 | nothing from the sandbox data |
| `execute-editor-text.spec.ts`: Execute with "Editor text" (unknown tag, link-entity alias and aggregate, empty editor, entity that does not exist, the setting after a restart) | PER-92 | rows of `systemuser`, `businessunit` |
| `execute-parse-shortcuts.spec.ts`: Ctrl+Enter executes from the tree, from a field of the form (a plain one and one with a list of names) with the text typed there, and from the editor without a new line; Ctrl+Shift+Enter parses from the editor; a shortcut changed in Settings, Keyboard works and the old one does not; Reset brings the default back (the test puts all shortcuts back at the end) | PER-126 | rows of `systemuser` |
| `filter-form.spec.ts`: a new filter shows And in the form and `and` in the tree and writes no `type`, Or and back write it; the quick find override flags are locked without Is quick find, exclude each other and are cleared with it, an override from the XML stays available; on the sandbox a filter without `type` and one with `type="and"` return nothing for a matching and a non-matching condition, and `or` returns the users | PER-141 | rows of `systemuser` |
| `filter-form.spec.ts`: Undo and Redo that turn off a focused quick find override move the focus to Is quick find | PER-389 | nothing from the sandbox data |
| `nested-filter.spec.ts`: the quick actions of a filter are Condition, Filter and Link; an `or` filter with a nested filter is built in the tree, shows in the XML and runs | PER-140 | metadata and rows of `systemuser` |

The scenario for PER-88:

| Spec | Task | Needs |
|---|---|---|
| `many-to-many.spec.ts`: picking the N:N relationship of `systemuser` and `team` in the link-entity form writes the pair `teammembership` > `team` (Intersect on the outer link, `outer` on both) and Execute runs it; a pair from pasted XML is recognised by the cards of both links and survives the round trip; clearing the entity of the intersect link takes the pair apart | PER-88 | metadata of `systemuser` and `team`, rows of `systemuser` |

The scenarios for PER-148:

| Spec | Task | Needs |
|---|---|---|
| `link-entity-commit.spec.ts`: a search text typed in the Entity field of a link-entity that matches no entity changes nothing when the field is left, and the field shows the entity again; after the entity is cleared and entered again, Restore brings From and To of the relationship back | PER-148 | metadata of `account` and `contact` |
| `link-entity-commit.spec.ts`: All entities pressed (mouse, keyboard) while it is already on and before the relationships arrive stays chosen | PER-270 | metadata of `account` and `contact` |

The scenarios for PER-149:

| Spec | Task | Needs |
|---|---|---|
| `link-entity-types.spec.ts`: a column under an `exists` link and a link with neither From nor To get a warning on their nodes, and Execute stays on; the 16th link-entity gets a warning and deleting a link clears it; the Link type field shows "Returns no columns of this table, only filters the parent rows" for `exists` and `in` and not for `inner` or `outer`; a `matchfirstrowusingcrossapply` link fills its named column in the result table and adds no raw `Name` column | PER-149 | metadata of `systemuser`, `businessunit` and `team`, rows of `systemuser` |
| `link-entity-types.spec.ts`: an `attribute` and an `order` in a link nested in an `exists`, `in` or `matchfirstrowusingcrossapply` link are errors on their nodes and turn Execute off, the type `inner` clears them and the query runs; `<all-attributes/>` there has no error in an aggregate query, which runs | PER-409 | metadata of `systemuser`, `businessunit` and `organization`, rows of `systemuser` |
| `link-entity-types.spec.ts`: a column next to a nested link in a `matchfirstrowusingcrossapply` link is an error, Dataverse rejects that query with Skip validation on, and deleting the nested link clears it; `<all-attributes/>` next to a nested link has no error in an aggregate query, which runs; an `order` in a direct `exists` link is an error (Dataverse rejects it) while its column stays a warning | PER-411, PER-415 | metadata of `systemuser`, `businessunit` and `organization`, rows of `systemuser` |
| `link-entity-types.spec.ts`: `groupby` and `aggregate="countcolumn"` on columns of a `matchfirstrowusingcrossapply` link in an aggregate query are errors that name the function and the link type, Dataverse rejects the query with Skip validation on, and the type `inner` clears them and the query runs | PER-430 | metadata of `systemuser` and `businessunit`, rows of `systemuser` |

The scenarios for PER-70 and PER-154:

| Spec | Tasks | Needs |
|---|---|---|
| `link-in-filter.spec.ts`: Filter > Link gets `link-type="any"`, a filter inside it is built in the tree and Execute runs it (a link that only filters offers Filter and Link, no Attribute); the list of a link in a filter has the four filter types and no link outside a filter has them; `inner` in a filter and `any` under a link-entity are errors on their nodes with the texts of the spec and turn Execute off, the wrong type stays first in the list until another is picked, a right type clears the error; an Attribute in a link of type `any` is an error without "Add another", and a type change clears it; the panel of an All Attributes node in a link that only filters shows the error of the node instead of the note, and the note is back after the type changes | PER-70, PER-154, 212 (PER-197) | metadata and rows of `systemuser` and `businessunit` |
| `link-in-filter.spec.ts`: a link of type `all` without a condition is an error, Dataverse rejects the query with Skip validation on, and a condition added in the tree clears it and the query runs; a `matchfirstrowusingcrossapply` link nested in an `any` link without a condition is an error and rejected too | PER-420 | metadata and rows of `systemuser`, metadata of `businessunit` and `organization` |
| `link-in-filter.spec.ts`: an `all` link whose condition is only in its second nested link is an error until the first one has a condition; an `all` link that starts with an `exists` link to another table is an error that the type `any` clears; an `all` link with a link in a filter of a nested link is an error that the type `inner` clears; Dataverse rejects each of the three with Skip validation on and runs the fixed query; an `any` link with a `matchfirstrowusingcrossapply` link followed by another link has no error and runs; below an `exists` link an `all` link with a `matchfirstrowusingcrossapply` link and no condition is an error that Dataverse rejects, and with a condition it has no error and runs | PER-429 | metadata and rows of `systemuser`, metadata of `businessunit` and `organization` |

The scenarios for PER-198:

| Spec | Task | Needs |
|---|---|---|
| `quick-actions.spec.ts`: the quick actions of an entity and of a link-entity are Attribute, Filter, Order and Link, with no All Attributes, and every button of the toolbar, also the copy and delete buttons on the right, lies inside the left panel at its minimum width of 392 px (the boxes are compared, because a cut-off button still counts as visible); `<all-attributes/>` from the XML is still parsed, shown in the tree and rendered back | PER-198 | nothing from the sandbox data |

The scenarios for PER-319:

| Spec | Task | Needs |
|---|---|---|
| `tree-eye-column.spec.ts`: the Fetch and Entity rows have no eye; the eye of a node that is on is hidden at rest and the eye of a turned-off node is shown; the centre of the eye is under the centre of the Fetch chevron for an attribute that is on or off, a link-entity and the columns under it, and stays there after the eye turns a node off; the toolbar of a link-entity at the minimum panel width is one row of 28 px buttons that do not overlap and stay inside the panel | PER-319 | metadata of `systemuser` and `businessunit` |
| `tree-eye-column.spec.ts`: a click on the eye, with the focus in the tree or in the editor, leaves it on the tree: the arrows move the selection and Space does not press the eye again | PER-336 | metadata of `systemuser` and `businessunit` |

The scenarios for PER-223:

| Spec | Task | Needs |
|---|---|---|
| `alias-collisions.spec.ts`: a `matchfirstrowusingcrossapply` column named like the primary key of the main entity is an error in an ordinary query and has no mark in a `distinct` one, which runs (Dataverse does not add the key there); in an aggregate query a column with `aggregate="count"` and an alias has no mark and runs, a `groupby` column with an alias is still an error | PER-223 | metadata of `businessunit` and `systemuser`, rows of `businessunit` |
| `alias-collisions.spec.ts`: an alias equal to the automatic name of a link-entity without one marks both links and turns Execute off, Dataverse rejects that query with Skip validation on, and a new alias clears it; the same name outside a link in a filter has no mark and runs | PER-385 | rows of `account` |
| `alias-collisions.spec.ts`: one alias on a link of the main query, of a subquery and of a filter has no mark and the query with its `entityname` order and `valueof` runs; twice inside one subquery both links are marked; `entityname` or `valueof` for which Dataverse cannot read one of the links is an error of the condition; each rejected query is rejected by Dataverse with Skip validation on | PER-399 | rows of `account` |
| `alias-collisions.spec.ts`: an `entityname` of a link in a subquery, with an alias repeated between the main query and that subquery, is an error of the condition that names the repeated alias; Dataverse rejects the query with Skip validation on, and a new alias clears the error and the query runs | PER-418 | rows of `account` |

The scenarios for PER-177 and PER-186:

| Spec | Tasks | Needs |
|---|---|---|
| `builder-actions.spec.ts`: a turned-off filter changes the result, shows as an `off:` comment and can be turned on again; Dataverse accepts a filter whose conditions are all turned off; Ctrl+/ turns the selected node off and on and refuses the entity; Undo and Redo after a delete (keys); Ctrl+Z in the editor goes to the builder history when the editor has no text history; Move up changes the order in the XML and the order of the result columns; Move at the end of the list; the row menu from Shift+F10; Ctrl+D; the tree roles, arrows, Home, End, collapse, expand and Delete; Enter and Esc between the tree and the form; the focus goes to the first empty field of the form after Add link and Add another (row and form), to the tree after Duplicate (keys and row menu), and stays on the tree after a click on a row; Ctrl+Z in a field erases text that is not applied yet and keeps the node and the focus, an applied value is a builder step and the focus returns to the field with the same id, and goes to the tree when the field is gone; the ⋯ button opens the row menu and the row buttons take no room at rest; a comment in the editor has the muted color and the hint is at least a line of code high; the hint shows the pressed keys (Ctrl+Shift+Z); Ctrl+Z in the editor keeps the redo of typed text; the dot follows the focus; a hint with a repeat count; the Shortcut hints setting; Ctrl+, from the tree and from the editor; Copy XML | PER-177, PER-186 | rows and metadata of `systemuser` |
| `builder-actions.spec.ts`: the Fetch row keeps the label `Fetch` after Distinct and Total record count are unchecked with an empty Top; its row menu does not offer Add another | PER-275 (PER-267, PER-268) | nothing from the sandbox data |

The scenarios for PER-150:

| Spec | Tasks | Needs |
|---|---|---|
| `total-count-advanced.spec.ts`: the footer shows `2 of N rows` for a query with `returntotalrecordcount` (`true` and `1`) and only the loaded rows without it; the Advanced Options of the Fetch form are open for a data source or `useraworderby` and closed otherwise; "Sort choices by number" writes and reads `useraworderby`; in the smallest window the row count, Load more and the pager of the footer do not overlap (PER-184) | PER-150, 212 | rows of `systemuser` |

The scenarios for switching the environment and logging out (PER-171). All of them run on a copy of the profile. Logic of queries is checked on the first environment; on the second one a test only switches to it, reads metadata and runs a base query. Nothing is created there:

| Spec | Tasks | Needs |
|---|---|---|
| `environment-connect.spec.ts`: connecting from the list, from Recent and by URL; picking the active environment only closes the dialog; the choice survives a restart; two connects in a row through the bridge leave the last one (the first answers "superseded") | PER-16, 17, 26, 114 | `secondEnvironmentUrl` |
| `environment-connect.spec.ts`: while a connect runs, no bin of a recent environment is shown at rest; hover and keyboard focus show it | PER-294 | `secondEnvironmentUrl` |
| `environment-switch-queries.spec.ts`: after a switch the tree, the editor and the shown rows stay, no request goes to the environment that was left, the executed query is not sent again, the lists are asked for again on every return; the lists of the two environments are not mixed (faked answers that differ per environment); a switch while Execute runs leaves an empty panel, no error and no toast; a switch while Load more runs keeps the rows and shows "Environment changed: run the query again to load the rest", and Load more works after the return; the check of a table name follows the environment (a table that only the first one has is "not found" on the second, found again on return, and a late answer of the first one does not change it); "Could not check" on a table and on a column is checked again after a switch; the names in the editor list follow the environment (faked answers that differ per environment, also after a return) | PER-10, 14, 16, 20, 30, 85, 100, 134, 183 | `secondEnvironmentUrl`; rows of `systemuser` (at least two for Load more); metadata of `account`. The table-name test is skipped with a reason when the two environments have the same tables |
| `logout.spec.ts`: after a logout the lists and the Value list are empty (with the reason), Execute sends nothing and says "Connect to an environment to run the query", no request goes to a Dataverse environment and no sign-in starts; `main.log` after a switch and a logout has no token, address, environment or account name | PER-16, 38, 85, 110, 114, 115 | metadata of `account`; the `main.log` test also needs `secondEnvironmentUrl` |

The restart after a logout (the sign-in does not come back) is the PER-170 test in `environment-switching.spec.ts`. A held answer is a request that the test keeps back with `window.route` and lets go later, so no scenario waits for a fixed time.

PER-26 once said "Already connected" for the active environment. The dialog no longer does: it marks the entry "Active" and closes. The scenario checks that.

The scenarios for PER-151:

| Spec | Tasks | Needs |
|---|---|---|
| `form-errors.spec.ts`: a new attribute is not red and shows its error after the empty field is left; a query from XML with a wrong column shows the error at the field at once; a disabled Execute lists the errors on hover, Tab and click and sends no request; a valid name typed in Entity runs with the new name on the first click of Execute, an invalid one runs nothing and opens the reason | PER-144 | metadata of `account` and `systemuser`, rows of `team` |
| `selection-rules.spec.ts`: after a delete the selection goes to the previous sibling or the parent, Parse keeps the selected condition (and the form that opens does not change the query), collapsing a link-entity selects it only when the selected node was inside; selecting every node with a click and with the keys changes neither the XML nor the Undo history | PER-151, PER-247 | nothing from the sandbox data |
| `selection-rules.spec.ts`: by their keys, Undo selects the node selected before the action (after a delete of a value by its row button, also after a move to another node; after Parse), Redo the one selected after it, and Undo opens the closed branch of that node | PER-265 | nothing from the sandbox data |

The scenarios for PER-178:

| Spec | Task | Needs |
|---|---|---|
| `node-highlight.spec.ts`: a click on a condition fills its line and puts one bar in the gutter, a click on a link-entity with children fills its two tag lines and puts a bar on every line of the block; a character typed in the editor takes the marks away and deleting it brings them back; a node out of sight (the 141st of 150 attributes) is scrolled to its opening tag, and Parse does not scroll | PER-178 | nothing from the sandbox data |

The scenarios for PER-65:

| Spec | Tasks | Needs |
|---|---|---|
| `fetch-top-paging.spec.ts`: Page size, Page or Total record count next to Top mark Top and the Fetch node and disable Execute, clearing Top or the other field removes the error; FetchXML pasted into the editor with `top` and `count` or `returntotalrecordcount="true"` is marked at once; `returntotalrecordcount="false"` is valid | PER-65 | metadata of `systemuser` |

The scenarios for PER-121:

| Spec | Task | Needs |
|---|---|---|
| `unparsed-edits.spec.ts`: the mark "Unparsed edits" at Parse shows while the editor text differs from the tree and goes with Undo and with Parse; Execute over such text asks first (Cancel, Esc, Discard and execute, Parse and execute, a text that does not parse says "Query not run." and shows the Xml tab); a disabled Execute shows the reason with the unparsed edits first and asks nothing; a character typed in a form field, in the Entity field (its list closes), a delete and an add of a node ask first, and Cancel, Discard edits and Parse edits do what the dialog says; the clear button of a field asks first (Cancel keeps the value and the focus on the button, Discard edits clears it and focuses the field with its list closed); a click, Tab and selecting a node ask nothing | PER-121 | rows of `systemuser`; metadata of `systemuser` |
| `unparsed-edits.spec.ts`: a shortcut that asks first shows no hint while the question is open and none after Cancel (Delete); after Discard edits the hint says what was done (Ctrl+/ says "Turn off") | PER-275 (PER-261) | metadata of `systemuser` |
| `unparsed-edits.spec.ts`: Ctrl+Z in a field of the form over unparsed edits: after Discard edits the same field of the restored query has the focus, after Cancel the focus and the value stay | PER-289 | metadata of `systemuser` |

The scenarios for PER-68:

| Spec | Task | Needs |
|---|---|---|
| `order-condition-columns.spec.ts`: a mistyped column of an order and of a condition gives an error icon and turns Execute off, picking the column clears both; `entityname` on a link-entity alias, on the name of an aliased link-entity and on the main entity name; an `entityname` that nothing answers to; a condition before its link-entity in the XML; renaming the alias; an empty order, an alias alone in an ordinary query, an aggregate query with an order by alias that runs, two orders on one column stay a warning and the query runs, also with the other direction and with an `entityname` (PER-208: the sandbox accepts them) | PER-68, 208 | metadata of `account` and `contact`, rows of `systemuser` |

The scenarios for PER-147:

| Spec | Task | Needs |
|---|---|---|
| `condition-value-format.spec.ts`: an Owner column offers its own operators (the user and team ones, no `under` or business unit ones) and the query with a team operator runs; an operator from the XML that the list does not offer stays; `abc` and `1,5` in a whole number column, a bad `<value>` of `In`, a broken GUID and a date that does not exist turn Execute off and the error shows at the field, fixing them turns it on and the query runs; `On` shows a date field without a time and the query with a time in the XML runs and keeps the time; a Boolean written `true` shows the option for `1` and the XML keeps `true` | PER-147 | metadata of `account` (`ownerid`, `numberofemployees`, `accountid`, `createdon`, `donotemail`) |

The scenarios for PER-143:

| Spec | Task | Needs |
|---|---|---|
| `entity-columns-note.spec.ts`: an `account` with an attribute, an order and a condition on `name` is changed to `contact`: the Entity form says "3 nodes use columns that contact does not have", the three nodes get an error icon, Execute is off, the XML keeps all three, the field is not invalid and points to the note with `aria-describedby`; changing it back clears the note and turns Execute on; deleting nodes changes the number and the singular text; the same note in the form of a link-entity stands above the card of the link, the field points to both, and changing the entity back clears it | PER-143 | metadata of `account` and `contact` |

The scenarios for PER-142:

| Spec | Task | Needs |
|---|---|---|
| `entityname-field.spec.ts`: the Entity field of a new condition and a new order picks a link-entity, writes its alias to the XML (first in an order) and the query runs, the tree shows `bu.name`; another Entity makes a column it does not have an error under Attribute at once and turns Execute off, the operator and the value stay in the XML while their inputs are hidden (PER-189), going back clears the error and shows them; no field in a query without a link-entity; an order inside a link-entity with an `entityname` is an error under Entity, clearing it fixes it; the hint under an outer link-entity (filter and condition) and none under an inner one; the hint of an order in a link-entity | PER-142 | metadata of `systemuser` and `businessunit`, rows of `systemuser` |
| `entityname-field.spec.ts`: an order cannot sort by a link inside an `exists` link (not in the Entity list, an error when typed, Execute off) while a condition with the same `entityname` runs; a table name that a nested link shares is ambiguous for an order and off in the list; the main entity name with a nested link to the same table runs | PER-406 | metadata of `systemuser`, `businessunit` and `organization`, rows of `systemuser` |
| `entityname-field.spec.ts`: an `any` link under the entity takes its table name in an order (an error, Dataverse rejects the query); an order by the name of the main entity next to a link to it has no error, the switched-off link entry is not the selected one, and the query runs; an alias wins over the table of an unaliased link, its columns are offered and the query runs | PER-412, PER-413, PER-414 | metadata and rows of `systemuser`, metadata of `businessunit` |
| `entityname-field.spec.ts`: with the main table name as the alias of a link, a condition by that name reads the main entity: a column of the link is an error and Dataverse rejects the query, a column of the main entity has no error and runs, the link entry is off and not the selected one; an order by that name still reads the link | PER-428 | metadata and rows of `systemuser`, metadata of `businessunit` |
| `condition-unknown-column.spec.ts`: a column the entity does not have (from the XML, or typed and confirmed) hides Operator and Value, and the XML keeps the operator and the value, also after a return to the node; fixing the name brings both back; the clear button of the column gives `eq` without a value; a condition without a column in the XML is not changed by opening its form; `<value>` under `eq` is an error under Value that names the reason (also with `value=`, gone when the `<value>` is deleted), `in` with `<value>` is not | PER-189, PER-146 | metadata of `account` |

The scenarios for PER-179:

| Spec | Task | Needs |
|---|---|---|
| `sort-hints.spec.ts`: `distinct` without an order is a warning on the Fetch node (tooltip text) that goes when an order is added, and Execute stays on; no warning with `top`, without `distinct` or with an order in a link-entity; the Order form says "sorted by label" for a choice column, "by number" with `useraworderby`, "by the name of the related record" for a lookup, and nothing for other columns, and follows the picked column | PER-179 | metadata of `account` |

The scenarios for PER-153:

| Spec | Task | Needs |
|---|---|---|
| `link-entity-messages.spec.ts`: a request of the relationships of `account` that fails is named on the card and in the Entity list ("Could not load the relationships of account", not "No relationship between"), and Reload metadata brings the relationship back; a list of tables that fails gives an attribute "Parent entity could not be checked", an order "The entity of this column could not be checked", From "Link entity could not be checked" and To "Parent entity could not be checked" (not "not valid"); the same typo in From and in To gives the same text; an Image column (`entityimage`) is "a column of contact, but this app does not support joins on its type" in From and To and is not offered; the Entity list stays on the screen with its reason (no match in Relationships and in All entities, parent not checked, the list of tables did not load); the Intersect line and the Duplicate attributes setting show the new texts; `<entity alias="a">` is accepted and the query shows rows | PER-153 | metadata of `account`, `contact` and `systemuser`, rows of `systemuser` |

PER-117 (`strictNullChecks` for `platform`, `services`, `models`) changes no behaviour of the window. It has no scenario of its own: the full run and `npm run check:strict` cover it. Sign-in in the extension is not reachable from these tests.

PER-164 (`check:strict` covers everything but `components/query-builder`, specs included) changes no behaviour of the window. It has no scenario of its own: `connection.spec.ts`, `environment-connect.spec.ts` and `environment-switching.spec.ts` cover the toolbar dialog it touched, and `npm run check:strict` covers the rest.

`execute-editor-text.spec.ts` changes the setting "Execute with Skip validation" in the shared test profile. Every test puts the default (Query tree) back when it ends; a run that is killed half-way can leave "Editor text" behind: set it back in Settings, Query builder.

No task of this list has a scenario for: PER-99 (`.gitignore`), PER-113 (strict compiler option, build only), PER-114 (the sign-in pages need an interactive sign-in; switching and signing out are covered by PER-170 and PER-171), PER-116 (lint limit).

Still manual, because a test cannot do it: an interactive sign-in and a sign-in that is cancelled or closed, switching accounts, a tenant other than the one of the sandbox, the extension build (its sign-in window, joining a sign-in that is open, replacing it by another environment), and an installed build. Also manual: the look of the dialog and the toasts in the light and the dark theme, and "Load more" in the "Editor text" mode for a query without `top` (PER-92). No table from `scripts/test-schema/` is needed yet.

A scenario that needs a failing request fakes it with `window.route(...)` (cancel or fulfil). The request never reaches the sandbox, so the rule of the guard that nothing leaves for another host still holds. The scenarios only read: none of them creates or changes a record.

The scenarios for PER-240 guard the move to the new query model (epic PER-7). Each form has its own spec file, so it can be run alone. They check only what the user sees: the text, the cursor, the focus and the element of a field, the XML, the tree and the request of Execute.

| Spec | Task | Needs |
|---|---|---|
| `form-state-fetch.spec.ts`, `form-state-entity.spec.ts`, `form-state-attribute.spec.ts`, `form-state-order.spec.ts`, `form-state-condition.spec.ts`, `form-state-value.spec.ts`, `form-state-link-entity.spec.ts`: typing key by key, also in the middle of the text, keeps the field (a new element with the same id fails); a value typed right before Execute, Parse (mouse) or another node is not lost; Undo and Redo change what the open form shows; a collapsed node stays collapsed and the editor marks the same node after an edit and Undo; a new order and a new link-entity have no red field while Execute is off | PER-240 | metadata of `account` and `contact` |
| `form-state-filter.spec.ts`: the form has no text field: a switch of the type or a checkbox keeps the focus and the element; Undo and Redo; the collapsed filter and the marked node | PER-240 | metadata of `account` |

The number of Undo steps of an action is not fixed: a test presses Undo until the field shows the old value.

The scenarios for PER-248:

| Spec | Task | Needs |
|---|---|---|
| `form-parse-key.spec.ts`: Ctrl+Shift+Enter right after typing keeps a name in the Entity field of the entity and of a link-entity, and a value in the list of the In operator, which the fields apply on Enter or when they are left | PER-248 | metadata of `account` and `contact`, the test table `pet_category` (`scripts/test-schema/`) |
| `form-parse-key.spec.ts`: Ctrl+Shift+Enter, Ctrl+Enter and Enter take the typed table `task` of a link-entity and of the entity, not a similar one, also with the pointer resting on another option; a typed column of an attribute too; Enter takes the option the arrows moved to | PER-266, PER-262 | metadata of `account` and `contact`, the list of tables |
| `form-parse-key.spec.ts`: a list that opens under a resting pointer highlights no option and Enter keeps the typed text; a list that the arrows scroll under it keeps the highlight of the keys | PER-291 | metadata of `account` and `contact` |
| `form-parse-key.spec.ts`: after a wheel scroll the highlight is on the option under the pointer and Enter takes it; a list opened again while it is closing has no highlight from before | PER-328, PER-329 | metadata of `account` and `contact` |

The scenarios for PER-245:

| Spec | Task | Needs |
|---|---|---|
| `validation-states.spec.ts`: while the columns of `account` are held back, a disabled Execute already lists a `top` that is out of range, and the column has no error icon; after the column list failed, an edit of one alias asks for it again and takes "Could not check" off the attribute, the condition and the order | PER-245 | metadata of `account` |

The scenarios for PER-249:

| Spec | Task | Needs |
|---|---|---|
| `aggregate-forms.spec.ts`: a column with Group by, Date grouping Month and UTC is changed to Sum in the form: one click on Undo brings all three fields back, and Redo gives Sum again | PER-249 | metadata of `systemuser` |

The scenarios for PER-250:

| Spec | Task | Needs |
|---|---|---|
| `form-state-condition.spec.ts`: another column is picked from the list over an In condition with two values: one click on Undo brings back the column, the operator and both values, and Redo drops them again | PER-250 | metadata of `account` |

The scenarios for PER-251:

| Spec | Task | Needs |
|---|---|---|
| `many-to-many.spec.ts`: a link to `team` with a column becomes the N:N pair through the relationship list: one click on Undo brings back the query as it was | PER-251 | metadata of `systemuser` and `team` |

The scenarios for PER-252:

| Spec | Task | Needs |
|---|---|---|
| `form-state-condition.spec.ts`: another column is typed key by key over a Not Equal condition with a value and taken with Enter: one click on Undo brings back the column, the operator and the value, and Redo takes the new column again | PER-252 | metadata of `account` |

The scenario for PER-264:

| Spec | Task | Needs |
|---|---|---|
| `about-dialog.spec.ts`: About opens from the application menu with the heading "Power Explorer" and "Made by", and without the old text | PER-264 | nothing from the sandbox data |

The scenarios for PER-320:

| Spec | Task | Needs |
|---|---|---|
| `theme-menu.spec.ts`: a theme picked in the toolbar sets the `dark` class and Settings shows it, a change in Settings shows on the button, its tooltip and the menu; the menu works from the keyboard and the focus returns to the button; the choice survives a restart | PER-320 | nothing from the sandbox data |
| `about-dialog.spec.ts`: the website button of About has the address of the site and hands it to the system browser, which a profile copy refuses and counts, and the window stays on the app | PER-320 | the profile connected to the sandbox |

The scenario for PER-302:

| Spec | Task | Needs |
|---|---|---|
| `spell-check.spec.ts`: the app has no spell checker language, so Electron has no dictionary to download, also on a copy of the profile that remembers `en-US` from an earlier version | PER-302 | the profile connected to the sandbox |

The scenarios for PER-315:

| Spec | Task | Needs |
|---|---|---|
| `surface-shades.spec.ts`: in the dark and the light theme the left side has the background of the tab strip and not that of the right side, and the track of the Value / Column switch differs from the left side and from the shared `--muted` | PER-315 | metadata of `systemuser` |

The scenarios for PER-333:

| Spec | Task | Needs |
|---|---|---|
| `tab-strip-buttons.spec.ts`: in the light and the dark theme "+", the theme and the menu button are 32 px circles with a 19 px icon, have no fill at rest, the same fill on hover and a stronger one while their menu is open | PER-333 | nothing from the sandbox data |
| `about-dialog.spec.ts`: in both themes the Telegram, LinkedIn and Email links are 36 px squares with a 20 px mark on one line and get a `--ring` border on keyboard focus; Telegram and LinkedIn are handed to the system browser, which a profile copy refuses and counts | PER-333 | the profile connected to the sandbox |

The scenarios for PER-323, PER-324, PER-326, PER-335, PER-336 and PER-337:

| Scenario | Issue | Needs from the sandbox |
|---|---|---|
| `tab-strip-buttons.spec.ts`: in a window of 800 and 600 px, with one tab and with six, "+", the theme and the menu button are inside the window and the theme tooltip opens below its button; the page of the tab scrolls sideways and the strip stays | PER-323, PER-335 | the profile connected to the sandbox |
| `about-dialog.spec.ts`: both columns of About use the font of the app | PER-324 | nothing from the sandbox data |
| `about-dialog.spec.ts`: the About window and the environment window are named by their headings | PER-387 | the profile connected to the sandbox |
| `unparsed-edits.spec.ts`: in both themes "Discard edits", an outline button, gets a `--ring` border on keyboard focus | PER-337 | metadata of `systemuser` |
| `unparsed-edits.spec.ts`: a click on the eye with unparsed edits gives the focus to the question, and after Cancel or Discard edits the tree has it | PER-336 | metadata of `systemuser` |
| `aggregate-forms.spec.ts`: in both themes the "Use …" button inside Alias has a border | PER-326 | metadata of `systemuser` |
| `column-picker.spec.ts`: the "Columns" row of the entity form opens the column picker; three columns are added and one removed by one Apply, one Undo takes all of it back and the query with the new columns runs; an unticked column with an alias, a comment or a second node is listed with Keep, a column that is not listed for the table cannot be unticked, Cancel changes nothing; where the focus goes after Keep and after both "Try again" buttons; the checkbox of the header ticks and unticks what the search shows and nothing else; Required, On forms and In views narrow the list, forms and views are asked for only when their filter is turned on, and a refused request for forms leaves the list working and can be tried again; "Choose columns..." of the tree row menu on a link-entity; a node without a table and a link that only filters; keys, virtual rows and scrolling on `contact`; the unparsed edits question comes first; the hints of All Attributes and of an aggregate query | PER-353 | rows and metadata of `systemuser` and `businessunit`, metadata, main forms and public views of `account`, metadata of `contact` |

The scenario for PER-362:

| Spec | Task | Needs |
|---|---|---|
| `surface-shades.spec.ts`: in the dark and the light theme the gutter of the editor, also at the cursor line, has the `--muted` fill and the editor behind the code does not, and the line numbers have the `--muted-foreground` color | PER-362 | nothing from the sandbox data |

### Spec files per step of the epic

Run the files of the step on the branch of its task. A form that moves to another step takes its `form-state-*` file with it. Names are without `.spec.ts`.

| Step | Task | Spec files |
|---|---|---|
| 2.1 validation and Execute | PER-245 | `attribute-validation`, `condition-validation`, `condition-unknown-column`, `condition-value-format`, `alias-collisions`, `metadata-validators`, `order-condition-columns`, `entity-columns-note`, `link-entity-messages`, `form-errors`, `error-icon-tooltip`, `fetch-top-paging`, `aggregate-forms`, `execute-editor-text`, `execute-parse-shortcuts`, `form-state-order`, `form-state-link-entity`, `validation-states` |
| 2.2 editor, render, warnings, result columns | PER-246 | `fetchxml-parsing`, `fetchxml-round-trip`, `xml-placement`, `editor-completion`, `editor-keyboard`, `node-highlight`, `unparsed-edits`, `execute-query`, `execute-editor-text`, `result-and-dialogs`, `result-alias-with-dot`, `total-count-advanced`, `sort-hints`, `link-entity-types`, `selection-rules`, all `form-state-*` |
| 2.3 tree panel, selection, action buttons | PER-247 | `builder-actions`, `selection-rules`, `node-highlight`, `quick-actions`, `nested-filter`, `link-in-filter`, `error-icon-tooltip`, `metadata-validators`, `unparsed-edits`, `execute-parse-shortcuts`, all `form-state-*` |
| 3.1 fetch, entity, filter, value, all-attributes forms and the shared form parts | PER-248 | `form-state-fetch`, `form-state-entity`, `form-state-filter`, `form-state-value`, `form-parse-key`, `fetch-top-paging`, `total-count-advanced`, `filter-form`, `form-errors`, `metadata-validators`, `suggestion-order`, `builder-actions`, `quick-actions`, `execute-parse-shortcuts`, `unparsed-edits`, `aggregate-forms`, `entity-columns-note`, `link-in-filter`, `entityname-field` |
| 3.2 attribute form and aggregates | PER-249 | `form-state-attribute`, `aggregate-forms`, `attribute-validation`, `alias-collisions`, `form-errors`, `metadata-validators`, `suggestion-order`, `multi-select-and-virtual-columns`, `execute-parse-shortcuts` |
| 3.3 condition and order forms | PER-250 | `form-state-condition`, `form-state-order`, `condition-forms`, `condition-column-compare`, `condition-unknown-column`, `condition-validation`, `condition-value-format`, `date-only-operators`, `lookup-operators`, `hierarchy-operators`, `entityname-field`, `multi-select-and-virtual-columns`, `suggestion-order`, `nested-filter`, `sort-hints`, `order-condition-columns` |
| 3.4 link-entity form | PER-251 | `form-state-link-entity`, `link-entity-commit`, `link-entity-messages`, `link-entity-types`, `link-in-filter`, `many-to-many`, `entity-columns-note`, `alias-collisions`, `metadata-validators` |
| 4.1 the new store is the source | PER-252 | the full suite: `npm run e2e:full` |
| 4.2 the old model is removed | PER-253 | all `form-state-*`, `builder-actions`, `unparsed-edits`, `fetchxml-parsing`, `fetchxml-round-trip`, `xml-placement`, `condition-validation`, `alias-collisions`, `execute-query` |

## Writing a test

Playwright does not check types. `npm run check:strict` does it for this folder (`e2e/tsconfig.json`), also in CI.

Import `test` and `expect` from `e2e/support/fixtures.ts`. The fixtures `app` (the Electron application), `window` (its page), `sandbox` (the validated config) and the automatic `network` check are available. `e2e/support/editor.ts` pastes FetchXML into the editor (see "The clipboard"); typing would make the editor close quotes and brackets. A test that has to restart the app calls `network.closeApp()` and starts the next one with `launchApp()` (see `execute-editor-text.spec.ts`).

A test that skips because the second environment is not available says why (`test.skip(condition, reason)`). A connection failure for another reason fails the test.

Never write a real environment address, tenant or account name into a test, a comment or an example. Take the sandbox from `sandbox`.

The scenarios for PER-172:

| Spec | Task | Needs |
|---|---|---|
| `lookup-operators.spec.ts`: the request for the lookup targets is answered with the targets of `createdby`; `createdby` (to `systemuser`) offers the user operators and not the business unit ones, `owningbusinessunit` the other way round, `primarycontactid` and the key `accountid` neither, the key `systemuserid` of `systemuser` the user operators; `eq-userid` from the XML on `primarycontactid` stays in the select, Execute is on and the query runs | PER-172 | metadata of `account` and `systemuser` |

The scenarios for PER-176:

| Spec | Task | Needs |
|---|---|---|
| `hierarchy-operators.spec.ts`: the key `accountid` offers Under, Above and the other hierarchy operators (the request for the hierarchical keys names `accountid`) and a query with Under runs; the lookup `parentaccountid` offers none and asks for no hierarchy; the key `contactid` of a table without a hierarchy offers none; Under from the XML on `parentaccountid` stays in the select with its value (the query is not run, Dataverse rejects it). `lookup-operators.spec.ts` (PER-172) no longer expects Under and Above on a lookup | PER-176 | metadata of `account` and `contact` |

The scenarios for PER-66:

| Spec | Task | Needs |
|---|---|---|
| `aggregate-forms.spec.ts`: a query built only in the forms (Aggregate on the Fetch node, Group by with Date grouping Month, Count rows, an order by the alias) shows the XML and runs with rows; Aggregate on an ordinary query shows the card "1 attribute and 1 order do not fit", Show first opens the order, and fixing the attribute and the order turns Execute on; XML with `groupby` and `aggregate` on one attribute shows "Group by + Count rows (count)" and the error, the XML stays as it was, and choosing Group by keeps one; an order with a column in an aggregate query is an error under Alias and choosing the alias clears it; `dategrouping` without Group by is a warning under the field (no `aria-invalid`, a warning mark in the tree, Execute on); Sum on a text column is an error under Use as and Count rows clears it | PER-66 | metadata of `systemuser`, rows of `systemuser` |
| `aggregate-forms.spec.ts`: `aggregate="false"` in an ordinary query has no error and no function in the tree and the query runs; in an aggregate query `groupby="false"` next to a function and `aggregate="false"` next to Group by keep one role in the form and the query runs | PER-276 (PER-259) | metadata and rows of `systemuser` |

The scenarios for PER-175:

| Spec | Task | Needs |
|---|---|---|
| `date-only-operators.spec.ts`: `birthdate` (behavior DateOnly) offers no Last X Hours, Next X Hours, Older Than X Hours or Older Than X Minutes, its Equal field is a day without a time, and the query runs; `createdon` keeps the four operators and a field with a time; `lastusedincampaign` (format DateOnly, behavior UserLocal) keeps them too and a query with Last X Hours runs; Last X Hours from the XML on `birthdate` stays in the select with its value and is not run; a time in the value of Equal on `birthdate` stays in the query while the field shows the day. Metadata check: the answer names the format and the behavior of these columns | PER-175 | metadata and rows of `contact` |

The scenarios for PER-152:

| Spec | Task | Needs |
|---|---|---|
| `suggestion-order.spec.ts`: a filled attribute, order, condition and entity field open the full list with the current value first and other names after it; typing `name` in the attribute field and `contact` in the entity field puts the exact match first; after a pick the list is full again | PER-152 | metadata of `account` and `contact` |

The scenarios for PER-215 (they close PER-200 and PER-174):

| Spec | Task | Needs |
|---|---|---|
| `multi-select-and-virtual-columns.spec.ts`: a multi-select choice column in a condition (the operator list is Equal, Not Equal, In, Not In, Null, Not Null, Contain Values and Does Not Contain Values; Null has no value field; Contain Values picks its values from the options of the column, writes one value node for each and runs; Does Not Contain Values from the XML shows its values as checked options; a value that is not a number is an error; the column list offers the column and not the File, the Image or the companion column; the column is picked with its operators; the column as an attribute runs), an order or a Group by on it is an error and the Order list does not offer it, and MultiSelect, File and EntityName columns in From and To are accepted, the Image column and the companion column keep their message, the lists offer them, a join on a multi-select column runs and joining it to an id gets the type warning | PER-215 | the test table `pet_project` with `pet_channels`, `pet_contract`, `pet_logo` and `owneridtype` (`scripts/test-schema/`) |

The scenarios for PER-363:

| Spec | Task | Needs |
|---|---|---|
| `hidden-columns.spec.ts`: `owneridname` in a condition and in an order is no error, the condition form shows Operator and Value, and the query runs; as an attribute it is a warning in the tree and under the field while Execute stays on; the column list of a condition and the completion of the editor do not offer it; the name column of a multi-select choice in a condition or an order, an order by an image and a Group by on the name column of a choice are errors | PER-363 | metadata of `account`, rows of `account`, the test table `pet_project` with `pet_channels` and `pet_logo` (`scripts/test-schema/`) |

The scenarios for PER-173:

| Spec | Task | Needs |
|---|---|---|
| `condition-column-compare.spec.ts`: the Value and Column switch (offered for Equal, not for Like, Null and In), Column leaves only `valueof` in the XML and Value only `value`, a condition from the XML with `valueof` opens in the Column mode, the list offers the other columns of the same type and `alias.column` of a link-entity (`pc.` narrows it to the link), the errors under Column (empty, no such column, no such alias, another type), typed text is written to the node only on a pick, Enter or leaving the field, the answer to a text without a match comes before the note about a link-entity without an alias, Like with a `valueof` from the XML is an error and the clear button leaves the Column mode and gives the focus to Value, choosing Like drops the column, a query that compares two columns runs | PER-173 | metadata of `account` and `contact` |
| `condition-column-compare.spec.ts`: a `valueof` that names a link-entity of type `exists` or `in` from outside it is an error under Column, the list does not offer its columns and Execute is off | PER-290 | metadata of `account` and `contact` |
| `condition-column-compare.spec.ts`: the same for a `matchfirstrowusingcrossapply` link and for a link inside it, each with its own reason under Column; with `entityname` of a link inside it, a comparison with a column of that link has no error and the query runs | PER-407 | metadata of `account`, `contact` and `organization`; rows of `systemuser` |
| `condition-column-compare.spec.ts`: inside a link, `valueof` with the alias of that link in a filter is an error under Column and turns Execute off, and without the alias the query runs; the alias of a cross apply link around the condition is an error and its columns are not offered | PER-408 | metadata of `systemuser`, `businessunit` and `contact`; rows of `systemuser` |

The scenarios for PER-287 (tabs). All of them run on a copy of the profile. The other specs reach the environment, Reload metadata and sign-out through the session menu of the tab (`support/tabs.ts`):

| Spec | Task | Needs |
|---|---|---|
| `tabs.spec.ts`: two tabs keep their own queries, a result arrives in a hidden tab while its spinner is on the strip, Execute and Undo act on the tab on screen only; the keys open, switch and close tabs and closing the last one leaves a new tab; signing one tab out leaves the other tab of the account signed in; a start screen left in a hidden tab drops an account signed out meanwhile; two tabs on two environments send their requests each to its own | PER-287 | the profile connected to the sandbox, rows of `systemuser` and `businessunit`; the last test needs `secondEnvironmentUrl` |

The scenarios for PER-288 (tabs after a restart), all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `restore-tabs.spec.ts`: two tabs come back with their queries and the active one, with nothing to undo; text that was not parsed comes back, also from a tab that was not opened in between; a closed tab does not come back; a change made right before the app is closed is kept; without the token cache the tab shows the sign-in bar and no sign-in opens by itself | PER-288 | the profile connected to the sandbox, rows of `systemuser` |

The scenarios for PER-293 (reopening a closed tab), all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `tabs.spec.ts`: Ctrl+Shift+T brings tabs back to their places with their queries, the last closed one first, takes the place of the empty "New tab" and does nothing with nothing left; the menu item is disabled with nothing to reopen, works with the keyboard and focuses the tab; a number still being typed and text that was not parsed come back; a tab whose account has signed out comes back with its query and the sign-in bar | PER-293 | the profile connected to the sandbox, rows of `systemuser`, `businessunit` and `role` |
| `restore-tabs.spec.ts`: a tab closed before a restart cannot be reopened after it | PER-293 | the profile connected to the sandbox |
| `restore-tabs.spec.ts`: a tab reopened right before the app is closed is the one shown after the restart | PER-365 | the profile connected to the sandbox |

The scenarios for PER-297:

| Spec | Task | Needs |
|---|---|---|
| `formatted-option-and-indicator.spec.ts`: the Formatted values checkbox is there on the Result tab only and changes the values of the table, by the box and by its label; the tree has no action buttons, the dot and the hint of Undo are over its corner, the dot does not move with the hint, the last row scrolls above it and a click there reaches the tree | PER-297 | rows of `systemuser` |
| `formatted-option-and-indicator.spec.ts`: the dot over the XML editor does not move when the hint of a key comes | PER-307 | nothing from the sandbox data |
| `low-window.spec.ts`: in a window of 700 px and of 600 px Execute is inside the window and runs, the tree and the form end inside it | PER-296 | rows of `systemuser` |
| `low-window.spec.ts`: with many made-up rows the Execute row keeps its height and the button its place when Raw JSON opens, on both tabs, at the usual size and at 960×740 | PER-361 | metadata of `systemuser` |
| `low-window.spec.ts`: in a window 960 px wide the page does not scroll sideways | PER-366 | nothing from the sandbox data |

The scenarios for PER-303, all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `http-cache.spec.ts`: after a query runs and the app closes, no file of the HTTP cache holds a value of the query or a Web API address; a copy put into the cache (from a local server) is gone after the next start; a query that gets no answer shows the same error text as before the move to `fetch` | PER-303 | rows of `systemuser` |

The scenarios for PER-348, all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `open-view.spec.ts`: a system view of `systemuser` opens in an empty tab, has nothing to undo and runs; with a query in the tab, Ctrl+O and a search by name open it in a new tab of the same environment, and the first tab keeps its query. The new tab is reopened after a close, comes back after a restart, and its sign out leaves the first tab signed in. The dialog says that a table does not exist, filters personal and system views, says that a search matches nothing, empties the table by its clear button and gives the focus back on Esc, pressed in the search or on the clear button. The table list is closed until asked for and then lines up with its field. Without an environment the focus starts on "Choose environment…" and stays in the dialog | PER-348 | system views and rows of `systemuser` |

The scenario for PER-400. The answers to the queries are made up:

| Spec | Task | Needs |
|---|---|---|
| `raw-json-parts.spec.ts`: Raw JSON of a result of over 200 million characters is shown in parts: forward and back, the last part with the focus kept on the button, Load more keeps the part, the note under an open search, a new run returns to the first part, a small result takes the row of parts away and gets the focus it had | PER-400 | metadata of `systemuser` |

The scenarios for PER-347. The answers to the queries are made up, and the clipboard gets back what was in it:

| Spec | Task | Needs |
|---|---|---|
| `result-export-and-copy.spec.ts`: rows are selected by click, Ctrl, Shift and the keys and Raw JSON follows; Ctrl+C copies them as tab separated text with formula guards; "Copy value" in the menu of a cell copies the value; in a 1280x720 window with more rows to load the footer keeps its height and the Load buttons their place when two rows are selected, and Ctrl+C on "Clear selection" copies twice with the focus kept there; the CSV file holds the filtered rows without the hidden column, with a comma and then with the semicolon chosen in Settings (two downloads, about half a minute each on some machines) | PER-347 | metadata of `systemuser` |

The scenarios for PER-354:

| Spec | Task | Needs |
|---|---|---|
| `lookup-record-picker.spec.ts`: a lookup value is picked by name and gives its GUID and the name under the field, a typed name and Enter open the search, Undo takes the pick back; a new GUID removes `uiname` and `uitype` from the query in the same Undo step; In with two records shows chips with the name and the start of the GUID and keeps the search open; an owner is searched in the user table first and in the chosen one; the primary key of `systemuser` is searched and the query runs; a faked 403 is said in the search, with no dialog or toast, and Execute stays on; opened above the field the search input does not move when the list gets shorter; the rows of a new text are shown from the first one; a click into the XML editor after the search shows the format error of one and of several values, Escape and the search button do not; a table picked from the list gives the focus back to the search | PER-354 | rows of `contact`, `team` and `systemuser`, at least two contacts, more than 10 system users with `a` in the name |

The scenarios for PER-346. The answers to the queries are made up:

| Spec | Task | Needs |
|---|---|---|
| `result-filter-and-columns.spec.ts`: the quick filter narrows the loaded rows, shows its counter and the no-match view and takes Ctrl+F on the Result tab only; the edge of a header changes the width (Escape, the minimum, a double click, Shift+Right); columns move by dragging, by the header menu and by keys, and are hidden, shown and reset; a rerun with the same columns keeps the layout and the filter and an empty answer does not drop them, other columns drop both; the column of an unaliased link keeps its place and width when Load more renames it; a header let go more than 40 px from the table stays; a column that arrives while the Xml tab is open gets the width of its content; a header dragged to the edge scrolls the table sideways only; in the smallest window with the widest left panel the Columns button shows its icon and a dot | PER-346 | metadata of `systemuser` and `businessunit` |

The scenarios for PER-349, all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `saved-queries.spec.ts`: a query is saved under a name, shows that it changed, is saved with Ctrl+S, opens in a new tab with the saved one there, and keeps its link over a restart. An import of a file with a query of an environment that does not exist shows all environments, the switch filters them, a query opens in an empty tab, is deleted with Shift+F10 and brought back with Undo, and the list is exported and imported again. A query is saved to an XML file and opened from it. The window of the system for saving is replaced by a folder of the test; a download takes about half a minute on some machines | PER-349 | the profile connected to the sandbox |

The scenarios for PER-350, all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `code-panel.spec.ts`: the Code button opens the panel next to the XML editor; C# FetchExpression, JavaScript and the pac command are copied, read back and compared with the query; C# QueryExpression takes its value types from the column list; the code follows the query, and the panel with its format stays over a restart. A query that QueryExpression cannot express or that has errors shows why, and a click on a reason selects the node. Unparsed edits are told, also where there is no code; the splitter moves by the keyboard; at 960 px the panel lies over the editor, where Parse in the panel and the Xml tab work, an opened saved query (also from the Result tab) or XML file keeps the panel with the new code, and a file that cannot be read takes it away. A column list that failed is asked for again with "Loading" meanwhile. The SQL of a query with an outer link, a filter in it and `eq-userid` is shown under the note that it is for reading, and is copied as it is shown | PER-350, PER-352 | metadata of `systemuser` and `businessunit` |
| `code-panel.spec.ts`: with display names in the tree, a node with an error is listed in the panel under the same name | PER-386 | metadata of `systemuser` |
| `odata-formats.spec.ts`: for a set of queries (the operator groups, nested groups, lookups, lists, many to many, order and top) the copied OData URL returns the rows and keys of the copied FetchXML URL; reasons for OData stand next to a FetchXML URL that runs; each field of Power Automate is copied alone; the choice of the time zone changes the dates of the address, keeps the rows of FetchXML and is remembered; an address of more than 32,000 characters is shown with its notice; in a low window the notices of Power Automate scroll away with the fields | PER-351 | the test tables `pet_project`, `pet_task`, `pet_tag` and `pet_category` with rows (`scripts/test-schema/`) |

The scenarios for PER-359, all on a copy of the profile. The live site is never reached: the window answers for `/api/share` itself, and the guard refuses the real address. No query is run by itself:

| Spec | Task | Needs |
|---|---|---|
| `share-link.spec.ts`: Share is off without a query; a link is made and copied, the sent record decrypts with the key of the link to the text of the editor, and the key, the account id and any token are not sent. A full limit, a silent site and a query that is too large are told. A link given to the running app opens into the empty tab (also from the start screen) and then into a new tab, and neither query is sent until Execute is pressed; another environment is named and only offered; after `Hide` and after connecting from the row the focus is on Share; a gone and a cut link are told. A link on the command line reaches the window of an app that starts | PER-359 | the profile connected to the sandbox |

The scenarios for PER-355, all on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `tree-clipboard.spec.ts`: a filter is copied with Ctrl+C and pasted with Ctrl+V into the query of another tab; Ctrl+X removes a node, one Undo brings it back, the Fetch cannot be cut; several elements with a comment and a turned-off node are pasted at once; a paste that cannot be made says why, one toast at a time, and changes nothing; the menu of the Entity row takes the focus and pastes, cuts and copies; Ctrl+C in the editor still copies its text. The clipboard gets back what was in it | PER-355 | metadata of `systemuser`, the profile connected to the sandbox |
| `tree-names.spec.ts`: with "Names in the tree" the rows show display names, also of a turned-off branch, or both names; the preview in Settings, the tooltip, the banner of a turned-off node and the errors of Execute follow; the XML stays; the choice stays over a restart; in a tree of 392 px a hovered condition keeps its name and its date | PER-355 | metadata of `systemuser` and `businessunit`, English display names |

The scenarios for PER-356:

| Spec | Task | Needs |
|---|---|---|
| `small-builder-features.spec.ts`: an unknown SQL option stays when another is picked and the query runs; the hint Union is picked under Or, an And type, a second union and an unknown hint turn Execute off until they are removed; the focus stays on Hint after "--" and after Undo of the filter type. On a copy of the profile: a long line of the default query leaves Settings in the window; a new link gets an alias in the same undo step as its table, numbered for a second link to the table; "Use current query" in Settings, with Remove and Undo, makes new tabs start with the query, also after a restart | PER-356 | metadata of `systemuser` and `businessunit`, the profile connected to the sandbox |

The scenarios for PER-357:

| Spec | Task | Needs |
|---|---|---|
| `metadata-panel.spec.ts`: a closed panel sends no request; an open one shows the table `account` and follows the selection to a choice, a lookup and a text with its length; the search narrows rows and sections, a value is copied (the clipboard gets back what was in it), the focus returns to the Metadata button; "Show metadata" of the row menu opens it for a row that was not selected; a wrong column and a wrong table are told; the splitter changes the width by the mouse and the keys, down to 280 px, and the width is kept over a reload; choice values of nine digits (made-up options) stay on one line at 320 and at 280 px; the copy icon of a relationship covers no part of its names and the panel does not scroll sideways; at 960 px the panel lies over the editor and makes way for the code, the XML and Execute, and at 1536 px it stands beside both | PER-357 | metadata of `account`, rows of `account` |
| `metadata-panel.spec.ts`: 600 made-up relationships of `account`: after each "Show more" the focus is on the first new row; the arrows, Home and End keep one Tab stop and keep the focused value in view with its copy icon | PER-395 | metadata of `account`, rows of `account` |
| `list-filter.spec.ts`: without the filter no request for solutions or for properties of tables; the solution with the fewest tables is picked from the dialog and shortens the entity list, `Turn off` and `Turn on` in the last row change the open list and leave the focus in the field; a table the filter hides, typed by hand, gets no error and the query runs; a condition on columns shortens the column picker until its own toggle is released; the last row of the XML completion opens the dialog and changes no text; the choice is still on after a restart; the dialog opens over Open view from its list and by Ctrl+L, and from the tab menu, and the focus is never left on the page; a condition on custom tables and columns shortens every list of a form (attribute, order, `valueof`, both lists of Link, From, To) and the table list of Open view | PER-358 | the solutions of the sandbox, one of them holding only a part of the tables; metadata of `account`, rows of `systemuser` |

The scenario for PER-392, on a copy of the profile:

| Spec | Task | Needs |
|---|---|---|
| `about-dialog.spec.ts`: in both themes the License link of About is underlined, has the address of the license file, gets a `--ring` outline on keyboard focus and Enter hands it to the system browser, which a profile copy refuses and counts | PER-392 | the profile connected to the sandbox |

The scenario for PER-396:

| Spec | Task | Needs |
|---|---|---|
| `fetchxml-round-trip.spec.ts`: multi-line text with indentation, quotes and brackets arrives in the editor as it is, also over other text and as an empty text, and the clipboard is not changed | PER-396 | nothing from the sandbox data |

The scenarios for PER-422:

| Spec | Task | Needs |
|---|---|---|
| `odata-formats.spec.ts`: Power Automate gives an aggregate query as Table name and Fetch Xml Query, the copy equals the query and returns rows, a note tells of the group without a value; a `distinct` query without a link has no warning | PER-419 | the test table `pet_project` with rows |
| `raw-json-parts.spec.ts`: Raw JSON that shows the whole result, scrolled to its end, is split by Load all and opens line 1 | PER-416 | metadata of `systemuser` |
