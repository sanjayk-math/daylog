# Daylog

A private habit tracker: one row per habit, one box per day. Tick what you did, plot your sleep
and deep work, and see how the month is going. GitHub Pages hosts the pages. Supabase holds your
login and your ticks.

To look around first, open `index.html` in a browser and choose **Try the demo**.

## Set up the database (Supabase)

1. (Already done if `config.js` is filled in: steps 1, 2 and 5.) Create an account at https://supabase.com and make a new project. Choose a region near you.
2. Open **SQL Editor**, paste in everything from `schema.sql`, and press **Run**.
   This creates the tables and the rules that keep each person's data private.
3. Open **Authentication > Users > Add user > Create new user**. Enter your email and a strong
   password, and keep **Auto Confirm User** ticked. This is your login for the site.
4. Decide who may join, under **Authentication > Sign In / Providers**. Leave the **Email** provider on.
   - **Anyone with the link:** keep **Allow new users to sign up** on. The login page has a
     **Create a new account** button. Each person sees only their own tracker.
   - **Only you:** turn **Allow new users to sign up** off. The button then says accounts are closed.

   While **Confirm email** is on, a new person must click a link in an email. Supabase's built-in email
   only reaches members of your own Supabase team, so for other people either set up your own SMTP
   provider, or turn **Confirm email** off. With it off, anyone can use an address that isn't theirs.
5. Find your project URL and **publishable key** (under **Project Settings > API Keys**, or the **Connect** button).
   Paste both into `config.js` and save the file.

The publishable key is meant to be public. Never put a key that starts with `sb_secret_`
in any of these files: it gives full access to your data.

## Put it online (GitHub)

1. Create a new **public** repository, for example `daylog`. GitHub's free plan needs it to be public.
   Your code will be visible, but your ticks are not in it.
2. Choose **Add file > Upload files**, drag in all the files from this folder, and commit.
3. Open **Settings > Pages**. Under **Source** choose **Deploy from a branch**, then
   branch **main**, folder **/ (root)**, and **Save**.
4. After a few minutes your site is at `https://YOUR-USERNAME.github.io/daylog/`.
5. In Supabase, open **Authentication > URL Configuration** and set **Site URL** to that address.
   Password reset links need this.

On your phone, open the address and use your browser's **Add to Home Screen** option.

## Using it

- **Tick a box:** each tap moves it from done, to not done, to partly done, to empty.
  On a phone, a checklist for the day sits above the month.
- **Weekly goals:** fill a circle each time. Weeks run Monday to Sunday, so a week that crosses
  two months appears in both with the same circles.
- **Sleep and deep work:** type the number, or click an empty day on the chart.
- **Settings:** rename, reorder, add or archive habits, and set the first day and length of your challenge.
- **Score:** the share done of the boxes you filled in. Partly counts as half. Empty boxes are left out.

## Good to know

- **Pausing:** Supabase pauses free projects after about a week with little activity. If the site
  can't open your tracker, open the Supabase dashboard and resume the project.
- **Backups:** use **Settings > Download as CSV** in the site now and then.
- **Internet:** you need a connection to save ticks. If a save fails, the box goes back and a message appears.

## Files

| File | Purpose |
|---|---|
| `config.js` | Your project URL and publishable key. The only file you need to edit. |
| `schema.sql` | Database setup. Safe to run again. |
| `index.html`, `styles.css`, `app.js` | The website |
| `supabase.js` | Supabase's own library (version 2.121.0, MIT license) |
| `caveat.woff2` | Caveat, the handwriting font (SIL Open Font License 1.1) |
