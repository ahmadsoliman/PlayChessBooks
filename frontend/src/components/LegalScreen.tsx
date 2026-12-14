// SPDX-License-Identifier: GPL-3.0-or-later
// The privacy policy and terms of this site. They describe the hosted setup in docs/deploy.md
// (Supabase, Google Cloud Run, Cloudflare, Google Document AI, LlamaParse, Gemini). Running
// your own copy with
// other services? Change the text to match before you invite anyone.
import type { ReactNode } from 'react'
import { Link, TopBar } from './TopBar'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
const UPDATED = '14 December 2026'
/** Where people write about privacy or copyright: VITE_CONTACT_EMAIL, else GitHub issues. */
const EMAIL = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || undefined

function Contact() {
  return EMAIL ? (
    <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
  ) : (
    <a href={`${SOURCE}/issues`}>an issue on GitHub</a>
  )
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-2xl space-y-6 px-4 pt-8 pb-12 leading-relaxed text-ink-soft sm:px-5 [&_a]:text-link [&_a]:underline [&_h1]:text-ink [&_h2]:text-ink [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-5">
        <header>
          <h1 className="font-book text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm">Last updated {UPDATED}</p>
        </header>
        {children}
      </main>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-book text-xl font-semibold">{title}</h2>
      <div className="mt-2 space-y-2">{children}</div>
    </section>
  )
}

export function PrivacyScreen() {
  return (
    <Page title="Privacy policy">
      <p>
        PlayChessBooks is a free, open source app run by one person. It has no ads, no analytics and
        no tracking, and your data is never sold.
      </p>
      <Section title="What is stored">
        <ul>
          <li>
            Your account: your email address, a hashed password if you set one, and the display name
            you choose, kept by Supabase Auth. If you sign in with Google, Google tells us your
            email address, name and profile picture address; we use the name only as your display
            name and don't show the picture.
          </li>
          <li>
            Where you came from when you created your account, if the link you arrived on said so
            (for example "youtube" and the video's name in its utm_ fields). Nothing else about your
            visit, and nothing before you sign up.
          </li>
          <li>
            Your library: lessons, groups, books (pages scanned, borders, bookmarks), reading
            positions, and the PDFs you choose to keep. Stored in Supabase (Ireland, EU). Only you
            can open them.
          </li>
          <li>How many AI page readings your account used each day, so the daily limits work.</li>
          <li>
            In your browser: your sign-in session, your theme choice, and a copy of your library so
            it opens without a connection. Signing out deletes that copy. No cookies are used.
          </li>
          <li>
            When the app hits an error, its message and the page address (without anything after the
            ?) are sent to our server log, to fix it. Nothing about you or your lessons.
          </li>
        </ul>
      </Section>
      <Section title="Pages you send to be read">
        <p>
          A photo or PDF page you import is sent to our server on Google Cloud (Belgium, EU), read,
          and deleted straight away. It is never saved there. To read the text, the page is sent to:
        </p>
        <ul>
          <li>Google Document AI on Google Cloud (EU), or</li>
          <li>
            LlamaParse by LlamaIndex (United States), which does the same job. We delete the reading
            job and its result from LlamaParse as soon as it is done.
          </li>
          <li>
            Google Gemini (paid API, which Google does not use to train its models) when the first
            reading needs checking or fails.
          </li>
        </ul>
        <p>
          Born-digital PDF pages with their own text skip this step: only the picture of the board
          is read, on our server.
        </p>
      </Section>
      <Section title="Questions to the AI coach">
        <p>
          When you ask the AI coach something, your question, the position on the board, the
          engine's lines and the author's text near the move are sent through our server to Google
          Gemini (paid API, which Google does not use to train its models). We don't keep your
          questions or the answers; the conversation stays in your browser while the lesson is open.
          The coach answers a limited number of questions per account each day. You can turn it off
          under Study options.
        </p>
      </Section>
      <Section title="Services that handle your data">
        <ul>
          <li>Supabase: accounts and your library (EU).</li>
          <li>Google: sign-in, only if you choose Continue with Google.</li>
          <li>Google Cloud Run: reading pages (EU). Google keeps standard request logs.</li>
          <li>Cloudflare: serves the website and keeps standard request logs.</li>
          <li>
            Google Document AI, LlamaIndex and Google Gemini: reading page text and AI coach
            answers, as above.
          </li>
          <li>Your email provider and Supabase's email sender, for sign-up and password emails.</li>
        </ul>
      </Section>
      <Section title="Your choices">
        <ul>
          <li>Export your whole library to a file at any time from the library page.</li>
          <li>
            Delete your account on the <Link to="/account">Account</Link> page. That deletes your
            library, your kept PDFs and your account at once. Supabase's own backups expire within
            days.
          </li>
          <li>
            For anything else, such as a copy of your data or a question, write to <Contact />.
          </li>
        </ul>
      </Section>
      <Section title="Changes">
        <p>
          If this policy changes, the date above changes too. The app's code, including what it
          sends where, is public on <a href={SOURCE}>GitHub</a>.
        </p>
      </Section>
    </Page>
  )
}

export function TermsScreen() {
  return (
    <Page title="Terms of use">
      <Section title="The service">
        <p>
          PlayChessBooks is free to use and comes with no warranty: readings can be wrong, and the
          service can change, slow down or stop. Keep a backup of anything important (Export backup,
          on the library page).
        </p>
      </Section>
      <Section title="Your books">
        <ul>
          <li>
            Only import pages from books you own or may use. Book text and diagrams belong to their
            authors and publishers.
          </li>
          <li>
            Your library is for your own study. Share links contain only the moves and your own
            notes, never the author's text.
          </li>
          <li>
            If you hold the rights to a book and believe it is misused here, write to <Contact />.
          </li>
        </ul>
      </Section>
      <Section title="Fair use">
        <ul>
          <li>One account per person. No scripts, bots or bulk imports.</li>
          <li>
            Reading pages costs money, so there are daily limits per account. Accounts that try to
            get around them may be closed.
          </li>
          <li>Don't try to reach other people's data or break the service.</li>
        </ul>
      </Section>
      <Section title="Software">
        <p>
          The app is free software under the GPL-3.0 license; see <Link to="/about">About</Link> for
          the parts it uses and their licenses. These terms cover this website, not your rights
          under the GPL to run your own copy.
        </p>
      </Section>
      <Section title="Privacy">
        <p>
          See the <Link to="/privacy">privacy policy</Link>.
        </p>
      </Section>
    </Page>
  )
}
