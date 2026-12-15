# Web Push: phone and browser notifications

| | |
| --- | --- |
| **Type** | Free and open source (`web-push` library) |
| **Account** | None. We generate the keys ourselves |
| **Where we use it** | Every push notification: meetings, funds, blood requests, admin messages. Code: `src/lib/push.js`, `public/sw.js` |

## How to generate the keys

```bash
npx web-push generate-vapid-keys
```

| `.env` key | Value |
| --- | --- |
| `VAPID_PUBLIC_KEY` | Public key from the command |
| `VAPID_PRIVATE_KEY` | Private key from the command. Keep it secret |
| `VAPID_SUBJECT` | Our contact, like `mailto:you@example.com` |

Add the same keys in Vercel.

**Never generate new keys for the live site.** Every phone is tied to the old pair, so all members would have to
turn notifications on again.

## Price

Free, with no paid plan. Google, Apple and Mozilla deliver the messages at no charge.

## Pros and cons

- **Good:** no account, no monthly cost, messages are encrypted, works on Android, iPhone and computers.
- **Bad:** on iPhone it works only after adding the app to the Home Screen.
- **Bad:** each person must press Allow; if they press Block, only they can undo it.
- **Bad:** we cannot see whether someone read the message.

## Alternatives

- **Firebase Cloud Messaging (Google):** free, not open source, needs a Google account. Better if we build a
  Play Store or App Store app.
- **OneSignal:** free and paid plans, not open source. Has a dashboard and reports, but member data goes through them.
