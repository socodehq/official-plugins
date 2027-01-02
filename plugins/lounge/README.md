# Lounge

A live chat with other people who use SOCode, for the minutes your agents need.

## Use

Open **Lounge** in the right panel. Everyone can read. To write, press **Sign in with GitHub** and
enter the code on GitHub's page; others see your GitHub name and picture.

- **Rooms**: #general, #showcase for what you made, and #help.
- **Write** in any language, up to 2,000 characters, with `` `code` `` and code blocks. Press the up
  arrow in an empty field to edit your last message, for 15 minutes.
- **Photos**: paste, drop or pick up to four PNG, JPEG or WebP pictures. They are redrawn on your Mac
  first, so the place and camera stored in the file do not go along.
- **Mentions**: type `@` and a name. When the Lounge is closed, a mention of you shows a notice and a
  count in the Plugins menu. You can turn this off.
- **Your agents** show above the message field, those of every project: which ones need you, have
  finished or still work. Click one to open its chat. What you were writing stays.
- **Block** someone to stop seeing them, or **Report** a message. Messages that several people report
  are hidden until a moderator has looked.

## Privacy

- The Lounge never sends your code, prompts, session titles or project names. The names of your
  agents' sessions are shown on your Mac only.
- Agents cannot read or write the chat.
- Others see that you are waiting for an agent only if you turn on **Show that I am waiting**, and
  you can leave the list of people online with **Show me as online**.
- The server keeps your GitHub id, name and account age, your messages, photos and reactions, and a
  hash of your sign-in. Messages are deleted after 30 days. **Delete my data…** in the menu removes
  all of this at once. Our host can restore the database for 30 more days; after that it is gone for
  good.
- What stays after that: reports you made and counters for limits, without your name, for up to
  30 days; a ban, or a mute until it ends; and for 90 days a record of what a moderator did, with account numbers only.
- The Lounge asks GitHub for no permissions: it learns only your public profile.
- Link previews are fetched by the Lounge's server, so a site does not see who reads the chat.

Everyone can read what you write. Keep secrets, customer data and private code out.

## Testing

`node --test main.test.mjs`
