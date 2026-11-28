import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { listCampaigns } from "@/lib/campaign";
import { rupees } from "@/lib/templates";

export const metadata = { title: "Campaigns | Glowleaf Outreach" };
export const dynamic = "force-dynamic";

type Row = { id: string; file_name: string; uploaded_at: string; status: string; summary_sent: boolean; names: string[] | null; total: number; done: number; confirmed: number; spend: number };

const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function CampaignsPage() {
  const rows = (await listCampaigns()) as Row[];
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[1240px] px-5 pb-24 pt-8 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="font-display text-[2.6rem] font-semibold leading-[1.03] sm:text-[3.2rem]">Campaigns</h1>
          <Link href="/upload" className="rounded-full bg-ink px-5 py-2.5 font-medium text-paper transition-colors hover:bg-leaf-2">Upload roster</Link>
        </div>

        {rows.length === 0 ? (
          <div className="mt-12 rounded-[1.6rem] border border-dashed border-line px-6 py-20 text-center">
            <p className="font-display text-[1.6rem] font-semibold">No campaigns yet</p>
            <p className="mt-2 text-ink-2">Upload a roster and offers go out to every creator on it.</p>
            <Link href="/upload" className="mt-6 inline-block rounded-full bg-ink px-5 py-2.5 font-medium text-paper hover:bg-leaf-2">Upload roster</Link>
          </div>
        ) : (
          <ul className="mt-10 divide-y divide-line overflow-hidden rounded-[1.4rem] border border-line bg-card">
            {rows.map((r) => {
              const p = r.total ? r.done / r.total : 0;
              const invalid = r.status === "INVALID";
              return (
                <li key={r.id}>
                  <Link href={invalid ? "#" : `/campaigns/${r.id}`} aria-disabled={invalid}
                    className={`group grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-1 px-5 py-5 transition-colors sm:grid-cols-[auto_1fr_auto_auto] sm:px-6 ${invalid ? "cursor-default" : "hover:bg-paper/70"}`}>
                    <Ring value={invalid ? 0 : p} invalid={invalid} />
                    <div className="min-w-0">
                      <p className="truncate text-[1.06rem] font-medium">{invalid ? "Upload failed checks" : (r.names ?? []).join(", ")}</p>
                      <p className="truncate text-[0.88rem] text-ink-3">{r.file_name}, uploaded {when(r.uploaded_at)}</p>
                    </div>
                    <p className="col-start-2 text-[0.92rem] text-ink-2 tnum sm:col-start-auto sm:text-right">
                      {invalid ? "No emails sent to creators" : `${r.done} of ${r.total} settled, ${r.confirmed} confirmed`}
                    </p>
                    <p className="col-start-2 text-[0.92rem] tnum sm:col-start-auto sm:w-36 sm:text-right">
                      {invalid ? "" : r.summary_sent ? <span className="text-leaf">Summary sent</span> : r.spend ? <span>{rupees(r.spend)} agreed</span> : <span className="text-ink-3">In progress</span>}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}

function Ring({ value, invalid }: { value: number; invalid?: boolean }) {
  const r = 17, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 44 44" className="size-11 -rotate-90" aria-hidden>
      <circle cx="22" cy="22" r={r} fill="none" stroke="var(--color-line-2)" strokeWidth="4" />
      {invalid ? (
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--color-st-declined)" strokeWidth="4" strokeDasharray="3 5" />
      ) : (
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--color-leaf)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * value} ${c}`} />
      )}
    </svg>
  );
}
