#!/usr/bin/env python3
"""Schedule the weekly TalkLive emails as Resend broadcasts, one per region.

Resend only accepts a scheduled_at up to 30 days ahead, so this is run once a
week (by a routine) and schedules every week that has come within range and
is not scheduled yet. Safe to run any number of times: a broadcast whose name
already exists is skipped.

Each region gets the email at an evening hour in its main time zone (DST
handled by zoneinfo). Contacts are put into the region segments by country
from the dashboard's accounts export; anyone not placed (new or unknown
country) is in "General", which goes out on US Eastern time.

Needs RESEND_API_KEY (full access). Usage: python3 schedule.py [--dry-run] [--resync]
--resync deletes and re-creates every unsent broadcast (use after editing email copy/design).
"""
import datetime
import json
import os
import re
import subprocess
import sys
import urllib.parse
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emails import EMAILS  # noqa: E402

SITE = "https://talklive.app"
FROM = "TalkLive <info@talklive.app>"
REPLY_TO = "info@talklive.app"
WA = "https://wa.me/?text=" + urllib.parse.quote("Found this - tap once and you're talking to someone new. Free, no camera: https://talklive.app")
# (label, Resend segment id, time zone, local send time)
REGIONS = [
    ("Americas", "4923a840-9e60-4993-8de9-b61b03249573", "America/New_York", (19, 30)),
    ("Asia & Oceania", "763cdde4-185e-45c1-bfc5-a880f725a19e", "Asia/Kolkata", (20, 0)),
    ("Europe, Africa & Middle East", "efb355e5-1c27-44c8-9a52-9cf8b95dd5dc", "Europe/Berlin", (20, 0)),
]
HORIZON = datetime.timedelta(days=29)


def api(method, path, body=None):
    cmd = ["curl", "-sS", "-X", method, "https://api.resend.com" + path,
           "-H", "Authorization: Bearer " + os.environ["RESEND_API_KEY"],
           "-H", "Content-Type: application/json", "-w", "\n%{http_code}"]
    if body is not None:
        cmd += ["--data-binary", "@-"]
    r = subprocess.run(cmd, input=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                       capture_output=True, check=False)
    out, code = r.stdout.decode().rsplit("\n", 1)
    return int(code), json.loads(out) if out.strip() else {}


BTN = re.compile(r"\{btn:(call|chat|wa)\|([^}]+)\}")
# Brand tokens (public/chat.css).
INK, CARD, LINE, ACCENT, CYAN, RED, GREEN, MUTED = "#0b0f1a", "#111729", "#1c2240", "#2a6fe8", "#00d4ff", "#ff5470", "#2ed47a", "#8a90a8"
FONT = "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
# (name, flag, place, avatar gradient). One is picked per email.
PEOPLE = [("Maya", "🇧🇷", "São Paulo", "f1"), ("Aisha", "🇳🇬", "Lagos", "f4"), ("Sofia", "🇲🇽", "Guadalajara", "f2"),
          ("Lena", "🇩🇪", "Berlin", "f3"), ("Priya", "🇮🇳", "Pune", "f5"), ("Chloe", "🇨🇦", "Toronto", "f3"),
          ("Yuna", "🇰🇷", "Seoul", "f2"), ("Amira", "🇪🇬", "Cairo", "f4"), ("Giulia", "🇮🇹", "Milan", "f1"), ("Elif", "🇹🇷", "Izmir", "f5")]
# TalkLive's female avatars (app.js AVATAR_STYLES f1-f5) as PNGs, since mail clients don't show SVG.
AVATAR_URL = SITE + "/email/avatar-{}.png"
STATUS = ["Missed call · 2 min ago", "Missed call · just now", "Sent you a message", "Tried to call you"]


def btn(url, label, bg, fg="#ffffff"):
    return (f'<a href="{url}" style="display:inline-block;background:{bg};color:{fg};text-decoration:none;font-family:{FONT};'
            f'font-weight:700;font-size:15px;line-height:20px;padding:13px 22px;border-radius:999px;margin:0 6px 8px 0">{label}</a>')


