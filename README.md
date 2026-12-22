# Start a GitHub issue in a new worktree

For one GitHub issue in the repo of the current folder, show the issue and the branch and worktree it would get, say whether any already exist, and create them only when a run is given apply=true, without calling a model.

## For the user

With [puddlerouter](https://swamp-club.com/extensions/@puddleworks/puddlerouter),
type this in a checkout of the repo:

- `start #198 in a new worktree`

It answers what it would create, and creates nothing:

```text
#198 Add dark mode (open)
Branch: feature/198-add-dark-mode, from origin's main
Worktree: /home/me/dev/my-repo-198-add-dark-mode
No branch, worktree or folder for it exists yet.
Nothing was created. To create both, run this in the same folder:
swamp workflow run @puddleworks/issue-worktree --repo-dir /home/me/desk --input issue=198 --input apply=true
```

Run the command in the last line to create both. It takes these values:

| What to enter | Kind | Default |
|---|---|---|
| The issue's number in the current folder's GitHub repo. | integer | required |
| True creates the branch and the worktree; false only reports them. | boolean | `false` |

**You get:**

- **An open issue with nothing there yet**: the answer above; with `apply=true`,
  the branch and the worktree, and the `cd` command to go there.
- **Something is already there**: every worktree, branch (here and on origin)
  and folder found for the issue. Nothing is created.
- **A closed issue**: the same report. Nothing is created until it is reopened.
- **A pull request's number**: "#198 is a pull request, not an issue."
- **An issue that isn't in this repo**: "That issue was not found in this repo."
- **A folder whose origin isn't on github.com**: one sentence that says so.

### Good to know

- The branch starts at the newest commit of origin's default branch, whatever
  your own copy of it is at. It is not pushed, and it tracks nothing until you
  push it: `git push -u origin HEAD`.
- The worktree goes beside the repo's main checkout, also when you are in
  another worktree. Your own checkouts are not touched.
- It only adds. It never overwrites, resets, removes or pushes anything. If git
  fails halfway, the answer names what git left behind.
- A branch counts as the issue's when its last part is the number, or starts
  with the number and a hyphen, with or without `issue-` in front:
  `198`, `feature/198-dark-mode`, `fix/issue-198`. Other names, such as
  `dark-mode-198`, are not found.
- A pull request's branch with such a name counts too, and stops creating.
- If origin or GitHub doesn't answer within about 7 seconds it fails, rather than
  say that nothing exists.
- git runs the repo's own hooks and filters when it creates a worktree, as it
  does when you type the command yourself.
- An ssh host alias in origin's address is not recognised as GitHub. In a
  submodule, or a clone whose git folder is kept elsewhere, there is no main
  checkout to put a worktree beside, and it fails saying so. For a bare repo in
  a folder named `.bare`, the worktree's name starts with `.bare`.

## For the builder

Needs `git` 2.36 or newer and [gh](https://cli.github.com), signed in
(`gh auth login`) with access to the repo.

Create the model instance the workflows run:

```bash
swamp model create @puddleworks/issue-worktree issue-worktree-model
```

There are two methods. `check` takes only an issue and only reads; the recipe
calls it. `run` also takes `apply`, and is the one that can create. Because
`run` changes things, the extension is labelled `effects-write`, and
puddlerouter asks before each recipe answer. To have the phrase answered
without asking, add the read-only method to `reads:` in your
`puddlerouter.yaml`:

```yaml
reads:
  - "@puddleworks/issue-worktree check"
```

Both work on the folder swamp was started in, so start it from the checkout and
name your swamp repo with `--repo-dir`:

```bash
swamp workflow run @puddleworks/issue-worktree --repo-dir <swamp repo> --input issue=<issue>
```

Test it:

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/issue_worktree.ts
$DENO test --allow-read --allow-write --allow-run=git extensions/models/
```

The tests make git repos in a temporary folder, and never reach GitHub.

- Extension: `@puddleworks/issue-worktree` in `extensions/models/issue_worktree.ts`
- Entry point: workflow `@puddleworks/issue-worktree` in
  `workflows/workflow-issue-worktree.yaml`
- Recipe: `workflows/workflow-issue-worktree-recipe.yaml`
- Delivery method: `packaged_script`

Spec: [where it was agreed](http://127.0.0.1:3002/requests/74874bc8-5819-4652-8f35-dd1656398bb3), version 2, hash `19a650b7b0f565007505027b0c8a83c2fca7c36f72e332b07ef997c37d7090ca`.

See [CLAUDE.md](CLAUDE.md) for the bounded purpose and what is out of scope.

CI (`.github/workflows/ci.yml`) runs the tests and a publish dry run. The
dry run needs two repository secrets, `SWAMP_API_KEY` and
`SWAMP_SIGNIN_TOKEN`: `swamp auth token create` prints both.
