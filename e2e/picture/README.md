# Picture a screen

Opens the real app on GitHub, goes to one screen, presses what you say and takes a picture. With two versions of dash-core you get a before and an after. No window opens on your computer.

```bash
gh workflow run picture.yml -R trops/dash-electron \
  -f screen=dashsettings/Permissions/widget -f press="Grant manually" \
  -f before=master -f after=fix/DASH-295
```

| Input    | What                                                                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screen` | A name from [`../inventory/screens.js`](../inventory/screens.js), such as `workflow` or `settings/Skills`, or from [`screens.js`](screens.js) for a screen that needs something on it first |
| `press`  | What to press there, in order: `Edit bot > Tools`. A dropdown's choice works too: `Every few minutes or hours`. Leave it out for the screen as it opens                                     |
| `before` | The dash-core to picture first: a branch, `pull/N` or a version. `master` when left out                                                                                                     |
| `after`  | The dash-core with the change. Leave it out for one picture                                                                                                                                 |

A screen with a `<screen> :: * :: <ticket>` line in [`approved-removals.txt`](../inventory/approved-removals.txt) was taken out of Dash. Nobody can open it, so don't plan a change on it, even when its code is still there: the run stops and says so.

A press on a switch that's on turns it off. `workflow/start` opens with its schedule already on (weekdays at 09:00), so don't press **On a schedule** to picture it.

Each picture is an artifact, `picture-before` and `picture-after`: `picture.png` and `picture.json`, whose `note` says what the press did ("Nothing happens.", "A window opens.", `There's no "Export" here.`).

The app runs on the tests' own made-up data, with a stand-in for the AI: nothing real is opened, sent or changed. A new screen gets its picture by being added to `screens.js`, which the "nothing removed" check needs anyway.
