import { Loader2, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useApp } from "@/lib/app-context";

export function AddGameDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { act, t } = useApp();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setValue("");
      setError("");
      setBusy(false);
    }
  }, [open]);

  async function submit() {
    if (!value.trim()) {
      setError("Inserisci un AppID numerico o un link allo store");
      return;
    }
    setBusy(true);
    const ok = await act("add_game", { input: value });
    setBusy(false);
    if (ok) onOpenChange(false);
    else setError("Inserisci un AppID numerico o un link allo store");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 border-border bg-popover p-5 sm:max-w-[420px]">
        <DialogHeader className="gap-1">
          <DialogTitle className="text-[15px] font-semibold tracking-[-0.01em]">
            {t("Aggiungi gioco")}
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
            {t(
              "Incolla l'AppID o il link della pagina Steam. LuaTools scarica la lua dal repository configurato e la deposita nella cartella del gioco.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Input
            autoFocus
            value={value}
            placeholder="730 oppure https://store.steampowered.com/app/730"
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
            }}
            className="h-9 border-border bg-surface-2 text-[12.5px] placeholder:text-faint"
          />
          <p
            className={
              error
                ? "text-[11.5px] text-err"
                : "text-[11.5px] text-faint"
            }
          >
            {error
              ? t(error)
              : t("L'AppID compone l'URL del sorgente e la cartella di destinazione.")}
          </p>
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            variant="outline"
            size="sm"
            className="h-8 border-border bg-surface-2 text-[12px]"
            onClick={() => onOpenChange(false)}
          >
            {t("Annulla")}
          </Button>
          <Button
            size="sm"
            className="h-8 gap-1.5 text-[12px] font-semibold disabled:opacity-60"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? (
              <Loader2 className="size-[13px] animate-spin" />
            ) : (
              <Plus className="size-[13px]" />
            )}
            {t("Avvia download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
