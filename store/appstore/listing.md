# App Store listing

Not submitted. It needs an Apple Developer account.

**Name:** Race Ahead
**Subtitle** (30 at most): Rivals that match your pace
**Promotional text:** A new track every day. Beat the leaderboard, or send a friend your ghost.
**Keywords** (100 at most): racing,car,race,drift,arcade,3d,ghost,time trial,leaderboard,tilt,track,offline,nitro
**Description:** as in `../play/listing.md`.
**Category:** Games, Racing. **Age rating:** 4+, every question answered "none".
**Privacy policy:** https://race-ahead.vercel.app/privacy
**Support:** https://github.com/sagarneeli/race-ahead/issues

## App privacy

The same as `web/ios/App/App/PrivacyInfo.xcprivacy`. No tracking.

| Data | Linked to the player | Purpose |
| --- | --- | --- |
| Gameplay content: laps | Yes, to a random key | App functionality |
| User ID: that key, stored as a hash | Yes | App functionality |
| Other user content: the description of a track, for one request | No | App functionality |

## Before submitting

1. Set the team in Xcode and add the Associated Domains ability with `applinks:race-ahead.vercel.app`, so that links open in the app.
2. Archive, upload, and test through TestFlight on a real iPhone. Tilt and vibration do not exist in the simulator.

Pictures: `iphone-6.9` and `ipad-13`.
