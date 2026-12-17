# Testing with friends

The current builds are test builds for a small group of streamer friends. The goal is to find where people struggle before a wider release (and before the Android app gets a proper release signature).

## Feedback form

**https://docs.google.com/forms/d/e/1FAIpQLScnVs9sxd3QYG_Et63xIWz-HGwLvjavYeIKdYizL1eo_ljq0A/viewform**

Send this link to testers. About 5 minutes; streamers get extra questions about setup, viewers skip them. Answers land in the linked Google Sheet in DanVibes' Drive.

The form was created by [`tools/tester-feedback-form.gs`](../tools/tester-feedback-form.gs) (Google Apps Script). To make a fresh copy, paste it into a new project on script.google.com and run `createTesterForm`.

## What testers need

- **Streamers:** the Windows companion app (`StreamBoardGames-vX.Y.Z-windows-x64.zip`) from the [latest release](https://github.com/DanVibesTTV/Twitch-Board-Games/releases/latest), or the hosted overlay with Lumia Stream / Streamer.bot (see the README).
- **Viewers on a phone:** the Android app (`StreamBoardGames-vX.Y.Z-android.apk`) from the same release. It's a test build, so Android asks to confirm the install. Installed apps update their games by themselves.
