# Contributing

`main` is protected. Nobody pushes to it directly, and force pushes are blocked. Every change is
reviewed and approved by the project leader first.

## Make a change

1. Get the latest code:
   ```
   git checkout main
   git pull
   ```
2. Make your own branch, named after the work:
   ```
   git checkout -b fix/login-button
   ```
   Use `feature/...` for something new and `fix/...` for a correction.
3. Make the change and try it on a phone.
4. Run the checks from the `app` folder. Both must pass:
   ```
   npx tsc --noEmit
   npx expo lint
   ```
   The first one needs the app to have been started at least once (`npx expo start`).
5. Commit and push your branch:
   ```
   git add <the files you changed>
   git commit -m "Fix the login button in Arabic"
   git push -u origin fix/login-button
   ```
6. Open a **pull request** on GitHub and fill in the form. If changes are asked for, push them to the
   same branch.

## Commit messages

- Say what changes, in one short line: "Show the crop on the parcel page".
- One subject per commit. Add a few lines below only when the reason isn't clear.

## Rules

- Add new packages with `npx expo install <package>`, so the versions fit together.
- Every text people see goes in both `app/src/lib/i18n/en.json` and `ar.json`.
- Never edit an old file in `server/db`. Add a new one with the next number.
- This repository is public. Never commit passwords, secret keys, `.env.local`, farm files (KML),
  farm locations or real people's names, also not in screenshots.
