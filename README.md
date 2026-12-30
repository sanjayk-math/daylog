# Daylog

A private website for tracking your daily activities and seeing where your time goes.
GitHub Pages hosts the pages. Supabase holds your login and your entries.

To look around first, open `index.html` in a browser and choose **Try the demo**.

## Set up the database (Supabase)

1. Create an account at https://supabase.com and make a new project. Choose a region near you.
2. Open **SQL Editor**, paste in everything from `schema.sql`, and press **Run**.
   This creates the tables and the rules that keep each person's entries private.
3. Open **Authentication > Users > Add user > Create new user**. Enter your email and a strong
   password, and keep **Auto Confirm User** ticked. This is your login for the site.
4. Under **Authentication > Sign In / Providers**, turn off **Allow new users to sign up**.
   Leave the **Email** provider itself on, because you need it to sign in.
5. Find your project URL and **publishable key** (under **Project Settings > API Keys**, or the **Connect** button).
   Paste both into `config.js` and save the file.

The publishable key is meant to be public. Never put a key that starts with `sb_secret_`
in any of these files: it gives full access to your data.

## Put it online (GitHub)

1. Create a new **public** repository, for example `daylog`. GitHub's free plan needs it to be public.
   Your code will be visible, but your entries are not in it.
2. Choose **Add file > Upload files**, drag in all the files from this folder, and commit.
3. Open **Settings > Pages**. Under **Source** choose **Deploy from a branch**, then
   branch **main**, folder **/ (root)**, and **Save**.
4. After a few minutes your site is at `https://YOUR-USERNAME.github.io/Daylog_tracker/`.
5. In Supabase, open **Authentication > URL Configuration** and set **Site URL** to that address.
   Password reset links need this.

On your phone, open the address and use your browser's **Add to Home Screen** option.

## Good to know

- **Pausing:** Supabase pauses free projects after about a week with little activity. If the site
  can't load your log, open the Supabase dashboard and resume the project.
- **Backups:** use **Settings > Download as CSV** in the site now and then.
- **Timer:** it keeps running if you close the page, because only the start time is stored.
- **Internet:** you need a connection to log entries.
- **Focus chart:** it appears once you have rated entries on 14 different days.
- **Comparisons** use the same point in the earlier period, so a half-finished week is not
  compared with a full one.

## Files

| File | Purpose |
|---|---|
| `config.js` | Your project URL and publishable key. The only file you need to edit. |
| `schema.sql` | Database setup. Safe to run again. |
| `index.html`, `styles.css`, `app.js` | The website |
| `supabase.js` | Supabase's own library (version 2.121.0, MIT license) |
