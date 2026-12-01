import { SiteHeader } from "@/components/SiteHeader";

export const metadata = { title: "Privacy policy | Glowleaf Outreach" };

const UPDATED = "1 December 2026";

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[720px] px-5 pb-24 pt-8 sm:px-8 sm:pt-14">
        <h1 className="font-display text-[2.6rem] font-semibold leading-[1.05]">Privacy policy</h1>
        <p className="mt-3 text-ink-3">Last updated {UPDATED}</p>

        <div className="mt-10 space-y-8 text-[1.04rem] leading-[1.7] text-ink-2 [&_h2]:font-display [&_h2]:text-[1.4rem] [&_h2]:font-semibold [&_h2]:text-ink">
          <section>
            <h2>What this service is</h2>
            <p className="mt-2">
              Glowleaf Outreach is a tool for Glowleaf, a skincare brand, to invite creators to paid collaborations by email.
              A brand manager uploads a list of creators; the service emails each one an offer, reads their replies, and answers
              within fee limits Glowleaf sets.
            </p>
          </section>

          <section>
            <h2>What we collect</h2>
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>From the uploaded list: creator names, email addresses, niches and the fees Glowleaf offers, plus the campaign details and the manager&apos;s email address.</li>
              <li>The emails the service sends, and creators&apos; replies to them.</li>
              <li>A log of each decision the service makes, so every outcome can be checked.</li>
            </ul>
          </section>

          <section>
            <h2>Google account data</h2>
            <p className="mt-2">
              If the brand manager connects a Gmail or Google Workspace account, the service asks Google for two permissions:
              to send email (<code>gmail.send</code>) and to read email (<code>gmail.readonly</code>). It uses them only to send
              campaign emails from that account and to read creators&apos; replies to them. It only reads inbox messages whose subject
              contains a campaign invite ID such as <code>[INV-001]</code>; other email in the account is not opened, stored or used.
            </p>
            <p className="mt-2">
              Glowleaf Outreach&apos;s use and transfer of information received from Google APIs adheres to the{" "}
              <a className="text-leaf underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements. Google account data is not sold, not used for advertising, and not used to train
              general-purpose AI models.
            </p>
          </section>

          <section>
            <h2>How replies are read</h2>
            <p className="mt-2">
              The text of a creator&apos;s reply, with earlier quoted messages removed, is sent to Google&apos;s Gemini API so it can be
              classified (for example: accepts, asks for a different fee, asks a question). Fees and fee limits are never sent to it.
            </p>
          </section>

          <section>
            <h2>Who we share data with</h2>
            <p className="mt-2">
              Only the services that run the tool: Google (Gmail API and Gemini API), Vercel (hosting) and Neon (database).
              Data is not shared with anyone else.
            </p>
          </section>

          <section>
            <h2>Keeping and deleting data</h2>
            <p className="mt-2">
              Campaign data is kept while the campaign is reviewed. Creators who ask not to be emailed again are never emailed again.
              The brand manager can disconnect the Google account at any time from{" "}
              <a className="text-leaf underline" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>,
              which stops all access immediately. To have your data deleted, reply to any email you received from the service and ask.
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
