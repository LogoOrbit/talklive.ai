# Google Play listing - TalkLive

Copy these into Play Console. Graphics are in `store/`.

## Main store listing

**App name** (30 max)
TalkLive: Talk to Strangers

> Was "TalkLive" (8 of 30 characters). Play ranks the title above everything
> else, and "talk to strangers" is the phrase the website already ranks for;
> a plain descriptive title, not a keyword list, is within Play's metadata
> policy. Keep the developer name "TalkLive" so brand searches still match.

**Short description** (80 max)
Random voice calls and chat with real people worldwide. No sign-up, no camera.

> 78 characters. Adds "random voice calls" and "real people" (the two
> phrases people use when looking for an Omegle-style app) without repeating
> the title.

**Full description**

TalkLive connects you with a real person somewhere in the world for a live
voice call or a text chat - free, in one tap, with no account and no camera.

TAP TO TALK
Hear a real voice. Calls are one-to-one, audio-only and never recorded.

TAP TO CHAT
Prefer typing? Start a private text chat with someone new instead.

NO SIGN-UP, NO CAMERA, NO PHONE NUMBER
Start in seconds. Nobody sees your face or your number. Create a free
account only if you want to keep friends.

MEET PEOPLE WORLDWIDE
People from more than 150 countries use TalkLive. Prefer a country, pick a
language, or leave it global for the fastest match. The app is available in
17 languages.

MAKE FRIENDS
Liked the conversation? Add them as a friend to message and call again
later.

PRACTISE A LANGUAGE
Practise spoken English - or Spanish, Arabic, Hindi, French and more - with
native speakers, in real conversations.

VOICE CHECK (OPTIONAL)
Turn on the voice check to make the Men/Women filter more reliable. It is an estimate from your voice, not proof.

SHARE YOUR SOCIALS
You can swap Instagram, Snapchat and other handles, or move to another app.

SAFETY FIRST
- Adults 18+ only
- Report and Block on every call and chat
- Automated safety checks and human moderation
- Banned? You can appeal in the app
- Clear community guidelines: talklive.app/community-guidelines

Also: mini games in chat, GIFs, reactions, spirit-animal avatars and call
history.

TalkLive is free and supported by ads.

Website: https://talklive.app
Support: info@talklive.app

## What's new in 3.10.0

```
- Optional voice check for the Men/Women filter (an estimate, not proof)
- Fairer matching: shorter waits, fewer repeat partners, a real wait estimate
- "Match with anyone" if your filter finds nobody
- Calls reconnect and resume more reliably
- Chats catch up after a reconnect; delivered ticks; unread fixes
- Banned? Appeal from inside the app
- Clearer Plus prices
```

## App details

- **App category:** Social (alternative: Communication)
- **Tags:** Social networking, Chat, Language learning
- **Contact email:** info@talklive.app
- **Website:** https://talklive.app
- **Privacy policy:** https://talklive.app/privacy

## Graphics (`store/`)

| Play field | File |
|---|---|
| App icon (512x512) | `icon-512.png` |
| Feature graphic (1024x500) | `feature-graphic.png` |
| Phone screenshots (1080x1920) | `phone-home.png`, `phone-chat.png`, `phone-safety.png`, `phone-how.png` |

## App content (Policy > App content)

- **Target audience:** 18 and over only.
- **Content rating questionnaire:** category "Social / communication".
  Answer **yes** to "users can interact or exchange content with other
  users" and to "shares user location" = **no**. Expect an adult (18+ /
  Mature 17+) rating.
- **Ads:** yes, the app contains ads (Google AdSense on the website).
- **Data safety** - answer from `public/privacy.html`; summary:
  - Data is encrypted in transit: **yes**.
  - Users can request deletion: **yes** (info@talklive.app / account
    settings).
  - Collected: **Personal info** - email address and username (optional
    account), user IDs; **Messages** - text chats (kept for a limited rolling
    period for moderation) and friend voice messages; **Audio** - friend voice
    messages only (live calls are never recorded); **App activity** -
    interactions, settings, reports; **App info and performance** - crash and
    error logs; **Device or other IDs** - IP address, session identifiers and
    the push notification token.
  - Purposes: app functionality, safety/fraud prevention, analytics,
    advertising (AdSense).
  - Shared with third parties: advertising data with Google (AdSense) and
    analytics with Google Analytics.
- **News app / COVID / government:** no.
- **User-generated content:** yes - point to the Report/Block features and
  the community guidelines.

## Permissions declarations (Policy > App content)

- **Foreground service: microphone** (`FOREGROUND_SERVICE_MICROPHONE`).
  Use case: "Ongoing voice call". Explain: the app runs a foreground service
  only while the user is on a voice call, so the call continues when they
  switch apps or lock the screen; a notification shows for the whole call.
  Play asks for a short video: start a call, press Home, show the "On a
  TalkLive call" notification and that the call continues.
- **Microphone** (`RECORD_AUDIO`): voice calls and voice notes between users.
