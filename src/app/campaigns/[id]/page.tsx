import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { getCampaignDetail } from "@/lib/campaign";
import { env } from "@/lib/env";
import { CampaignClient, type Detail } from "./CampaignClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campaign | Glowleaf Outreach" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getCampaignDetail(id);
  if (!detail) notFound();
  const initial = JSON.parse(JSON.stringify({
    ...detail,
    config: { dryRun: env.dryRun, hardCutoffMin: env.hardCutoffMin, reminderAfterMin: env.reminderAfterMin, noResponseAfterMin: env.noResponseAfterMin, vetoMin: env.vetoMin },
  })) as Detail;
  return (
    <>
      <SiteHeader />
      <CampaignClient id={id} initial={initial} />
    </>
  );
}
