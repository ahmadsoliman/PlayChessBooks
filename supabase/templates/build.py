# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the Supabase Auth email templates in this folder: python3 supabase/templates/build.py

Every email shares one layout (the app's ink-on-paper look with the yellow highlighter). Links
carry a token hash to the app (/auth/confirm or /reset-password, frontend/src/lib/auth.ts), so
they work in any browser. Paste each .html file and its subject (README.md) into Supabase:
Authentication > Emails. The {{ .Name }} parts are Supabase's template variables.
"""

from pathlib import Path

HERE = Path(__file__).parent
SITE = "{{ .SiteURL }}"

CANVAS = "#eceff5"
SURFACE = "#ffffff"
INK = "#17213b"
INK_SOFT = "#4f5b77"
LINE = "#d0d8e4"
MARKER = "#ffd23f"
LINK = "#2f4fd6"
SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
SERIF = "Literata, Georgia, 'Times New Roman', serif"

RESET = f"{SITE}/reset-password"
MAGIC = f"{SITE}/login?with=link"


def link(url: str, text: str) -> str:
    return f'<a href="{url}" style="color:{LINK};text-decoration:underline;">{text}</a>'


def button(url: str, text: str) -> str:
    return f"""<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0 8px;">
                <tr>
                  <td align="center" bgcolor="{INK}" style="border-radius:999px;">
                    <a href="{url}" style="display:inline-block;padding:13px 28px;font-family:{SANS};font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:999px;">{text}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:{INK_SOFT};">If the button doesn’t work, copy this address into your browser:<br>
                <a href="{url}" style="color:{LINK};word-break:break-all;">{url}</a></p>"""


def code(token: str) -> str:
    return f"""<p style="margin:24px 0 8px;">
                <span style="display:inline-block;padding:10px 18px;border-radius:12px;background:{MARKER};color:#1d1a0c;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:6px;">{token}</span>
              </p>"""


def para(text: str) -> str:
    return f'<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:{INK};">{text}</p>'


def page(preheader: str, heading: str, body: str, more: str, why: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light only">
    <title>{heading}</title>
  </head>
  <body style="margin:0;padding:0;background:{CANVAS};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">{preheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="{CANVAS}" style="background:{CANVAS};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;">
            <tr>
              <td style="padding:0 4px 18px;font-family:{SERIF};font-size:20px;font-weight:600;color:{INK};">
                <a href="{SITE}" style="color:{INK};text-decoration:none;"><img src="{SITE}/icons/icon-192.png" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:8px;margin-right:10px;">PlayChessBooks</a>
              </td>
            </tr>
            <tr>
              <td bgcolor="{SURFACE}" style="background:{SURFACE};border:1px solid {LINE};border-top:5px solid {MARKER};border-radius:16px;padding:30px 26px 26px;font-family:{SANS};color:{INK};">
              <h1 style="margin:0 0 16px;font-family:{SERIF};font-size:26px;line-height:1.25;font-weight:600;color:{INK};">{heading}</h1>
              {body}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 8px 0;font-family:{SANS};font-size:13px;line-height:1.6;color:{INK_SOFT};">
                {more}
                <p style="margin:12px 0 0;">{why}</p>
                <p style="margin:12px 0 0;">{link(SITE, "PlayChessBooks")}: play through your chess books.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
"""


def confirm_link(kind: str) -> str:
    return f"{SITE}/auth/confirm?token_hash={{{{ .TokenHash }}}}&amp;type={kind}"


SIGN_IN_HELP = (
    f'<p style="margin:0;">Can’t remember your password? {link(RESET, "Reset it")}, '
    f'or {link(MAGIC, "sign in with an email link")} instead.</p>'
)
NOT_YOU = "If you didn’t ask for this, you can ignore this email: nothing changes."

TEMPLATES = {
    "confirmation": (
        "Confirm your email for PlayChessBooks",
        "One click and your library is ready.",
        "Confirm your email",
        para("Thanks for signing up! Confirm that this is your email address and your library opens, ready for your first book page.")
        + button(confirm_link("email"), "Confirm my email"),
        SIGN_IN_HELP,
        "You got this email because someone signed up for PlayChessBooks with {{ .Email }}. If it wasn’t you, ignore it and no account is made.",
    ),
    "invite": (
        "You’re invited to PlayChessBooks",
        "Turn your chess books into lessons you can play through.",
        "You’re invited",
        para("You’ve been invited to PlayChessBooks: photograph a page of a chess book and play through it on a board, with the author’s words beside every move.")
        + para("Accept the invitation and choose a password for {{ .Email }}.")
        + button(confirm_link("invite"), "Accept the invitation"),
        f'<p style="margin:0;">Already have an account? {link(MAGIC, "Sign in with an email link")}.</p>',
        "If you weren’t expecting this, you can ignore this email.",
    ),
    "magic_link": (
        "Your PlayChessBooks sign-in link",
        "Sign in without a password. The link works once.",
        "Your sign-in link",
        para("Use this button to sign in to PlayChessBooks. It works once, on any device, and expires soon.")
        + button(confirm_link("email"), "Sign me in"),
        f'<p style="margin:0;">Rather use a password? {link(RESET, "Choose a new one")}.</p>',
        NOT_YOU,
    ),
    "recovery": (
        "Reset your PlayChessBooks password",
        "Choose a new password. The link works once.",
        "Reset your password",
        para("Someone (hopefully you) asked to reset the password for {{ .Email }}. Choose a new one here; the link works once and expires soon.")
        + button(f"{SITE}/reset-password?token_hash={{{{ .TokenHash }}}}&amp;type=recovery", "Choose a new password"),
        f'<p style="margin:0;">Remembered it? You can also {link(MAGIC, "sign in with an email link")}.</p>',
        "If you didn’t ask for this, you can ignore this email: your password stays the same.",
    ),
    "email_change": (
        "Confirm your new email address",
        "One click to move your account to this address.",
        "Confirm your new email",
        para("Confirm that you want to change your PlayChessBooks email from {{ .Email }} to {{ .NewEmail }}.")
        + button(confirm_link("email_change"), "Confirm the change"),
        f'<p style="margin:0;">Didn’t ask for this? {link(RESET, "Reset your password")} to keep your account safe.</p>',
        "If you didn’t ask for this, ignore this email: your email address stays the same.",
    ),
    "reauthentication": (
        "{{ .Token }} is your PlayChessBooks code",
        "Your confirmation code.",
        "Your confirmation code",
        para("Enter this code in PlayChessBooks to confirm it’s you:")
        + code("{{ .Token }}")
        + f'<p style="margin:16px 0 0;font-size:13px;color:{INK_SOFT};">It expires soon and works once.</p>',
        f'<p style="margin:0;">Didn’t ask for this? {link(RESET, "Reset your password")} to keep your account safe.</p>',
        NOT_YOU,
    ),
    "password_changed_notification": (
        "Your PlayChessBooks password was changed",
        "Your password was just changed.",
        "Your password was changed",
        para("The password for {{ .Email }} on PlayChessBooks was just changed. If that was you, there’s nothing to do.")
        + para("If it wasn’t you, reset your password right away:")
        + button(RESET, "Reset my password"),
        f'<p style="margin:0;">You can also {link(MAGIC, "sign in with an email link")}.</p>',
        "We send this email whenever your password changes.",
    ),
    "email_changed_notification": (
        "Your PlayChessBooks email was changed",
        "Your account’s email address was changed.",
        "Your email address was changed",
        para("The email for your PlayChessBooks account was changed from {{ .OldEmail }} to {{ .Email }}. If that was you, there’s nothing to do.")
        + para("If it wasn’t you, reset your password right away:")
        + button(RESET, "Reset my password"),
        "",
        "We send this email whenever your account’s email address changes.",
    ),
}

DASHBOARD = {
    "confirmation": "Confirm sign up",
    "invite": "Invite user",
    "magic_link": "Magic link",
    "recovery": "Reset password",
    "email_change": "Change email address",
    "reauthentication": "Reauthentication",
    "password_changed_notification": "Security notifications > Password changed",
    "email_changed_notification": "Security notifications > Email address changed",
}

# The free-week reminder isn't a Supabase Auth email: the Edge Function trial-reminders sends it
# (supabase/functions/trial-reminders). It fills in {{SITE}}, {{END_DATE}} and {{PRICE}}.
TRIAL_ENDING = (
    "Your PlayChessBooks free week ends on {{END_DATE}}",
    "Nothing to do if you want to keep going. Cancel before {{END_DATE}} and you pay nothing.",
    "Your free week ends in two days",
    para("Thanks for trying PlayChessBooks! Your free week ends on <strong>{{END_DATE}}</strong>. "
         "After that your plan continues and Paddle, our reseller, charges {{PRICE}} to the card you entered.")
    + para("Want to keep going? There’s nothing to do. Not for you? Cancel before {{END_DATE}} in your account and you won’t be charged.")
    + button("{{SITE}}/account", "Manage my plan"),
    '<p style="margin:0;">Questions about a payment? Paddle handles them at '
    + link("https://paddle.net", "paddle.net") + ".</p>",
    "We send this email once, two days before your free week ends.",
)


def trial_ending_module() -> str:
    subject, pre, heading, body, more, why = TRIAL_ENDING
    html = page(pre, heading, body, more, why).replace(SITE, "{{SITE}}")
    for ch in ("\\", "`", "${"):
        assert ch not in html
    return (
        "// SPDX-License-Identifier: GPL-3.0-or-later\n"
        "// Generated by supabase/templates/build.py: edit it there, then run it again.\n"
        f"export const SUBJECT = {subject!r}\n"
        f"export const HTML = `{html}`\n"
    )


if __name__ == "__main__":
    (HERE.parent / "functions" / "trial-reminders" / "email.ts").write_text(trial_ending_module())
    rows = []
    for name, (subject, pre, heading, body, more, why) in TEMPLATES.items():
        (HERE / f"{name}.html").write_text(page(pre, heading, body, more, why))
        rows.append(f"| {DASHBOARD[name]} | `{subject}` | [{name}.html]({name}.html) |")
    readme = (HERE / "README.md").read_text()
    start, end = "<!-- templates -->", "<!-- /templates -->"
    head, rest = readme.split(start)
    _, tail = rest.split(end)
    table = "\n| Email (Authentication > Emails) | Subject | Body |\n| --- | --- | --- |\n" + "\n".join(rows) + "\n"
    (HERE / "README.md").write_text(head + start + table + end + tail)
