# Hosting the DIP Dashboard

The site has three parts:

| Part | Where | Why |
|---|---|---|
| React client | **Netlify** | static files (`netlify.toml`) |
| Express API | **Render** web service | needs a running server (`render.yaml`) |
| PostgreSQL | **Render** database | `render.yaml` |

Netlify passes `/api/*` and `/health` through to the API, so the browser only ever uses the Netlify address. Sign-in cookies stay on one site and every page reaches the API.

## 1. API and database on Render

1. Render → **New → Blueprint** → choose this GitHub repo. It creates `dip-db` and `dip-api`.
2. When asked for the `sync: false` values, use your Netlify address (you can fill these in after step 2 and redeploy):
   - `CORS_ORIGIN` and `CLIENT_URL`: `https://<your-site>.netlify.app`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: from Google Cloud (step 3)
   - `GOOGLE_REDIRECT_URI`: `https://<your-site>.netlify.app/api/v1/auth/google/callback`
3. On start-up the API runs the migrations. While `SEED_ON_START=true` it also loads the test roster and the 88 past projects.
4. Note the API address, e.g. `https://dip-api.onrender.com`, and check `https://dip-api.onrender.com/health` says `ok`.

## 2. Client on Netlify

1. Netlify → **Add new site → Import an existing project** → choose this repo and branch. `netlify.toml` sets the build (base `client`, publish `dist`).
2. **Site configuration → Environment variables**: add `API_ORIGIN` = the API address from step 1.4.
3. Deploy. Open `https://<your-site>.netlify.app/health`: it should show the API's `ok`.

## Signing in on the demo site

`render.yaml` sets `DEMO_LOGIN=true`. The login page then shows **Demo site · test accounts only**, with one-click buttons for Head of DIP, Committee member and Group rep (G01), plus a box for any other test roster email (e.g. `rep.g05@dip.example.test`, `committee2@dip.example.test`).

Anyone who opens the site can sign in with these accounts, so keep only test data on a demo site. **Before real students use it, set `DEMO_LOGIN=false` and `SEED_ON_START=false`**, and sign in with Google (step 3).

## 3. Google sign-in

1. Google Cloud Console → APIs & Services → Credentials → **OAuth client ID** (Web application).
2. Authorised JavaScript origin: `https://<your-site>.netlify.app`
3. Authorised redirect URI: `https://<your-site>.netlify.app/api/v1/auth/google/callback`
4. Put the client ID and secret into Render (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and redeploy the API.
5. Only emails on the roster can sign in. Add yours, with your role and group, in Render → `dip-db` → **Shell**:

```sql
INSERT INTO roster_entries (email, role_id, group_id)
VALUES ('you@flame.edu.in', (SELECT id FROM roles WHERE code = 'head'), NULL);
```

The role is `head`, `committee` or `rep`. For a rep, use the group's id: `(SELECT id FROM groups WHERE code = 'G01')`.

## Good to know

- **Free Render services sleep when idle.** The first request after a while can take up to a minute, so refresh if the first page load fails.
- **Uploaded files are kept in the database.** `render.yaml` sets `STORAGE_DRIVER=db`, so ticket PDFs, exports and geotag photos survive restarts (a free Render service wipes its disk). If you set the API up by hand, add `STORAGE_DRIVER=db` in Render → dip-api → Environment.
- **The email login is off in production unless `DEMO_LOGIN=true`.** Locally it is on with `DEV_LOGIN=true` in `server/.env`.
- **Geotags need HTTPS.** The camera and location only work on a secure address. The Netlify site is HTTPS, and `localhost` also works for local testing. Each rep posts 3 geotagged photos a day while the Head has **trip mode** on (Home page).
