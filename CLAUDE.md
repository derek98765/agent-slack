# Dev servers

The API server always starts on port 3001, and the web app always starts on port 4999.

When I say "start the server", start both the API server and the web app.

Never kill the dev servers unless I explicitly tell you to.

# My two laptops

I use this app on two laptops, one at a time: a personal one and a work one. Data moves between them through the
data sync (server/src/sync.ts) to my private repo:

    https://github.com/derek98765/agent-slack-data.git

## "upload data": I'm about to leave this laptop

1. Push code: if `main` is ahead of `origin/main`, run `git push origin main`.
2. If `data/sync` doesn't exist yet (sync never set up here): ask me to stop the server on 3001, then run
   `npm run sync -- init https://github.com/derek98765/agent-slack-data.git`, then tell me to start it again.
   If init says the repo already has a data branch, this laptop should `join` instead: ask me first.
3. If `data/sync` exists: `curl -s -X POST -H 'content-type: application/json' localhost:3001/api/sync/now` and check the state is `ok`.
   If the server isn't running, `npm run sync -- status` and check the last commit was pushed
   (`git -C data/sync status -sb` shows no "ahead").
4. Linked agents' notes travel with opstack, not this sync: if `git -C ~/Projects/opstack status --porcelain agent-memory`
   shows changes, run `~/Projects/opstack/sync.sh`.
5. Tell me when it's safe to close the lid.

## "download data": I just arrived at this laptop

1. `git pull` on main; run `npm install` if package.json changed. Also `git -C ~/Projects/opstack pull` and
   `git -C ~/Projects/opstack submodule update --init --recursive`: linked agents' instructions and notes are there.
2. If `data/sync` doesn't exist yet: ask me to stop the server, then run
   `npm run sync -- join https://github.com/derek98765/agent-slack-data.git` and tell me where the backup of this
   laptop's old data went. If `data/app.db` exists, offer
   `npx tsx server/scripts/import-sqlite.ts data/app.db --merge` (server stopped) to add its old chats.
3. If `data/sync` exists: `curl -s -X POST -H 'content-type: application/json' localhost:3001/api/sync/now` (or ask me to start the server; it loads
   the other laptop's data on start). Check `GET localhost:3001/api/sync`.
4. If the state is `conflict` or `update`, tell me what it says and let me choose. Never pick for me.
5. Remind me that workspaces opened here for the first time ask "Where is X on this laptop?".

# Designing UI

Never use the browser's own dialogs (`confirm()`, `alert()`, `prompt()`). Use our modal instead: `ask`, `tell` and
`promptText` in `web/src/dialog.tsx` (see Dialogs in `DESIGN.md`).

Read `DESIGN.md` before designing or changing any UI, and follow it. If something you need isn't covered there, add
it to `DESIGN.md` in the same change.
