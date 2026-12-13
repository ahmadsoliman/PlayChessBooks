# Account emails

The emails Supabase Auth sends for PlayChessBooks, in the app's look. Each link carries a one-time
token hash to the app (`/auth/confirm`, or `/reset-password` for a reset), which opens it in
`frontend/src/lib/auth.ts`. Unlike Supabase's default links, these work in any browser, not only
the one that asked for the email.

To change one, edit `build.py` and run `python3 supabase/templates/build.py`; don't edit the
`.html` files by hand.

## Putting them into Supabase

[Authentication > Emails](https://supabase.com/dashboard/project/zozuecpvrtxhiucodnah/auth/templates):
for each email below, set the *Subject* and paste the whole `.html` file into *Message body*, then
**Save**. The two security notifications only go out once they are turned on there.

<!-- templates -->
| Email (Authentication > Emails) | Subject | Body |
| --- | --- | --- |
| Confirm sign up | `Confirm your email for PlayChessBooks` | [confirmation.html](confirmation.html) |
| Invite user | `You’re invited to PlayChessBooks` | [invite.html](invite.html) |
| Magic link | `Your PlayChessBooks sign-in link` | [magic_link.html](magic_link.html) |
| Reset password | `Reset your PlayChessBooks password` | [recovery.html](recovery.html) |
| Change email address | `Confirm your new email address` | [email_change.html](email_change.html) |
| Reauthentication | `{{ .Token }} is your PlayChessBooks code` | [reauthentication.html](reauthentication.html) |
| Security notifications > Password changed | `Your PlayChessBooks password was changed` | [password_changed_notification.html](password_changed_notification.html) |
| Security notifications > Email address changed | `Your PlayChessBooks email was changed` | [email_changed_notification.html](email_changed_notification.html) |
<!-- /templates -->

The links use `{{ .SiteURL }}` (Authentication > URL Configuration > *Site URL*), so set it to the
app's main address, `https://playchessbooks.site`. The logo is `{{ .SiteURL }}/icons/icon-192.png`.

Sign-in links ("magic links") need nothing else turned on: they come with the Email provider. The
app only sends them to existing accounts (`shouldCreateUser: false`), so new accounts still go
through sign-up and its terms.
