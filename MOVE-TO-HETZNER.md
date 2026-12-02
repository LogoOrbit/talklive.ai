# Moving TalkLive to Hetzner — your steps

Everything technical is automatic. You only do these clicks.
No user data is deleted at any point: Fly keeps its copy until you delete it.

## 1. Create the server (Hetzner website)

1. Sign up at **hetzner.com/cloud** (they may ask for ID — normal).
2. Create a project called **TalkLive**, then **Add Server**:
   - **Location:** Singapore
   - **Image:** Ubuntu 24.04
   - **Type:** Shared vCPU → x86 (AMD) → **CPX11** (the cheapest one is enough)
   - **Networking:** keep Public IPv4 and IPv6 ticked
   - **SSH key:** Add SSH key → paste the public key Claude gave you → name it `talklive`
   - **Backups:** tick it
   - **Name:** `talklive`
3. Press **Create & Buy now**.
4. Copy the **IPv4 address** shown (looks like `5.223.45.67`).

## 2. Add two secrets on GitHub

GitHub → the talklive.ai repo → **Settings** → **Secrets and variables** →
**Actions** → **New repository secret**. Add:

| Name | Value |
|---|---|
| `HETZNER_IP` | the IPv4 address from step 1 |
| `HETZNER_SSH_KEY` | the one long line from the key file Claude sent you |

## 3. Press the move button (at a quiet hour)

GitHub → **Actions** → **Move to Hetzner** → **Run workflow** →
step: `move`, confirm: `YES` → **Run workflow**.

Takes about 10–15 minutes. Green tick = done. Red = nothing is lost, Fly was
started again automatically — send the log to Claude.

## 4. Change DNS (where you bought the domains)

For **talklive.app, talklive.pk, talklive.xyz, talklive.site**:

- **A** record `@` → the Hetzner IPv4
- **A** record `www` → the Hetzner IPv4
- **Delete** any **AAAA** records
- For `admin.talklive.app` (if it exists): **A** record `admin` → the same IPv4

HTTPS turns on by itself a few minutes after DNS updates.
If you use Cloudflare, either setting (grey or orange cloud) works.

## 5. Free downtime alerts

Sign up at **uptimerobot.com** → **Add New Monitor** → HTTP(s) →
URL `https://talklive.app/healthz` → every 5 minutes → your email.

## After that

- Code changes still go live by themselves when they reach `main`.
- After one week with no problems, tell Claude and it will help you delete the
  Fly app.
- Something wrong? Actions → **Move to Hetzner** → step `undo`, confirm `YES`,
  then point DNS back to Fly.