def render(paras, seed=0):
    urls = {"call": SITE + "/call", "chat": SITE + "/chat", "wa": WA}
    links = {"{call}": f'<a href="{urls["call"]}" style="color:{ACCENT}">talklive.app/call</a>',
             "{chat}": f'<a href="{urls["chat"]}" style="color:{ACCENT}">talklive.app/chat</a>',
             "{wa}": f'<a href="{WA}" style="color:{ACCENT}">share on WhatsApp</a>'}
    name, flag, place, av = PEOPLE[seed % len(PEOPLE)]
    status = STATUS[seed % len(STATUS)]
    head, body, extra, text_p = "", [], [], []
    for i, p in enumerate(paras):
        btns = BTN.findall(p)
        if btns and not BTN.sub("", p).strip():
            # Call/chat are covered by the call card; keep other buttons (e.g. WhatsApp).
            extra += [btn(urls[k], l, "#25d366") for k, l in btns if k == "wa"]
            text_p.append("\n".join(f"{l}: {urls[k]}" for k, l in btns))
            continue
        h = p
        for k, v in links.items():
            h = h.replace(k, v)
        if i == 0:
            head = h
        else:
            body.append(f'<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:#3a4157">{h}</p>')
        text_p.append(p.replace("<br>", "\n").replace("{call}", urls["call"])
                      .replace("{chat}", urls["chat"]).replace("{wa}", WA))
    card = f"""
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{CARD};background-image:linear-gradient(160deg,{LINE},{INK});border-radius:22px;border:1px solid #232b47">
<tr><td style="padding:22px 22px 6px;font-family:{FONT};font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:{MUTED}">
<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:{RED};margin-right:6px;vertical-align:1px"></span>TalkLive · now</td></tr>
<tr><td align="center" style="padding:18px 22px 4px">
 <div style="width:94px;margin:0 auto;text-align:left">
  <div style="float:right;position:relative;z-index:2;margin-bottom:-26px;min-width:14px;height:22px;padding:0 5px;border-radius:13px;background:{RED};
   border:3px solid {CARD};color:#fff;font-family:{FONT};font-size:12px;font-weight:800;line-height:22px;text-align:center">1</div>
  <a href="{urls['call']}" style="text-decoration:none;display:block;clear:both"><img src="{AVATAR_URL.format(av)}" width="88" height="88" alt="{name}"
   style="display:block;width:88px;height:88px;border-radius:50%;border:3px solid {GREEN}"></a>
 </div>
</td></tr>
<tr><td align="center" style="padding:10px 22px 0;font-family:{FONT};font-size:22px;font-weight:800;color:#f2f4ff">{name} {flag}</td></tr>
<tr><td align="center" style="padding:4px 22px 0;font-family:{FONT};font-size:14px;color:{MUTED}">{place} · <span style="color:{RED};font-weight:700">{status}</span></td></tr>
<tr><td align="center" style="padding:22px 16px 18px">{btn(urls['call'], '📞&nbsp; Call back', GREEN, INK)}{btn(urls['chat'], '💬&nbsp; Message', ACCENT)}</td></tr>
</table>"""
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;700;800&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#eef1f9">
<div style="display:none;max-height:0;overflow:hidden">{name} {flag} · {status}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 6px 14px"><a href="{SITE}" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="{SITE}/favicon-192.png" width="34" height="34" alt="TalkLive" style="display:block;width:34px;height:34px;border-radius:9px"></td>
<td style="padding-left:10px;font-family:{FONT};font-size:19px;font-weight:800;color:{INK}">Talk<span style="color:{ACCENT}">Live</span></td></tr></table></a></td></tr>
<tr><td>{card}</td></tr>
<tr><td style="padding:26px 8px 4px;font-family:{FONT}">
<h1 style="margin:0 0 12px;font-size:24px;line-height:30px;font-weight:800;color:{INK}">{head}</h1>
{''.join(body)}{''.join(extra)}</td></tr>
<tr><td style="padding:18px 8px 0;border-top:1px solid #dde4f5;font-family:{FONT};font-size:12px;line-height:18px;color:#5a617a">
No camera. No real names. Skip anyone, anytime.<br>You're getting this because you have a TalkLive account. <a href="{{{{{{RESEND_UNSUBSCRIBE_URL}}}}}}" style="color:#5a617a">Unsubscribe</a></td></tr>
</table></td></tr></table></body></html>"""
    text = (f"{name} {flag} ({place}) - {status}\nCall back: {urls['call']}\nMessage: {urls['chat']}\n\n"
            + "\n\n".join(text_p) + "\n\n--\nYou're getting this because you have a TalkLive account.\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}")
    return html, text


def planned():
    for i, (day, subject, paras) in enumerate(EMAILS, 1):
        html, text = render(paras, i)
        y, m, d = map(int, day.split("-"))
        for label, seg, tz, (hh, mm) in REGIONS:
            at = datetime.datetime(y, m, d, hh, mm, tzinfo=ZoneInfo(tz)).astimezone(datetime.timezone.utc)
            yield {"segment_id": seg, "name": f"Weekly {i:02d} {day} - {label}", "from": FROM, "reply_to": REPLY_TO,
                   "subject": subject, "html": html, "text": text, "send": True,
                   "scheduled_at": at.strftime("%Y-%m-%dT%H:%M:%SZ")}, at


def existing_names(stale=None):
    """Names of existing broadcasts. If stale is a dict, also collect unsent ones whose sender differs from FROM."""
    names, after = set(), None
    while True:
        q = "?limit=100" + (f"&after={after}" if after else "")
        code, d = api("GET", "/broadcasts" + q)
        if code != 200:
            sys.exit(f"listing broadcasts failed: {code} {d}")
        for b in d.get("data", []):
            names.add(b.get("name"))
            if stale is not None and b.get("status") != "sent" and ("--resync" in sys.argv or b.get("from") not in (None, FROM)):
                stale[b["name"]] = b["id"]
        if not d.get("has_more") or not d.get("data"):
            return names
        after = d["data"][-1]["id"]


def main():
    dry = "--dry-run" in sys.argv
    now = datetime.datetime.now(datetime.timezone.utc)
    stale = {}
    have = existing_names(stale)
    # Re-create unsent broadcasts still carrying an old sender/body so edits to FROM/emails.py take effect.
    for name, bid in stale.items():
        if dry:
            print("would delete stale", name, bid)
            continue
        code, d = api("DELETE", f"/broadcasts/{bid}")
        print("deleted stale" if code == 200 else "FAILED delete", name, bid, "" if code == 200 else d)
        if code == 200:
            have.discard(name)
    made = failed = 0
    for body, at in planned():
        if body["name"] in have or at <= now + datetime.timedelta(minutes=10) or at > now + HORIZON:
            continue
        if dry:
            print("would schedule", body["name"], body["scheduled_at"])
            continue
        code, d = api("POST", "/broadcasts", body)
        ok = code == 200 and d.get("id")
        made += bool(ok)
        failed += not ok
        print("scheduled" if ok else "FAILED", body["name"], body["scheduled_at"], d.get("id") or d)
    print(f"done: {made} scheduled, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
