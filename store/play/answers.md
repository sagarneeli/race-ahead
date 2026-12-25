# Google Play forms

These answers match the privacy page and what the server stores (`crates/api/migrations`). Change them together.

## Data safety

| Question | Answer |
| --- | --- |
| Does the app collect or share required data types? | Yes, collects. Shares none: hosting and AI companies only process data for the app. |
| Is all data encrypted in transit? | Yes |
| Can people ask for deletion? | Yes, in the app: Leaderboard, Delete my laps |

| Data type | Collected | Kept | Required | Purpose |
| --- | --- | --- | --- | --- |
| User IDs: a random key made on the device, stored only as a hash | Yes | Until deleted, or with the lap | Optional | App functionality |
| App activity, other actions: laps as steering and pedals, car, chosen name from fixed lists | Yes | Daily and shared tracks 30 days, except each day's ten best; built-in tracks until deleted | Optional | App functionality |
| App activity, other user-generated content: the description of a track | Yes, only if the words are not understood on the device | No, processed for one request | Optional | App functionality |

Not collected: name, email, location, contacts, photos, device or advertising IDs, crash logs, diagnostics. Tilt readings stay on the device. The network address is used in memory to limit requests and is not stored.

## Content rating questionnaire

- Category: Game.
- Violence, fear, sexuality, language, controlled substances, gambling: none. Cars touch, without damage or injury.
- Can people interact or exchange content? No messages. Leaderboards show names made from fixed word lists and lap times.
- Shares location: no. Digital purchases: no. Unrestricted web access: no.

## Other declarations

- Target audience: 13 and over. The game is not aimed at children.
- Advertising ID: not used. Government app: no. Financial features: none. Health features: none.
- App access: everything is open without a sign-in.
