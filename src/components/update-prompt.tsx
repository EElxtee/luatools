import { Download, Loader2 } from "lucide-react";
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
import { appUpdateCheck, appUpdateInstall } from "@/lib/api";
import { useApp } from "@/lib/app-context";

/** Checks the signed manifest once per launch and, when a newer version is
    out, offers to install it. The install is the same signed NSIS flow as the
    Settings button: download, passive install, app restart. */
export function UpdatePrompt() {
  const { snap, t, toast } = useApp();
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = snap.version !== "";

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    appUpdateCheck()
      .then((remote) => {
        if (!cancelled && remote) setVersion(remote);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ready]);

  async function install() {
    setBusy(true);
    try {
      await appUpdateInstall();
      toast(t("Riavvio per completare l'aggiornamento"), 1);
    } catch (error) {
      setBusy(false);
      toast(String(error), 3);
    }
  }

  return (
    <Dialog
      open={version !== ""}
      onOpenChange={(open) => {
        if (!open && !busy) setVersion("");
      }}
    >
      <DialogContent
        className="gap-4 border-border bg-popover p-5 sm:max-w-[420px]"
        showCloseButton={!busy}
      >
        <DialogHeader className="gap-1">
          <DialogTitle className="text-[15px] font-semibold tracking-[-0.01em]">
            {t("Aggiornamento disponibile")}
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed text-muted-foreground">
            {t("La versione v{version} è pronta: installala e LuaTools si riavvia.", {
              version,
            })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[12px]"
            disabled={busy}
            onClick={() => setVersion("")}
          >
            {t("Dopo")}
          </Button>
          <Button
            size="sm"
            className="h-8 gap-1.5 text-[12px]"
            disabled={busy}
            onClick={() => void install()}
          >
            {busy ? (
              <Loader2 className="size-[13px] animate-spin" />
            ) : (
              <Download className="size-[13px]" />
            )}
            {busy ? t("Installazione in corso...") : t("Aggiorna ora")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
