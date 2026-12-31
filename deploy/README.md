# Usage sync

The charts on [marginss.com](https://marginss.com) read daily totals from [`/api/tokens`](https://marginss.com/api/tokens). Three systemd user services on a Linux computer collect and publish them.

| Unit | Runs | Purpose |
| --- | --- | --- |
| `marginss-commits` | every ten minutes | Reads the public contribution calendar of a GitHub profile. No login is used |
| `marginss-capture` | every minute | Asks the local [T3 Code](https://github.com/pingdotgg/t3code) server for its usage summary and merges both counts |
| `marginss-publish` | after each capture | Signs the totals and uploads them |

## What is counted

**Contributions** are the daily totals GitHub shows on the profile. Private contributions count only if the profile shows them, and only as numbers. The stored field is called `commits`.

**AI tokens** are the same figures as on T3 Code's own usage screen: uncached and cached input, cache creation and output. T3 Code keeps 92 days of history, so older days are saved locally and never shrink.

If a source is unavailable, the last good counts stay. If the computer is asleep, the website keeps showing the last upload.

## What is uploaded

Daily totals for this year, monthly totals for earlier years, and the capture time. The publisher runs without access to any session data. It signs the upload with an Ed25519 key, and the Worker checks the signature, size, dates and exact fields before storing it. An older upload never replaces a newer one.

## Set it up

1. Clone this repository to `~/marginss.com`, or change that path in the `.service` files. They expect Node at `~/.local/bin/node`.
2. Set your GitHub name and the year you joined in `tools/commits.mjs`, and your domain in `deploy/snapshot.mjs`.
3. Create the signing key. The command prints the public key for `wrangler.jsonc`:

   ```bash
   mkdir -p -m 700 ~/.config/marginss ~/.local/state/marginss
   node tools/create-key.mjs
   ```

4. Give the collector read access to T3 Code's usage figures:

   ```bash
   (umask 077; t3 auth session issue --scope diagnostics:read --ttl 400d \
     --label 'token counter' --token-only > ~/.config/marginss/t3-usage.token)
   ```

5. Deploy the Worker, then start the timers:

   ```bash
   mkdir -p ~/.config/systemd/user
   cp deploy/*.service deploy/*.timer ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now marginss-commits.timer marginss-capture.timer
   ```

Keep both files in `~/.config/marginss` private. They never belong in the repository.

## Check it

```bash
systemctl --user list-timers 'marginss-*'
journalctl --user -u marginss-capture -u marginss-publish -u marginss-commits -n 20
```

`npm run refresh` copies the latest counts into `data/`, where the build uses them as a fallback for visitors who cannot reach the API.
