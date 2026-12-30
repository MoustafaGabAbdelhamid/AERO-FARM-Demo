# AERO-FARM

**A Smart Agricultural Field Monitoring, Forecasting and Early Warning System Using Remote Sensing, AI and IoT.**

AERO-FARM is a phone app (Android and iPhone, Arabic and English) that watches farms from space. It
reads Sentinel-2 satellite pictures of each parcel, works out how healthy every 10 m square is, and
shows people where to look and what to do.

> Graduation project, still in progress. The satellite pictures are real. The health model is a
> stand-in for now and will be replaced by our final model. Field sensors (IoT) come in the next release.

## Contents

- [Who uses the app](#who-uses-the-app)
- [Built with](#built-with)
- [Run the app on your phone](#run-the-app-on-your-phone)
- [If something goes wrong](#if-something-goes-wrong)
- [Run your own backend (optional)](#run-your-own-backend-optional)
- [Project structure](#project-structure)
- [Contributing](#contributing)

## Who uses the app

| Role | What they do |
|---|---|
| Admin | Adds farms and people, asks for inspector reports |
| Moderator | Follows farms in detail: every square, the numbers, forecasts and history |
| Inspector | Visits parcels and sends photos taken inside them |
| Farm owner | Sees their own parcels, what is wrong and what to do |

## Built with

| Part | Tools |
|---|---|
| App | React Native, Expo, Expo Router, TypeScript |
| Backend | Supabase: Postgres with PostGIS, login, storage, server functions |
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

- [Git](https://git-scm.com/downloads)
- [Node.js](https://nodejs.org) 22 or newer
- The **Expo Go** app on your phone, from the App Store or Google Play
- Your computer and phone on the **same Wi-Fi**
- From the project leader: the two connection values for step 3, and a username and password

### 2. Download the code and install the dependencies

```
git clone https://github.com/MoustafaGabAbdelhamid/AERO-FARM.git
cd AERO-FARM/app
npm install
```

`npm install` downloads everything the app needs. It can take a few minutes the first time.

### 3. Add the connection values

Make your own settings file from the example:

```
# Windows (PowerShell or Command Prompt)
copy .env.example .env.local

# Mac or Linux
cp .env.example .env.local
```

Open `.env.local` and put in the two values you were given. Git ignores this file: never commit it.

### 4. Start the app

```
npx expo start --go
```

A QR code appears in the terminal.

- **Android:** open Expo Go and tap **Scan QR code**.
- **iPhone:** open the **Camera** app, point it at the QR code and tap the link.

On an iPhone, the computer and Expo Go must use the same Expo account: run `npx expo login` on the
computer and sign in to Expo Go with that account.

The first start takes a minute. Then log in with your username and password.

> The app uses the shared database. What you save or delete there changes for everyone.

To stop, press `Ctrl + C` in the terminal.

## If something goes wrong

| Problem | Try this |
|---|---|
| The phone can't connect | Check that both are on the same Wi-Fi and allow Node.js in the computer's firewall. If it still fails, run `npx expo start --go --tunnel` |
| Expo Go says you need to be signed in, or the published version doesn't open | Sign in to Expo Go with the account that was invited, and check that you accepted the invitation |
| Expo Go says the project needs another version | Update Expo Go from the store |
| The app can't reach the server, or login always fails | Check the two values in `.env.local`, then stop and start again |
| Something strange after getting new code | Run `npm install`, then `npx expo start --go --clear` |

Push notifications don't work in Expo Go. That is expected.

Found a bug? [Open an issue](https://github.com/MoustafaGabAbdelhamid/AERO-FARM/issues/new/choose).
This repository is public, so don't put passwords, real names or farm locations in it.

## Run your own backend (optional)

You only need this to change the database or the server functions. It needs
[Docker Desktop](https://www.docker.com/products/docker-desktop/). From the main folder:

```
npx supabase start
```

This makes a full local copy with an empty database and prints its address and publishable key. Put
those two in `app/.env.local` to use it. A phone needs your computer's Wi-Fi address instead of
`127.0.0.1`.

For the satellite pictures, run this once in the local database:

```sql
update private.sat_settings
set function_url = 'http://supabase_kong_app:8000/functions/v1/satellite', app_key = '<local publishable key>';
```

Run `npx supabase stop` when you finish.

## Run the tests (optional)

The tests start a throwaway copy of the server with made-up farms and people, log in as each kind of
person, open the app in a browser, and remove the copy again. They need Docker Desktop, and they
refuse to run against any address that isn't your own computer.

```
cd app && npm install
cd ../tests && npm install
npm test
```

`npm run up` keeps the copy, so you can run the tests again and again. `npm run down` removes it.
The made-up logins are in `tests/made-up/data.mjs`.

## Project structure

```
app/                    The phone app
  src/app/              The screens' addresses (Expo Router): each file is one screen
  src/features/         The screens themselves: fields, moderator, inspector, admin, alerts, login
  src/components/       Small shared pieces: buttons, text, icons
  src/constants/        Colours, sizes and labels
  src/lib/              Supabase connection, translations (i18n), dates, names, maps
  scripts/              A small program that pretends to be a sensor
supabase/               The backend
  migrations/           Every database change, in order: tables, security rules, functions
  functions/            Server functions: satellite pictures, people, sensor readings
tests/                  Tests that log in as each kind of person, with made-up farms
.github/                Automatic checks and forms
```

The security rules in the database decide who sees what, not the app.

## Contributing

Nobody pushes straight to `main`: every change goes through a reviewed pull request. The steps are
in [CONTRIBUTING.md](CONTRIBUTING.md).

There is no licence yet, so please ask before reusing the code.
