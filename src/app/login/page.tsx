import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/Logo";
import { authRequired } from "@/lib/session";

export const metadata = { title: "Sign in | Glowleaf Outreach" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  if (!authRequired()) redirect("/upload");
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto w-full max-w-sm py-16">
          <h1 className="font-display text-[2.4rem] font-semibold leading-[1.05]">Sign in to upload</h1>
          <p className="mt-3 text-ink-2">Use the team password for Glowleaf Outreach.</p>
          <Suspense><LoginForm /></Suspense>
        </div>
        <p className="text-[0.84rem] text-ink-3">Rosters and creator threads are only visible after signing in.</p>
      </div>
      <div className="relative hidden overflow-hidden bg-ink lg:block">
        <div className="dotfield absolute inset-0 opacity-40" />
        <div className="absolute inset-x-12 bottom-12 rounded-2xl bg-paper/[0.06] p-6 font-mono text-[0.95rem] leading-7 text-paper/85 ring-1 ring-paper/10">
          <p className="mb-2 font-sans text-[0.82rem] text-paper/50">Creator outreach summary</p>
          <p>INV-001 | CONFIRMED | 12000</p>
          <p>INV-002 | DECLINED | -</p>
          <p>INV-003 | NO_RESPONSE | -</p>
          <p>INV-004 | ESCALATED | -</p>
        </div>
      </div>
    </main>
  );
}
