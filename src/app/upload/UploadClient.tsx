"use client";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Phase = "idle" | "uploading" | "done" | "error";
interface Result { ok: boolean; campaignId: string | null; errors: string[]; errorEmailSentTo: string[]; offersSent: number }

const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function UploadClient() {
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<Result | null>(null);
  const shake = useAnimationControls();
  const router = useRouter();

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setFile(f);
    setResult(null);
    setPhase("idle");
  };

  async function upload() {
    if (!file) return;
    setPhase("uploading");
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const j = (await res.json()) as Result;
      setResult(j);
      if (j.ok && j.campaignId) {
        setPhase("done");
        setTimeout(() => router.push(`/campaigns/${j.campaignId}`), 1100);
      } else {
        setPhase("error");
        shake.start({ x: [0, -8, 7, -4, 2, 0], transition: { duration: 0.4 } });
      }
    } catch {
      setResult({ ok: false, campaignId: null, errors: ["The upload didn't reach the server. Check your connection and try again."], errorEmailSentTo: [], offersSent: 0 });
      setPhase("error");
    }
  }

  return (
    <div>
      <motion.div animate={shake}>
        <motion.label
          htmlFor="roster"
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          animate={{
            scale: drag ? 1.012 : 1,
            backgroundColor: drag ? "var(--color-leaf-soft)" : "var(--color-card)",
            borderColor: drag ? "var(--color-leaf)" : phase === "error" ? "var(--color-st-declined)" : "var(--color-line)",
          }}
          transition={{ type: "spring", stiffness: 400, damping: 30 }}
          className="relative flex min-h-[19rem] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[1.6rem] border-2 border-dashed px-6 py-12 text-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-leaf"
        >
          <input id="roster" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
            onChange={(e) => pick(e.target.files?.[0])} />
          <AnimatePresence mode="wait" initial={false}>
            {file ? (
              <motion.div key="file" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="flex flex-col items-center">
                <SheetIcon />
                <p className="mt-4 max-w-[28ch] truncate text-[1.1rem] font-medium">{file.name}</p>
                <p className="mt-1 text-[0.9rem] text-ink-3">{kb(file.size)}. Click or drop to choose a different file.</p>
              </motion.div>
            ) : (
              <motion.div key="empty" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="flex flex-col items-center">
                <motion.div animate={{ y: drag ? -6 : 0 }}><SheetIcon /></motion.div>
                <p className="font-display mt-5 text-[1.5rem] font-semibold">{drag ? "Drop to add the roster" : "Drop the roster here"}</p>
                <p className="mt-1.5 text-ink-3">or click to choose an .xlsx file, up to 5 MB</p>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.label>
      </motion.div>

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <UploadButton phase={phase} disabled={!file || phase === "uploading" || phase === "done"} onClick={upload} />
        <AnimatePresence>
          {phase === "done" && result && (
            <motion.p initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="text-[0.95rem] text-ink-2">
              {result.offersSent} offer{result.offersSent === 1 ? "" : "s"} sent. Opening the campaign…
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {phase === "error" && result && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert"
            className="mt-8 rounded-2xl border border-st-declined/25 bg-st-declined-bg/50 p-5 sm:p-6">
            <p className="font-display text-[1.3rem] font-semibold text-st-declined">
              {result.errors.length} problem{result.errors.length === 1 ? "" : "s"} found. Nothing was sent to creators.
            </p>
            <p className="mt-1 text-[0.92rem] text-ink-2">
              {result.errorEmailSentTo.length
                ? `The same list was emailed to ${result.errorEmailSentTo.join(", ")}.`
                : "No valid manager email was found in the file, so this list is only shown here."}{" "}
              Fix these and upload again.
            </p>
            <ul className="mt-4 space-y-2">
              {result.errors.map((e, i) => (
                <motion.li key={e + i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i * 0.04, 0.6) }}
                  className="flex gap-3 rounded-lg bg-card px-3.5 py-2.5 text-[0.93rem]">
                  <span className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-st-declined" />
                  {e}
                </motion.li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function UploadButton({ phase, disabled, onClick }: { phase: Phase; disabled: boolean; onClick: () => void }) {
  return (
    <motion.button layout onClick={onClick} disabled={disabled}
      className={`relative flex h-12 items-center justify-center overflow-hidden rounded-full px-7 font-medium text-paper transition-colors disabled:cursor-not-allowed ${phase === "done" ? "bg-leaf" : "bg-ink hover:bg-leaf-2 disabled:bg-ink/40"}`}
      transition={{ type: "spring", stiffness: 400, damping: 32 }}>
      <AnimatePresence mode="wait" initial={false}>
        {phase === "uploading" ? (
          <motion.span key="spin" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5">
            <span className="size-4 animate-spin rounded-full border-2 border-paper/30 border-t-paper" /> Checking the file
          </motion.span>
        ) : phase === "done" ? (
          <motion.span key="ok" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-2">
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
              <motion.path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, ease: "easeOut" }} />
            </svg>
            Offers sent
          </motion.span>
        ) : (
          <motion.span key="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {phase === "error" ? "Upload again" : "Check and send offers"}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

function SheetIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-14" aria-hidden>
      <rect x="9" y="5" width="30" height="38" rx="5" fill="var(--color-leaf-soft)" stroke="var(--color-leaf)" strokeWidth="1.6" />
      <path d="M9 17h30M9 26h30M9 35h30M20 5v38" stroke="var(--color-leaf)" strokeWidth="1.2" opacity="0.6" />
      <circle cx="36" cy="36" r="8" fill="var(--color-pollen)" stroke="var(--color-ink)" strokeWidth="1.4" />
      <path d="M36 40v-8M33 35l3-3 3 3" stroke="var(--color-ink)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
