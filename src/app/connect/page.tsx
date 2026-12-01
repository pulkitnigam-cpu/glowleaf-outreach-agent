import { SiteHeader } from "@/components/SiteHeader";
import { connectedAccount, GMAIL_SCOPES } from "@/lib/gmail";
import { env } from "@/lib/env";

export const metadata = { title: "Email account | Glowleaf Outreach" };
export const dynamic = "force-dynamic";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const sp = await searchParams;
  const account = await connectedAccount().catch(() => null);
  const configured = Boolean(env.googleClientId && env.googleClientSecret);
  const live = env.emailProvider === "gmail" && !env.dryRun;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[760px] px-5 pb-24 pt-8 sm:px-8 sm:pt-14">
        <h1 className="font-display text-[2.6rem] font-semibold leading-[1.03] sm:text-[3.2rem]">Email account</h1>
        <p className="mt-4 max-w-[52ch] text-[1.06rem] leading-relaxed text-ink-2">
          The agent sends offers from this Gmail account and reads creators&apos; replies to them. It only ever reads emails whose subject contains an invite ID.
        </p>

        {sp.connected && <p role="status" className="mt-6 rounded-xl bg-leaf-soft px-4 py-3 text-leaf">Connected {sp.connected}. The agent can now send and read campaign email.</p>}
        {sp.error && <p role="alert" className="mt-6 rounded-xl bg-st-declined-bg px-4 py-3 text-st-declined">{sp.error}</p>}

        <section className="mt-8 rounded-[1.4rem] border border-line bg-card p-6">
          <dl className="grid gap-4 sm:grid-cols-[11rem_1fr]">
            <dt className="text-ink-3">Sending account</dt>
            <dd className="font-medium">{account ? account.email : "Not connected"}</dd>
            <dt className="text-ink-3">Allowed account</dt>
            <dd>{env.gmailSender || <span className="text-st-declined">GMAIL_SENDER isn&apos;t set</span>}</dd>
            <dt className="text-ink-3">Mode</dt>
            <dd>
              {live ? "Live: real emails are sent through Gmail"
                : env.emailProvider === "gmail" ? "Dry run: emails are recorded, not sent"
                : "Using Resend, not Gmail (EMAIL_PROVIDER isn't set to gmail)"}
            </dd>
            <dt className="text-ink-3">Permissions</dt>
            <dd className="text-ink-2">Send email, read email ({GMAIL_SCOPES.length} Google permissions)</dd>
          </dl>
          <div className="mt-6">
            {configured ? (
              <a href="/api/gmail/connect" className="inline-flex rounded-full bg-ink px-5 py-3 font-medium text-paper transition-colors hover:bg-leaf-2">
                {account ? "Reconnect Gmail" : "Connect Gmail"}
              </a>
            ) : (
              <p className="text-st-declined">GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET need to be set on the server first.</p>
            )}
          </div>
        </section>
        <p className="mt-6 text-[0.9rem] text-ink-3">
          Only {env.gmailSender || "the address in GMAIL_SENDER"} can be connected, so nobody else can take over the sender.
        </p>
      </main>
    </>
  );
}
