// SPDX-License-Identifier: GPL-3.0-or-later
// The privacy policy, terms and refund policy of this site. They describe the hosted setup in
// docs/deploy.md (Supabase, Google Cloud Run, Cloudflare, Gemini, LlamaParse, Paddle) and cover
// what Paddle's domain review asks for (docs/billing.md). Running your own copy with other
// services? Change the text to match before you invite anyone.
import type { ReactNode } from 'react'
import { FREE_LESSONS, REFUND_DAYS, SAVED_PDFS } from '../lib/billing'
import { Link, TopBar } from './TopBar'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
/** Where people write about privacy or copyright: VITE_CONTACT_EMAIL, else GitHub issues. */
const EMAIL = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || undefined
/** Who runs the site, as Paddle and the privacy law ask: VITE_LEGAL_NAME and VITE_LEGAL_ADDRESS. */
const OPERATOR =
  (import.meta.env.VITE_LEGAL_NAME as string | undefined) || 'the operator of this website'
const ADDRESS = (import.meta.env.VITE_LEGAL_ADDRESS as string | undefined) || undefined
/** Where the server and the kept PDFs are, from the build's own addresses (api/README.md), so this
 * page changes with the switch and not before. */
const CLOUDFLARE_SERVER = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').startsWith(
  'https://api.',
)
const CLOUDFLARE_FILES = Boolean(import.meta.env.VITE_BOOK_FILES_URL)
const UPDATED = '29 December 2026'
const PADDLE_TERMS = 'https://www.paddle.com/legal/checkout-buyer-terms'
const PADDLE_PRIVACY = 'https://www.paddle.com/legal/privacy'

