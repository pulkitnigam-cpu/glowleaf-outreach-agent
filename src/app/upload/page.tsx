import { SiteHeader } from "@/components/SiteHeader";
import { UploadClient } from "./UploadClient";
import { CREATOR_COLS, INVITE_COLS } from "@/lib/excel";
import { env } from "@/lib/env";

export const metadata = { title: "Upload roster | Glowleaf Outreach" };
export const dynamic = "force-dynamic";

export default function UploadPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[1240px] grid-cols-1 gap-12 px-5 pb-24 pt-8 sm:px-8 sm:pt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div>
          <h1 className="font-display text-[2.6rem] font-semibold leading-[1.03] sm:text-[3.2rem]">Upload a roster</h1>
          <p className="mt-4 max-w-[42ch] text-[1.06rem] leading-relaxed text-ink-2">
            Offers go out as soon as the file passes its checks. If anything is wrong, nothing is sent to creators and you get the full list of problems.
          </p>
          {env.dryRun && (
            <p className="mt-5 inline-flex rounded-lg bg-pollen-soft px-3 py-2 text-[0.9rem] text-ink">
              Dry run is on. Emails are recorded but not sent, and you can reply as a creator from the campaign page.
            </p>
          )}
          <div className="mt-10 space-y-7">
            <SheetSpec name="Creators" cols={[...CREATOR_COLS]} note="standard_fee is always offered first. max_fee is the hard ceiling." />
            <SheetSpec name="Invitations" cols={[...INVITE_COLS]} note="invite_id looks like INV-001. post_deadline can't be in the past." />
          </div>
          <a href="/Glowleaf_Input_Template.xlsx" download className="mt-8 inline-flex items-center gap-2 font-medium text-leaf underline decoration-leaf/30 decoration-2 underline-offset-[6px] hover:decoration-leaf">
            Download the Excel template
          </a>
        </div>
        <UploadClient />
      </main>
    </>
  );
}

function SheetSpec({ name, cols, note }: { name: string; cols: string[]; note: string }) {
  return (
    <div>
      <p className="font-medium">Sheet &ldquo;{name}&rdquo;</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {cols.map((c) => <code key={c} className="rounded-md bg-paper-2 px-2 py-1 font-mono text-[0.8rem] text-ink-2">{c}</code>)}
      </div>
      <p className="mt-2 text-[0.9rem] text-ink-3">{note}</p>
    </div>
  );
}
