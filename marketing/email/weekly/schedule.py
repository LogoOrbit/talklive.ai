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


def render(paras):
    urls = {"call": SITE + "/call", "chat": SITE + "/chat", "wa": WA}
    links = {"{call}": f'<a href="{urls["call"]}">talklive.app/call</a>',
             "{chat}": f'<a href="{urls["chat"]}">talklive.app/chat</a>',
             "{wa}": f'<a href="{WA}">share on WhatsApp</a>'}
    html_p, text_p = [], []
    for i, p in enumerate(paras):
        btns = BTN.findall(p)
        if btns and not BTN.sub("", p).strip():
            cells = "".join(
                f'<a href="{urls[k]}" style="display:inline-block;background:#6c47ff;color:#ffffff;text-decoration:none;'
                f'font-weight:bold;font-size:16px;padding:14px 26px;border-radius:999px;margin:0 8px 10px 0">{label}</a>'
                for k, label in btns)
            html_p.append(f'<div style="margin:22px 0 12px">{cells}</div>')
            text_p.append("\n".join(f"{label}: {urls[k]}" for k, label in btns))
            continue
        h = p
        for k, v in links.items():
            h = h.replace(k, v)
        if i == 0:
            html_p.append(f'<h1 style="font-size:26px;line-height:1.25;margin:0 0 16px;color:#111">{h}</h1>')
        else:
            html_p.append(f'<p style="margin:0 0 14px">{h}</p>')
        text_p.append(p.replace("<br>", "\n").replace("{call}", urls["call"])
                      .replace("{chat}", urls["chat"]).replace("{wa}", WA))
    html = ('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>'
            '<body style="margin:0;padding:0;background:#f4f2fb"><div style="max-width:560px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;'
            'font-size:16px;line-height:1.55;color:#222">'
            '<div style="background:#6c47ff;color:#fff;padding:16px 24px;font-size:20px;font-weight:bold;border-radius:12px 12px 0 0">TalkLive</div>'
            '<div style="background:#fff;padding:28px 24px 12px">' + "".join(html_p) + '</div>'
            '<div style="background:#fff;padding:0 24px 24px;border-radius:0 0 12px 12px;color:#888;font-size:12px">'
            "You're getting this because you have a TalkLive account. "
            '<a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#888">Unsubscribe</a></div></div></body></html>')
    text = "\n\n".join(text_p) + "\n\n--\nYou're getting this because you have a TalkLive account.\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}"
    return html, text


def planned():
    for i, (day, subject, paras) in enumerate(EMAILS, 1):
        html, text = render(paras)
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