function Operator() {
  return (
    <>
      <strong className="text-ink">{OPERATOR}</strong>
      {ADDRESS && <>, {ADDRESS}</>}
    </>
  )
}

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
        PlayChessBooks is run by <Operator />, who decides what happens with your data (the
        controller). It has no ads and no tracking across sites, and your data is never sold. We
        count visits with Cloudflare Web Analytics, which sets no cookies and keeps no personal
        data. Questions about your data: <Contact />.
      </p>
      <Section title="What is stored, and why">
        <ul>
          <li>
            Your account: your email address, a hashed password if you set one, and the display name
            you choose, kept by Supabase Auth. If you sign in with Google, Google tells us your
            email address, name and profile picture address; we use the name only as your display
            name and don't show the picture. Why: to give you your account (our contract with you).
          </li>
          <li>
            Your plan: whether you are in your free week or subscribed, its dates, monthly or
            yearly, and Paddle's customer and subscription numbers. Not your card, which only Paddle
            sees. Why: to know whether your account has access (contract).
          </li>
          <li>
            Where you came from when you created your account: the tags of the link you arrived on,
            if it had any (for example "youtube" and the video's name in its utm_ fields), the
            website that sent you, if your browser said so (only the site, like "producthunt" or
            "google", not the page), the first page of ours you opened, and your answer to "Where
            did you hear about PlayChessBooks?" if you chose one. Nothing else about your visit, and
            nothing is saved before you sign up. Why: to know which videos, posts and sites work
            (our legitimate interest).
          </li>
          <li>
            Your library: lessons, groups, books (pages scanned, borders, bookmarks), reading
            positions, and the PDFs you choose to keep (the latest {SAVED_PDFS}). Stored in Supabase
            (Ireland, EU){CLOUDFLARE_FILES && ', the PDFs in Cloudflare R2 (EU)'}. Only you can open
            them. Why: it is the service you signed up for (contract).
          </li>
          <li>
            Your study record: the days you played lessons to the end and which lessons, how many
            moves you found on the first try, your daily goal and the badges you earned. Stored with
            your library, with a copy in your browser so it works offline. Without an account it
            stays in your browser only, and moves into your account when you sign in. You can hide
            it or clear it in your account settings. Why: to show you your streak, goal and badges
            (contract).
          </li>
          <li>
            How many pages your account had read and move explanations it asked for, so the limits
            work (contract, and our legitimate interest in keeping costs fair).
          </li>
          <li>
            How many free lessons and free page readings were used, and which subscription your free
            week was, kept against your account and against a one-way hash of your email address (so
            a new account with the same address doesn't get new free lessons or a second free week).
            We keep these after you delete your account, only for this (our legitimate interest in
            keeping the free lessons and the free week fair).
          </li>
          <li>
            In your browser: your sign-in session, your theme choice, and a copy of your library so
            it opens without a connection. Signing out deletes that copy. We set no cookies.
          </li>
          <li>
            When the app hits an error, its message and the page address (without anything after the
            ?) are sent to our server log, to fix it. Nothing about you or your lessons.
          </li>
        </ul>
      </Section>
      <Section title="Emails">
        <p>
          We email you only about your account: sign-up and sign-in links, password resets, and one
          reminder two days before your free week ends. Paddle emails you receipts and messages
          about your payments. No newsletters unless you ask for them.
        </p>
      </Section>
      <Section title="Payments">
        <p>
          Our order process is run by our online reseller Paddle.com, the Merchant of Record for all
          our orders. When you start your free week, Paddle collects your name, email address,
          country, card or PayPal details and receipts. Paddle uses them to take payments, charge
          the right tax and prevent fraud, under its own <a href={PADDLE_PRIVACY}>privacy notice</a>
          . Paddle's checkout may set cookies it needs for this. We get back only what is listed
          under "Your plan" above.
        </p>
      </Section>
      <Section title="Pages you send to be read">
        <p>
          A photo or PDF page you import is sent to our server on{' '}
          {CLOUDFLARE_SERVER ? 'Cloudflare (EU)' : 'Google Cloud (Belgium, EU)'}, read, and deleted
          straight away. It is never saved there. To read the text, the page is sent to:
        </p>
        <ul>
          <li>
            Google Gemini (paid API, which Google does not use to train its models), which reads
            every page.
          </li>
          <li>
            LlamaParse by LlamaIndex (United States), only when Gemini can't read the page. We
            delete the reading job and its result from LlamaParse as soon as it is done.
          </li>
        </ul>
        <p>
          Born-digital PDF pages with their own text skip this step: only the picture of the board
          is read, on our server.
        </p>
      </Section>
      <Section title="Move explanations">
        <p>
          There is no chatbot: you can't type questions to an AI. When you press a button to explain
          a move or position, the position on the board, the engine's lines and the author's text
          near the move are sent through our server to Google Gemini (paid API, which Google does
          not use to train its models). We don't keep the explanations; they stay in your browser
          while the lesson is open. You can turn explanations off under Study options.
        </p>
      </Section>
      <Section title="Who handles your data">
        <ul>
          <li>Supabase: accounts and your library (EU).</li>
          <li>Paddle: payments, tax and receipts, as above.</li>
          <li>Google: sign-in, only if you choose Continue with Google.</li>
          {!CLOUDFLARE_SERVER && (
            <li>Google Cloud Run: reading pages (EU). Google keeps standard request logs.</li>
          )}
          <li>Google Cloud Storage: a private daily backup of the database, without PDFs (EU).</li>
          <li>
            Cloudflare: serves the website{CLOUDFLARE_SERVER && ', reads pages (EU)'}
            {CLOUDFLARE_FILES && ', keeps your PDFs (EU)'} and keeps standard request logs. Its Web
            Analytics counts page loads, the page and site you came from, your country, device and
            browser, and how fast the page loaded, without cookies and without identifying you.
          </li>
          <li>Google Gemini and LlamaIndex: reading page text and move explanations, as above.</li>
          <li>Our email provider, for account emails and the free-week reminder.</li>
          <li>
            Professional advisers (such as an accountant) and authorities, only where the law
            requires it.
          </li>
        </ul>
        <p>
          Some of these are outside your country, including in the United States. Where the law asks
          for it, transfers are covered by the European Commission's standard contractual clauses or
          an adequacy decision, in the providers' data processing terms.
        </p>
      </Section>
      <Section title="How long we keep it">
        <p>
          Your account and library stay until you delete them. Of the PDFs you keep, the latest{' '}
          {SAVED_PDFS} are saved: when you upload another, the one uploaded longest ago is deleted
          automatically. Its book and lessons stay. Deleting your account deletes them at once;
          backups expire within six weeks. Payment and tax records are kept by Paddle for as long as
          tax law requires. Server logs are kept for about 30 days. The hash of your email address,
          its count of free lessons used and the number of the subscription that was your free week
          stay after you delete your account, so neither can be used again with a new account.
        </p>
      </Section>
      <Section title="Your rights">
        <ul>
          <li>Export your whole library to a file at any time from the library page.</li>
          <li>
            Delete your account on the <Link to="/account">Account</Link> page. That deletes your
            library, your kept PDFs and your account at once. Cancel a running subscription first.
          </li>
          <li>
            You can ask us for a copy of your data, to correct or delete it, to limit or object to
            how we use it, or to move it elsewhere, and withdraw any consent you gave. Write to{' '}
            <Contact />; we answer within one month. You can also complain to the data protection
            authority where you live.
          </li>
        </ul>
      </Section>
      <Section title="Children">
        <p>
          PlayChessBooks is for people aged 16 and over. We don't knowingly keep data about anyone
          younger. If you think a child under 16 has an account, write to <Contact /> and we will
          delete it.
        </p>
      </Section>
      <Section title="Security">
        <p>
          Everything travels encrypted, each account can only reach its own data (checked on our
          side at every request), and passwords are stored hashed. The app's code, including what it
          sends where, is public on <a href={SOURCE}>GitHub</a>.
        </p>
      </Section>
      <Section title="Changes">
        <p>If this policy changes, the date above changes too.</p>
      </Section>
    </Page>
  )
}

