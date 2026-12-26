import { Loader2 } from "lucide-react";
import { useState } from "react";

import { FlagGB, FlagIT } from "@/components/flags";
import { useApp } from "@/lib/app-context";
import type { Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** First launch only: the answer is written to settings, so the picker never
    comes back unless the file is removed. */
export function LanguageGate() {
  const { snap, act } = useApp();
  const [choice, setChoice] = useState<Lang>(
    navigator.language.toLowerCase().startsWith("en") ? "en" : "it",
  );
  const [busy, setBusy] = useState(false);

  // Wait for the real snapshot: EMPTY has no version and would flash the gate.
  if (snap.version === "" || snap.settings.langChosen) return null;

  async function pick(lang: Lang) {
    setChoice(lang);
    setBusy(true);
    await act("apply_settings", {
      patch: { ...snap.settings, lang, langChosen: true },
    });
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-[280] flex items-center justify-center bg-background/95 backdrop-blur-2xl">
      <div className="splash-glow splash-glow-a pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative flex w-[560px] max-w-[calc(100vw-48px)] flex-col items-center">
        <img
          src="/logo.png"
          alt=""
          draggable={false}
          className="size-[46px] rounded-[12px] object-contain ring-1 ring-white/10 shadow-[0_18px_50px_-28px_var(--primary)]"
        />
        <h1 className="mt-5 text-[24px] font-semibold tracking-[-0.03em] text-foreground">
          {choice === "en" ? "Choose your language" : "Scegli la lingua"}
        </h1>
        <p className="mt-1.5 text-[12.5px] text-muted-foreground">
          {choice === "en"
            ? "You can change it later in settings."
            : "Puoi cambiarla quando vuoi dalle impostazioni."}
        </p>

        <div className="mt-7 grid w-full grid-cols-2 gap-3">
          {(
            [
              { id: "it" as const, label: "Italiano", flag: FlagIT },
              { id: "en" as const, label: "English", flag: FlagGB },
            ] as const
          ).map((item) => {
            const Flag = item.flag;
            const active = choice === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={busy}
                onClick={() => void pick(item.id)}
                className={cn(
                  "group relative flex flex-col items-center gap-3 overflow-hidden rounded-xl border p-5 transition-all duration-200",
                  active
                    ? "border-primary/55 bg-primary/[0.08] shadow-[0_24px_60px_-40px_var(--primary)]"
                    : "border-border/90 bg-card hover:-translate-y-0.5 hover:border-border",
                  "disabled:opacity-70",
                )}
              >
                <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
                <span className="overflow-hidden rounded-[4px] ring-1 ring-white/15">
                  <Flag className="block h-[30px] w-[45px]" />
                </span>
                <span className="text-[13px] font-semibold text-foreground">
                  {item.label}
                </span>
                {busy && active ? (
                  <Loader2 className="absolute top-3 right-3 size-[13px] animate-spin text-primary" />
                ) : null}
              </button>
            );
          })}
        </div>

        <p className="mt-6 font-mono text-[10px] tracking-[0.18em] text-faint uppercase">
          LuaTools · {snap.version}
        </p>
      </div>
    </div>
  );
}
