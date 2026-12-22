# Municipality revenue reporting, Netlify edition

Static pages (`public/`) + one Netlify Function (`netlify/functions/api.mjs`) + Netlify Database (Postgres).

## Before you start
- Netlify Database needs a credit-based Netlify plan, and active databases use credits.
- Install Node.js 22.

## Deploy
1. `npm install`
2. `npm install -g netlify-cli`
3. `netlify login`, then `netlify init` (create the site).
4. In Netlify: Site configuration > Environment variables, add:
   - `SESSION_SECRET`: a random string of 32+ characters
     (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `ADMIN_PASSWORD`: at least 10 characters
   - `FISCAL_YEAR`: e.g. `1405` (defaults to `1403`, as in the old schema)
5. `netlify deploy --prod`
   The database is created and both migrations run automatically.

Connecting a Git repository also works. Dragging the folder into the Netlify website does not.

## First login
1. Sign in as `admin` with `ADMIN_PASSWORD`.
2. Press "ساخت رمزها". All 277 locations get random passwords, downloaded as `passwords.csv`.
   Give each location only its own line, then store the file securely.

Reset one location's password by selecting it in the report filter and using the edit form.
Changing `ADMIN_PASSWORD` (then redeploying) changes the admin password.

## Run locally
Copy `.env.example` to `.env`, fill it in, then run `netlify dev`
and, in a second terminal, `netlify database migrations apply`.

## Notes
- Do not edit a migration after it has been deployed. Add a new one.
- Deploy previews get a copy of production data and their links are public. Avoid sharing them.
- Existing data in a MySQL server is not included. Only the schema, codes and accounts are.
- 10 wrong passwords lock an account for 15 minutes.