export function TermsScreen() {
  return (
    <Page title="Terms of use">
      <Section title="Who we are">
        <p>
          PlayChessBooks (playchessbooks.site) is run by <Operator />. These terms are an agreement
          between you and us. By creating an account or using the service, you agree to them. To
          reach us: <Contact />.
        </p>
      </Section>
      <Section title="Who can use it">
        <p>
          You must be at least 16 years old to create an account or use the service. By creating an
          account, you confirm that you are.
        </p>
      </Section>
      <Section title="The service">
        <p>
          PlayChessBooks turns pages of chess books you own into lessons you can play through: it
          reads the diagrams, moves and notes, and lets you study them with Guess the move, the
          engine, written move explanations and games against the computer. There is no chatbot: you
          can't chat with an AI in the service.
        </p>
        <p>
          We work to keep it running well, but we can't promise it will always be available or free
          of errors, and features can change. Keep a backup of anything important (Export backup, on
          the library page).
        </p>
      </Section>
      <Section title="Your plan and payments">
        <ul>
          <li>
            A free account opens PDF books, analyzes and plays any position against the engine, sets
            up positions, and makes {FREE_LESSONS} lessons. Making more lessons, Guess the move on
            them and the AI coach come with the plan.
          </li>
          <li>
            Your library keeps every book you open and its lessons. Your account saves the PDF files
            of your latest {SAVED_PDFS} books: a new upload replaces the oldest file. Keep your own
            copy of your PDFs, so you can open an older book again.
          </li>
          <li>
            There is one plan, paid monthly or yearly. Prices on the{' '}
            <Link to="/pricing">pricing page</Link> include tax.
          </li>
          <li>
            You can start the plan with a free week after you enter a card. Cancel before day 7 and
            you pay nothing. Otherwise the plan starts and renews automatically every month or year
            until you cancel. We email you two days before your free week ends. There is one free
            week per person: if you come back later, the plan is paid from the day you start it.
          </li>
          <li>
            Cancel any time on your <Link to="/account">Account</Link> page. You keep access until
            the end of the period you paid for, and you aren't charged again.
          </li>
          <li>
            Our order process is conducted by our online reseller Paddle.com. Paddle.com is the
            Merchant of Record for all our orders. Paddle provides all customer service inquiries
            and handles returns. Payments, billing, tax and cancellations are also covered by
            Paddle's <a href={PADDLE_TERMS}>buyer terms</a>.
          </li>
          <li>
            Refunds: see our <Link to="/refunds">refund policy</Link>.
          </li>
          <li>
            If we change the price, we tell you by email at least 30 days before it applies to you,
            and you can cancel before then.
          </li>
        </ul>
      </Section>
      <Section title="Your books">
        <ul>
          <li>
            Only import pages from books you own or may use, and only for your own study. Book text
            and diagrams belong to their authors and publishers.
          </li>
          <li>
            Don't upload a copy of a whole printed book that you scanned or photographed. In some
            countries, such as Germany, copying a book nearly completely is only allowed with the
            rights holder's consent, even for private study. Photos of the pages you are studying,
            and PDFs you bought or may use, are fine.
          </li>
          <li>
            Your lessons stay private. Share links contain only the moves and your own notes, never
            the author's text.
          </li>
          <li>
            If you hold the rights to a book and believe it is misused here, write to <Contact />{' '}
            and we will remove it. Accounts that infringe repeatedly are closed.
          </li>
        </ul>
      </Section>
      <Section title="AI features">
        <ul>
          <li>
            Page reading and move explanations use AI models. There is no chatbot and no free-text
            input to them: the app picks what is sent. Their output can be wrong: a misread move, a
            wrong explanation. Check the board and the book, and treat explanations as a study aid,
            not an authority.
          </li>
          <li>
            You are responsible for the pages you send (only ones you may use) and for how you use
            the results. The lessons made from your pages are yours to use for your own study.
          </li>
          <li>
            Don't try to get around the limits of AI features or make them produce anything other
            than chess study content. We may limit or turn off AI features for an account that does.
          </li>
        </ul>
      </Section>
      <Section title="Fair use">
        <ul>
          <li>One account per person. No scripts, bots, scraping or bulk imports.</li>
          <li>
            Reading pages costs money, so the plan has monthly and daily limits. Don't try to get
            around them.
          </li>
          <li>
            No unlawful use, fraud, spam or infringing other people's rights. Don't try to reach
            other people's data, probe for weaknesses, upload malware or disrupt the service.
          </li>
        </ul>
      </Section>
      <Section title="Suspending or closing accounts">
        <p>
          We may suspend or close an account that seriously or repeatedly breaks these terms, that
          doesn't pay, or that puts the service or other people at risk (security or fraud). Where
          we can, we tell you first and let you download your lessons. You can close your account
          yourself at any time on the <Link to="/account">Account</Link> page.
        </p>
      </Section>
      <Section title="Ownership">
        <p>
          The PlayChessBooks name, logo and hosted service belong to us. The app's source code is
          free software under the GPL-3.0 license (see <Link to="/about">About</Link>), which gives
          you the rights it states to run your own copy. These terms cover this website.
        </p>
      </Section>
      <Section title="Liability">
        <p>
          The service is provided as it is. As far as the law allows, we aren't liable for indirect
          losses, and our total liability is limited to what you paid us in the 12 months before the
          claim. Nothing here limits rights you have as a consumer that can't be limited by
          contract.
        </p>
      </Section>
      <Section title="Changes and law">
        <p>
          If these terms change, the date above changes too, and we tell you by email about changes
          that matter. These terms are governed by the laws of Egypt; if you are a consumer, you
          keep the protection of the mandatory laws of the country where you live.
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

export function RefundScreen() {
  return (
    <Page title="Refund policy">
      <p>
        We want you to be happy with PlayChessBooks. A free account lets you try it with your own
        book, and the free week lets you try the whole plan before you pay; cancel before it ends
        and you are never charged.
      </p>
      <Section title={`Money back within ${REFUND_DAYS} days`}>
        <p>
          If you're not satisfied, you can ask for a full refund within {REFUND_DAYS} days of any
          payment, for any reason. This applies to the first payment after your free week and to
          each renewal.
        </p>
      </Section>
      <Section title="How to ask">
        <ul>
          <li>
            Our order process is conducted by our online reseller Paddle.com, the Merchant of Record
            for all our orders, so refunds are paid by Paddle. Ask at{' '}
            <a href="https://paddle.net">paddle.net</a> with the email address you paid with, or use
            the link in your receipt.
          </li>
          <li>
            Or write to <Contact /> and we will arrange it.
          </li>
        </ul>
        <p>
          The money goes back to the card or account you paid with, usually within 5 to 10 working
          days. A refund ends the plan it pays back; cancel on your{' '}
          <Link to="/account">Account</Link> page to stop future renewals.
        </p>
      </Section>
      <Section title="Your rights">
        <p>
          This policy adds to, and doesn't limit, any rights you have under the consumer law of the
          country where you live. See also Paddle's{' '}
          <a href="https://www.paddle.com/legal/refund-policy">refund policy</a> and our{' '}
          <Link to="/terms">terms</Link>.
        </p>
      </Section>
    </Page>
  )
}
