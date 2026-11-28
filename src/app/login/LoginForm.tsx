"use client";
import { motion, useAnimationControls } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

export function LoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const controls = useAnimationControls();
  const router = useRouter();
  const next = useSearchParams().get("next") || "/upload";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
    setBusy(false);
    if (res.ok) { router.replace(next.startsWith("/") ? next : "/upload"); router.refresh(); return; }
    const j = await res.json().catch(() => ({}));
    setError(j.error ?? "Sign in failed");
    controls.start({ x: [0, -10, 9, -6, 4, 0], transition: { duration: 0.42 } });
  }

  return (
    <motion.form animate={controls} onSubmit={submit} className="mt-8 space-y-4">
      <div className="relative">
        <input id="pw" type="password" autoComplete="current-password" required value={password} placeholder=" "
          onChange={(e) => setPassword(e.target.value)}
          className={`peer w-full rounded-xl border bg-card px-4 pb-2.5 pt-6 text-[1rem] outline-none transition-colors focus:border-leaf ${error ? "border-st-declined" : "border-line"}`} />
        <label htmlFor="pw" className="pointer-events-none absolute left-4 top-4 origin-left text-ink-3 transition-all duration-200 peer-focus:top-2 peer-focus:text-[0.75rem] peer-[:not(:placeholder-shown)]:top-2 peer-[:not(:placeholder-shown)]:text-[0.75rem]">
          Team password
        </label>
      </div>
      {error && <p role="alert" className="text-[0.9rem] text-st-declined">{error}</p>}
      <button disabled={busy} className="w-full rounded-xl bg-ink py-3.5 font-medium text-paper transition-[background-color,transform] hover:bg-leaf-2 active:scale-[0.99] disabled:opacity-70">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </motion.form>
  );
}
