# AERO-FARM

**A Smart Agricultural Field Monitoring, Forecasting and Early Warning System Using Remote Sensing, AI and IoT.**

AERO-FARM is a phone app (Android and iPhone) and a website, in Arabic and English, that watch farms from space. It
reads Sentinel-2 satellite pictures of each parcel, works out how healthy every 10 m square is, and
shows people where to look and what to do.

> Graduation project, still in progress. The satellite pictures are real. The health model is a
> stand-in for now and will be replaced by our final model. Field sensors (IoT) come in the next release.

## Contents

- [Who uses the app](#who-uses-the-app)
- [Built with](#built-with)
- [Test the app without a computer](#test-the-app-without-a-computer)
- [Run the app from the code](#run-the-app-from-the-code)
- [If something goes wrong](#if-something-goes-wrong)
- [Run your own server](#run-your-own-server)
- [Run the tests](#run-the-tests)
- [Project structure](#project-structure)
- [Contributing](#contributing)

## Who uses the app

| Role | What they do |
|---|---|
| Admin | Adds farms and people, asks for reports and checks them |
| Moderator | Follows farms in detail: every square, the numbers, forecasts and history. Suggests inspections |
| Inspector | Visits parcels and sends photos taken inside them, on Android also without a signal |
| Farm owner | Sees their own parcels, what is wrong and what to do |

## Built with

| Part | Tools |
|---|---|
| Phone app and website | React Native, Expo, Expo Router, TypeScript: one code for both |
| Backend | Node.js with Hono and Better Auth |
| Database | PostgreSQL with PostGIS. Its own rules decide who sees what |
| Pictures | Sentinel-2 (free and open data) |

## Test the app without a computer

Team members can open the latest published version in Expo Go. There is nothing to download or run.

1. Install **Expo Go** from the App Store or Google Play.
2. Make a free account on [expo.dev](https://expo.dev/signup).
3. Send the email of that account to the project leader, then accept the invitation you get.
4. Sign in to Expo Go with that account.
5. Open the link or scan the QR code from the project leader, and log in to the app with the username
   and password you were given.

> The app uses the shared database. What you save or delete there changes for everyone.

To get a newer version, close the app fully and open it again.

## Run the app from the code

This is for people who change the code.

### 1. What you need

- [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org) 22.18 or newer, and
  [Docker Desktop](https://www.docker.com/products/docker-desktop/), running
- The **Expo Go** app on your phone, from the App Store or Google Play
- Your computer and phone on the **same Wi-Fi**

### 2. Download the code

```
git clone https://github.com/MoustafaGabAbdelhamid/AERO-FARM.git
cd AERO-FARM/app && npm install
cd ../server && npm install
cd ../tests && npm install
```

### 3. Start everything

In the `tests` folder:

```
npm run phones
```

This starts a server on your computer with made-up farms and people, and then Expo. It prints the
logins; their password is in `tests/made-up/data.mjs`. Nothing you do there touches real data.

A QR code appears in the terminal.

- **Android:** open Expo Go and tap **Scan QR code**.
- **iPhone:** open the **Camera** app, point it at the QR code and tap the link.

On an iPhone, the computer and Expo Go must use the same Expo account: run `npx expo login` on the
computer and sign in to Expo Go with that account.

To stop, press `Ctrl + C`. `npm run down` removes the server and its made-up data.

## If something goes wrong

| Problem | Try this |
|---|---|
| The phone can't connect | Check that both are on the same Wi-Fi and allow Node.js in the computer's firewall. Some Wi-Fi networks keep devices apart: use a phone hotspot |
| Expo Go says you need to be signed in, or the published version doesn't open | Sign in to Expo Go with the account that was invited, and check that you accepted the invitation |
| Expo Go says the project needs another version | Update Expo Go from the store |
| The app can't reach the server | Check that Docker is running and that the phone is on the same Wi-Fi, then start again |
| Something strange after getting new code | Run `npm install` in all three folders, then `npm run down` and `npm run phones` |

Expo Go can't get push messages. The installed Android app can.

Found a bug? [Open an issue](https://github.com/MoustafaGabAbdelhamid/AERO-FARM/issues/new/choose).
This repository is public, so don't put passwords, real names or farm locations in it.

## Run your own server

The whole backend is one container, a PostgreSQL database and a folder for the photos. In `server/`:

1. Copy `.env.example` to `.env` and fill it in. Git ignores that file.
2. `docker compose up -d` starts the database and the backend, and builds the tables.
3. Make the first admin. The password is shown once:
   `docker compose exec backend node src/admin.ts make <username> "<name>"`

Everybody else is added by the admin in the app. Every night the backend makes one encrypted backup
file. To bring everything back on an empty server: `node src/backup.ts restore <file>`.

`npm run release` publishes a new version on [Railway](https://railway.com), after a backup, and
`npm run release -- back` returns to the version before. What Railway runs is in
`server/.railway/railway.ts`.

The website is only files: `npm run publish:web` in `app/` builds it and puts it on Vercel, which
passes `/api` on to the backend. `npm run publish:team` publishes the phone app in Expo Go, and
`npm run build:android` builds the app that is installed on Android.

## Run the tests

The tests start a throwaway copy of the server with made-up farms and people, log in as each kind of
person, use the app in a browser, and remove the copy again. They need Docker Desktop and Microsoft
Edge, and they refuse to run against a server that isn't on your own computer.

```
cd tests
npm test
```

`npm run up` keeps the copy, so you can run the tests again and again. `npm run down` removes it.
`npm run test:rescue` practises putting a backup back on an empty machine.
`npm run test:old-app` runs the app of the last release against the backend as it is now.

## Project structure

```
app/                    The phone app and the website
  src/app/              The screens' addresses (Expo Router): each file is one screen
  src/features/         The screens themselves: fields, moderator, inspector, admin, alerts, login
  src/components/       Shared pieces: buttons, text, icons, maps, tables
  src/lib/              Connection to the backend, work without a signal, translations, dates, names
  scripts/              Checks, publishing, and a small program that pretends to be a sensor
server/                 The backend
  db/                   Every database change, in order: tables, security rules, functions
  src/                  The addresses the app calls, login, satellite pictures, backup
tests/                  Tests that log in as each kind of person, with made-up farms
supabase/               The backend before this one. It goes away when nobody needs it any more
.github/                Automatic checks and forms
```

The security rules in the database decide who sees what, not the app.

## Contributing

Nobody pushes straight to `main`: every change goes through a reviewed pull request. The steps are
in [CONTRIBUTING.md](CONTRIBUTING.md).

There is no licence yet, so please ask before reusing the code.
