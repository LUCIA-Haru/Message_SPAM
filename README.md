# Message Spam

A small booth for sticky messages. You write a campaign, pick a mission, and share the public link with someone who is in on the joke. The page stays up until they finish the mission or offer the bypass word you set.

This app does not send email, install anything, or upload camera frames. Camera missions run entirely in the visitor's browser.

## Run

Requires Node.js 22.5 or newer (it uses Node's built-in SQLite).

```bash
npm install
npm start
```

Open http://localhost:3000. The operator booth is at http://localhost:3000/admin.

The database file is created at `data/booth.sqlite` on first launch. Set `PORT` or `DATA_DIR` if you need something other than `3000` and `./data`.

## Operator login

The first launch seeds one operator. The password is only written here, not on the sign-in screen:

- username: `admin`
- password: `lumen-stage-left`

Change it under **Password** after you sign in. To seed a different password on a brand-new database, set `ADMIN_PASSWORD` before the first launch.

## Create a campaign

1. Sign in and choose **New campaign**.
2. Write a title and the message the public page shows.
3. Leave the public link blank to generate it from the title, or type your own slug. The form shows the full host link as you type.
4. Pick a mission and its settings. The catalog on the board is the full menu:
   - **Dancing censor** — censor bars sit on the visitor's camera until they move enough.
   - **Funny pose** — they hold both hands up, or cover their face, and the page checks that locally.
   - **Type a phrase** — they type a line exactly. The server checks the text.
   - **Moving target** — they catch a moth a set number of times.
5. Set a bypass word and save. The next screen is the generated public link, a page under the address you are hosting. On your machine that is `http://localhost:3000/c/leftover-cake`. On alwaysdata it is `https://your-name.alwaysdata.net/c/leftover-cake`. Copy that and send it. The same link stays on the board.

## Host it on alwaysdata

Use a free [alwaysdata](https://www.alwaysdata.com/en/offers/) account. The site stays on, and the message is saved on their disk, so your friend can open the link the next day without you opening it.

1. Create the free account and pick a name. Your address becomes `https://your-name.alwaysdata.net`.
2. Put this project in the account, for example at `/home/your-name/message-spam`, and run `npm install` there.
3. Under Environment, set Node.js to version 22.
4. Under Web > Sites, add a Node.js site on that address. The start command is:

```bash
node --disable-warning=ExperimentalWarning /home/your-name/message-spam/src/server.js
```

The app listens on the `IP` and `PORT` alwaysdata provides.

5. Open `https://your-name.alwaysdata.net/admin`, sign in, and create the message. Copy the link it shows, such as `https://your-name.alwaysdata.net/c/leftover-cake`, and send that to your friend.

You can close your laptop. The next day your friend opens that link. You do not have to open it first, and there is no wake-up wait. The message is still there.

Log in to the alwaysdata admin panel about every four months in the first year. That is their account page, not the message link. A free account that nobody signs in to for a long time gets paused. Opening the message does not count as that sign-in.

Set `PUBLIC_HOST` only when the copied link shows an internal address instead of `your-name.alwaysdata.net`.

To add another mission type, append it in `src/missions.js`. If it needs a new on-page interaction, handle its id in `public/js/stage.js`. Camera missions must decide in the browser and must not post frames.

## Public link and bypass word

The public page is `/c/<slug>` on the domain where the booth is hosted. It shows the message and the mission you assigned. Anyone can open that URL; it does not expire and it does not require a sign-in. There is no close control. While the mission is unfinished, leaving the page raises the browser's own reload/close warning (`beforeunload`).

The visitor can leave cleanly in two ways:

- Finish the mission. Phrase and moth missions are checked by the server. Camera missions are judged on the page; only a done signal is posted, never a picture.
- Offer the bypass word. A small ※ at the bottom of the page opens the field. The word is not printed on the public page. A wrong word leaves the page in place. The right word, or a finished mission, replaces the warning with a clearance line so the tab can close normally.

`npm test` checks the admin board, a public campaign, the mission-complete path, and the bypass word.
