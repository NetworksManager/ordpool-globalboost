# Where the code lives, and how the copies stay in step

**GitHub is the source of truth:**
<https://github.com/NetworksManager/ordpool-globalboost>. Work happens there:
branches, pull requests, reviews, releases.

Two read-only copies follow it:

| Copy | Address |
| --- | --- |
| Bitbucket | <https://bitbucket.org/globalboost/ordpool-globalboost> |
| GitLab | <https://gitlab.com/globalboost-group/ordpool-globalboost> |

The rule that keeps this simple: **push to GitHub only.** A commit made
directly on Bitbucket or GitLab would be overwritten by the next copy, or would
make it fail. If a change does land on a copy, bring it to GitHub as a pull
request.

## Recommended setup: GitHub Actions pushes to both

`.github/workflows/mirror.yml` runs on every push to `main`, on every tag, and
by hand from the Actions tab. It pushes `main` and the tags to Bitbucket and
GitLab over HTTPS with access tokens. It does nothing for a host whose token is
not set, so it is safe to merge before the tokens exist.

Why this approach rather than the others:

- **GitHub Actions push (chosen).** One place to look, runs within seconds of a
  merge, free for a public repository, and the tokens only allow pushing to one
  repository each.
- **GitLab pull mirroring.** GitLab can pull from GitHub on its own, but
  automatic pull mirroring needs a paid plan on gitlab.com.
- **Bitbucket.** Bitbucket Cloud has no built-in mirroring from another host;
  it would need a scheduled pipeline that pulls from GitHub, which uses build
  minutes and lags behind.

### One-time setup

1. **Bitbucket: an access token for the repository.**
   Repository settings → Access tokens → Create. Scope: Repositories, Write.
   Copy the token.
2. **GitLab: a project access token.**
   Project → Settings → Access tokens → Add. Role: Maintainer. Scope:
   `write_repository`. Copy the token.
   If `main` is a protected branch (it is by default), allow Maintainers to
   push to it: Settings → Repository → Protected branches.
3. **GitHub: add both as secrets.**
   Repository → Settings → Secrets and variables → Actions → New repository
   secret:

   | Secret | Value |
   | --- | --- |
   | `BITBUCKET_MIRROR_TOKEN` | the Bitbucket access token |
   | `GITLAB_MIRROR_TOKEN` | the GitLab project access token |

   Optional repository **variables** if the copies ever move:
   `BITBUCKET_MIRROR_REPO` (default `globalboost/ordpool-globalboost`) and
   `GITLAB_MIRROR_REPO` (default `globalboost-group/ordpool-globalboost`).
4. **Run it once by hand.** Actions → Mirror to Bitbucket and GitLab → Run
   workflow. Each host reports "pushed" or says which secret is missing.

Tokens expire. Bitbucket and GitLab both show the expiry date next to the
token; when the mirror job starts failing with an authentication error, make a
new token and replace the secret.

### What the workflow pushes

`main` and all tags, as a normal (fast-forward) push. It never force-pushes. If
a copy has commits that GitHub does not have, the push is refused and the job
fails with a message that says so, instead of silently deleting them.

## One history

While Bitbucket was the working copy (December 2026) it moved four commits ahead
of GitHub. On 23 December 2026 GitHub's `main` was fast-forwarded to Bitbucket's
head (`0d1afd8`), so the three hosts hold the same commits, with the same hashes
and signatures. Everything since then is built on top of that commit, and the
mirror only ever has to fast-forward.

If a copy ever ends up with a commit GitHub does not have, the mirror job fails
for that host and says so. Do not force the push. Fetch that commit, open a pull
request with it on GitHub, and the next mirror run brings the copy back in step.

## After the switch

- **Bitbucket Pipelines.** `bitbucket-pipelines.yml` still tests every push, so
  the copy shows a green or red build for each mirrored commit. Its "Copy to
  GitLab" step is no longer needed once GitHub pushes to GitLab directly:
  remove the `GITLAB_TOKEN` workspace variable and the step does nothing.
- **Deploying.** The server can keep pulling from Bitbucket (it receives the
  same commits a few seconds later), or switch to GitHub:
  `git remote set-url origin https://github.com/NetworksManager/ordpool-globalboost.git`.
- **Issues and pull requests** belong on GitHub. Turn them off on the copies,
  or point their descriptions at GitHub, so reports arrive in one place.
