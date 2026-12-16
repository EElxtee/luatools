import {
  Check,
  Copy,
  Download,
  FolderOpen,
  FolderSearch,
  HardDrive,
  Image as ImageIcon,
  Languages,
  Link2,
  LogIn,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Terminal,
  Upload,
} from "lucide-react";
import { useEffect, useState } from "react";

import { FlagGB, FlagIT } from "@/components/flags";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useApp } from "@/lib/app-context";
import { appearanceUrl, appUpdateCheck, appUpdateInstall, browseSteam, luatoolsLogin } from "@/lib/api";
import type { Settings } from "@/lib/api";
import type { Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const ACCENTS = [
  { name: "Viola", value: "#8b7cff" },
  { name: "Ciano", value: "#4cc9f0" },
  { name: "Verde", value: "#48c78e" },
  { name: "Ambra", value: "#e8b45a" },
  { name: "Rosa", value: "#ff6b9d" },
  { name: "Rosso", value: "#e36b75" },
];

const POLLS = [
  { value: 500, label: "0,5 secondi" },
  { value: 700, label: "0,7 secondi" },
  { value: 1000, label: "1 secondo" },
  { value: 2000, label: "2 secondi" },
];

function Field({
  label,
  hint,
  value,
  onChange,
  mono,
  children,
}: {
  label: string;
  hint?: string;
  value?: string;
  onChange?: (value: string) => void;
  mono?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[12px] font-medium text-foreground/85">
        {label}
      </Label>
      {onChange ? (
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={
            mono
              ? "h-[34px] border-border bg-surface-2 font-mono text-[11.5px] text-muted-foreground"
              : "h-[34px] border-border bg-surface-2 text-[12px]"
          }
        />
      ) : null}
      {children}
      {hint ? (
        <p className="text-[11px] leading-relaxed text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

/** One labelled switch. Used for every boolean setting so the rows never
    drift apart in alignment or wording style. */
function ToggleRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-foreground/90">{title}</div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-faint">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** One image slot: preview, pick, restore. The pick copies the file into the
    data dir on the Rust side, so moving the original doesn't break the app. */
function AppearanceSlot({
  kind,
  title,
  hint,
}: {
  kind: "wallpaper" | "logo";
  title: string;
  hint: string;
}) {
  const { snap, act, t } = useApp();
  const set = snap.appearance[kind];

  return (
    <div className="flex items-center gap-4">
      <div
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-surface-2",
          set ? "border-border" : "border-dashed border-border/80",
          kind === "logo" ? "size-[62px]" : "h-[70px] w-[124px]",
        )}
      >
        {set ? (
          <img
            src={appearanceUrl(kind, snap.appearance.version)}
            alt=""
            className={cn(
              "size-full",
              kind === "logo" ? "object-contain p-1.5" : "object-cover",
            )}
          />
        ) : kind === "logo" ? (
          <img
            src="/logo.png"
            alt=""
            className="size-full object-contain p-1.5 opacity-30"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-[radial-gradient(120%_120%_at_50%_0%,#191b24_0%,#0c0d12_100%)]">
            <img src="/logo.png" alt="" className="h-9 object-contain opacity-35" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-medium text-foreground/90">
          {title}
        </div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-faint">{hint}</p>
        <div className="mt-2 flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 border-border bg-surface-2 px-2.5 text-[11.5px]"
            onClick={() => void act("set_appearance", { kind })}
          >
            <Upload className="size-[12px]" /> {t("Scegli")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!set}
            className="h-7 gap-1.5 px-2.5 text-[11.5px] text-muted-foreground disabled:opacity-35"
            onClick={() => void act("clear_appearance", { kind })}
          >
            <RotateCcw className="size-[12px]" /> {t("Ripristina")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LanguageRow({
  value,
  onChange,
}: {
  value: Lang;
  onChange: (lang: Lang) => void;
}) {
  const { t } = useApp();

  const options = [
    { id: "it" as const, label: "Italiano", flag: FlagIT },
    { id: "en" as const, label: "English", flag: FlagGB },
  ];

  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <p className="text-[11px] leading-relaxed text-faint">
          {t("Lingua dell'interfaccia. Il cambio si applica dopo Salva.")}
        </p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        {options.map((item) => {
          const Flag = item.flag;
          const active = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-pressed={active}
              onClick={() => onChange(item.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150",
                active
                  ? "border-primary/55 bg-primary/[0.09] text-foreground"
                  : "border-border bg-surface-2 text-muted-foreground hover:border-border/80 hover:text-foreground",
              )}
            >
              <span className="overflow-hidden rounded-[2px] ring-1 ring-white/15">
                <Flag className="block h-[12px] w-[18px]" />
              </span>
              {item.label}
              {active ? <Check className="size-[11px] text-primary" strokeWidth={3} /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { snap, act, toast, t } = useApp();
  const [draft, setDraft] = useState(snap.settings);
  const [copied, setCopied] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  // The snapshot object is rebuilt every poll, so sync on the values instead of
  // the reference — otherwise an in-progress edit is wiped every 700 ms.
  const persisted = JSON.stringify(snap.settings);
  useEffect(() => {
    setDraft(JSON.parse(persisted) as Settings);
  }, [persisted]);

  const dirty =
    draft.steamOverride !== snap.settings.steamOverride ||
    draft.sourceTemplate !== snap.settings.sourceTemplate ||
    draft.sources !== snap.settings.sources ||
    draft.updateUrl !== snap.settings.updateUrl ||
    draft.apisUrl !== snap.settings.apisUrl ||
    draft.closeToTray !== snap.settings.closeToTray ||
    draft.autoRestart !== snap.settings.autoRestart ||
    draft.accent !== snap.settings.accent ||
    draft.animations !== snap.settings.animations ||
    draft.glass !== snap.settings.glass ||
    draft.pollMs !== snap.settings.pollMs ||
    draft.lang !== snap.settings.lang ||
    draft.luatoolsCookie !== snap.settings.luatoolsCookie;

  async function browse() {
    const path = await browseSteam();
    if (path) {
      setDraft((current) => ({ ...current, steamOverride: path }));
      toast(t("Premi Salva per applicare il percorso"), 2);
    }
  }

  async function signIn() {
    setSigningIn(true);
    try {
      const cookie = await luatoolsLogin();
      setDraft((current) => ({ ...current, luatoolsCookie: cookie }));
      toast(t("lua.tools collegato"), 3);
    } catch (error) {
      toast(String(error), 3);
    } finally {
      setSigningIn(false);
    }
  }

  async function checkAppUpdate() {
    try {
      const version = await appUpdateCheck();
      setUpdateVersion(version);
      toast(
        version ? `v${version} ${t("disponibile")}` : t("Sei all'ultima versione"),
        1,
      );
    } catch (error) {
      toast(String(error), 3);
    }
  }

  async function installAppUpdate() {
    setUpdating(true);
    try {
      await appUpdateInstall();
      toast(t("Riavvio per completare l'aggiornamento"), 1);
    } catch (error) {
      toast(String(error), 3);
      setUpdating(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-6 pt-4 pb-6">
        <PageHeader
          eyebrow="Configuration"
          title={t("Impostazioni")}
          subtitle={t("Percorsi, sorgenti e comportamento dell'app.")}
          actions={
            <Button
              size="sm"
              disabled={!dirty}
              className="h-8 gap-1.5 text-[12px] font-semibold disabled:opacity-40"
              onClick={() =>
                void act("apply_settings", { patch: draft })
              }
            >
              <Save className="size-[13px]" /> {t("Salva")}
            </Button>
          }
        />

        <Tabs defaultValue="general" className="gap-4">
          <TabsList className="h-8 gap-0.5 border border-border bg-card p-0.5">
            <TabsTrigger value="general" className="h-7 px-3 text-[12px]">
              {t("Generale")}
            </TabsTrigger>
            <TabsTrigger value="sources" className="h-7 px-3 text-[12px]">
              {t("Sorgenti")}
            </TabsTrigger>
            <TabsTrigger value="appearance" className="h-7 px-3 text-[12px]">
              {t("Aspetto")}
            </TabsTrigger>
            <TabsTrigger value="data" className="h-7 px-3 text-[12px]">
              {t("Dati")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="general">
            <div className="flex flex-col gap-3">
              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <Languages className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Lingua")}
                  </span>
                </div>

                <LanguageRow
                  value={draft.lang}
                  onChange={(lang) =>
                    setDraft((current) => ({ ...current, lang, langChosen: true }))
                  }
                />
              </Card>

              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <FolderSearch className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Percorso Steam")}
                  </span>
                </div>

                <Field
                  label={t("Cartella di installazione")}
                  hint={
                    snap.steamAvailable
                      ? t("Rilevato: {path}", { path: snap.steamRoot })
                      : t(
                          "Non rilevato automaticamente. Indica la cartella che contiene steamapps.",
                        )
                  }
                  value={draft.steamOverride}
                  mono
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, steamOverride: value }))
                  }
                />

                <div className="mt-2 flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                    onClick={() => void browse()}
                  >
                    <FolderSearch className="size-[13px]" /> {t("Sfoglia")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                    onClick={() => void act("open_data_dir")}
                  >
                    <FolderOpen className="size-[13px]" /> {t("Cartella dati")}
                  </Button>
                </div>

                <Separator className="my-4 bg-border" />

                <ToggleRow
                  title={t("Chiudi nella tray")}
                  hint={t(
                    "Il pulsante di chiusura nasconde la finestra invece di terminare l'app. Il loader la riapre al prossimo avvio.",
                  )}
                  checked={draft.closeToTray}
                  onChange={(checked) =>
                    setDraft((current) => ({ ...current, closeToTray: checked }))
                  }
                />

                <Separator className="my-4 bg-border" />

                <ToggleRow
                  title={t("Riavvia Steam dopo l'import")}
                  hint={t(
                    "Steam legge le dimensioni dei depot solo all'avvio: senza riavvio un gioco appena aggiunto resta a 0 B finché non riapri il client.",
                  )}
                  checked={draft.autoRestart}
                  onChange={(checked) =>
                    setDraft((current) => ({ ...current, autoRestart: checked }))
                  }
                />

                <Separator className="my-4 bg-border" />

                <div className="flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-foreground/90">
                      {t("Aggiornamento interfaccia")}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-faint">
                      {t(
                        "Ogni quanto la UI rilegge lo stato di Steam. Più basso è più reattivo, più alto pesa meno.",
                      )}
                    </p>
                  </div>
                  <Select
                    value={String(draft.pollMs)}
                    onValueChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        pollMs: Number(value),
                      }))
                    }
                  >
                    <SelectTrigger className="h-[32px] w-[148px] shrink-0 border-border bg-surface-2 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {POLLS.map((item) => (
                        <SelectItem
                          key={item.value}
                          value={String(item.value)}
                          className="text-[12.5px]"
                        >
                          {t(item.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="sources">
            <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
              <div className="mb-3 flex items-center gap-2">
                <Server className="size-[14px] text-faint" />
                <span className="text-[12.5px] font-semibold text-foreground">
                  {t("Sorgenti e aggiornamenti")}
                </span>
              </div>

              <div className="space-y-4">
                <Field
                  label={t("Sorgenti multiple")}
                  hint={t(
                    "Un URL per riga, provati dall'alto verso il basso: vince la prima sorgente che consegna un pacchetto con chiavi vere. {appid} viene sostituito con l'AppID.",
                  )}
                >
                  <Textarea
                    value={draft.sources}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, sources: event.target.value }))
                    }
                    rows={5}
                    spellCheck={false}
                    className="border-border bg-surface-2 font-mono text-[11.5px] text-muted-foreground"
                  />
                </Field>

                <Field
                  label={t("URL controllo aggiornamenti")}
                  hint={t(
                    "Endpoint che espone il tag dell'ultima release del plugin.",
                  )}
                  value={draft.updateUrl}
                  mono
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, updateUrl: value }))
                  }
                />

                <Field
                  label={t("URL API giochi")}
                  hint={t(
                    "Base usata dal frontend Steam per interrogare lo stato delle lua.",
                  )}
                  value={draft.apisUrl}
                  mono
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, apisUrl: value }))
                  }
                />
              </div>
            </Card>

            <Card className="mt-3 gap-0 border-border/90 bg-card p-4 shadow-none">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Link2 className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    lua.tools
                  </span>
                </div>
                <span
                  className={cn(
                    "text-[11px] font-medium",
                    draft.luatoolsCookie ? "text-[#48c78e]" : "text-faint",
                  )}
                >
                  {draft.luatoolsCookie ? t("Collegato") : t("Non collegato")}
                </span>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    disabled={signingIn}
                    className="h-8 gap-1.5 text-[12px] font-semibold"
                    onClick={() => void signIn()}
                  >
                    <LogIn className="size-[13px]" />{" "}
                    {signingIn ? t("Attendi…") : t("Accedi con Discord")}
                  </Button>
                  {draft.luatoolsCookie ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 text-[12px] text-muted-foreground"
                      onClick={() =>
                        setDraft((current) => ({ ...current, luatoolsCookie: "" }))
                      }
                    >
                      {t("Scollega")}
                    </Button>
                  ) : null}
                </div>

                <Field
                  label={t("Cookie di sessione")}
                  hint={t(
                    "Solo se l'accesso automatico non funziona: incolla la riga Cookie presa dal browser. Lo salvi con Salva.",
                  )}
                  value={draft.luatoolsCookie}
                  mono
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, luatoolsCookie: value }))
                  }
                />
                <p className="text-[11px] leading-relaxed text-faint">
                  {t(
                    "Apre la finestra di accesso di lua.tools e tiene la sessione: da lì l'app scarica le lua che gli altri host non hanno, tipo i giochi appena usciti.",
                  )}
                </p>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value="appearance">
            <div className="flex flex-col gap-3">
              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <Palette className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Colore accento")}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((current) => ({ ...current, accent: "#8b7cff" }))
                    }
                    className="ml-auto rounded-sm text-[11px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
                  >
                    {t("Predefinito")}
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  {ACCENTS.map((item) => {
                    const selected = draft.accent === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        title={t(item.name)}
                        aria-label={t(item.name)}
                        aria-pressed={selected}
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            accent: item.value,
                          }))
                        }
                        className={cn(
                          "relative flex size-[26px] items-center justify-center rounded-full ring-1 ring-white/15 transition-transform duration-150 hover:scale-110",
                          selected && "ring-2 ring-white/70",
                        )}
                        style={{
                          background: item.value,
                          boxShadow: `0 8px 18px -10px ${item.value}`,
                        }}
                      >
                        {selected ? (
                          <Check
                            className="size-[13px] text-black/75"
                            strokeWidth={3}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                  <span className="ml-1 font-mono text-[11px] text-faint">
                    {draft.accent}
                  </span>
                </div>

                <Separator className="my-4 bg-border" />

                <div className="space-y-4">
                  <ToggleRow
                    title={t("Animazioni")}
                    hint={t(
                      "Transizioni di pagina, comparsa a cascata e bagliori sui pannelli.",
                    )}
                    checked={draft.animations}
                    onChange={(checked) =>
                      setDraft((current) => ({
                        ...current,
                        animations: checked,
                      }))
                    }
                  />
                  <ToggleRow
                    title={t("Sfocatura pannelli")}
                    hint={t(
                      "Vetro smerigliato su barra laterale, titlebar e menu. Spegnilo per un look più netto e meno GPU.",
                    )}
                    checked={draft.glass}
                    onChange={(checked) =>
                      setDraft((current) => ({ ...current, glass: checked }))
                    }
                  />
                </div>
              </Card>

              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-1 flex items-center gap-2">
                  <ImageIcon className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Immagini dell'app")}
                  </span>
                </div>
                <p className="mb-4 text-[11px] leading-relaxed text-faint">
                  {t(
                    "Le immagini vengono copiate nella cartella dati: puoi spostare o cancellare l'originale. Con uno sfondo attivo la barra laterale diventa traslucida.",
                  )}
                </p>

                <div className="space-y-5">
                  <AppearanceSlot
                    kind="wallpaper"
                    title={t("Sfondo")}
                    hint={t(
                      "Riempie la finestra dietro l'interfaccia. PNG, JPG, WEBP, GIF, BMP o AVIF.",
                    )}
                  />
                  <Separator className="bg-border" />
                  <AppearanceSlot
                    kind="logo"
                    title={t("Logo")}
                    hint={t(
                      "Sostituisce l'icona in alto a sinistra. Meglio un PNG quadrato.",
                    )}
                  />
                </div>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="data">
            <div className="flex flex-col gap-3">
              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <HardDrive className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Archiviazione")}
                  </span>
                </div>

                <Field
                  label={t("Cartella dati")}
                  hint={t("Log, impostazioni e bundle del plugin.")}
                >
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={snap.dataDir}
                      className="h-[34px] border-border bg-surface-2 font-mono text-[11.5px] text-muted-foreground"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-[34px] shrink-0 gap-1.5 border-border bg-surface-2 text-[12px]"
                      onClick={() => void act("open_data_dir")}
                    >
                      <FolderOpen className="size-[13px]" /> {t("Apri")}
                    </Button>
                  </div>
                </Field>

                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                    onClick={() => void act("clear_covers")}
                  >
                    <ImageIcon className="size-[13px]" /> {t("Ricarica copertine")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                    onClick={() => void act("export_logs")}
                  >
                    <Terminal className="size-[13px]" /> {t("Esporta log")}
                  </Button>
                </div>
              </Card>

              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <Server className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("API locale")}
                  </span>
                  <span
                    className={
                      snap.apiOnline
                        ? "text-[11px] text-ok"
                        : "text-[11px] text-faint"
                    }
                  >
                    {snap.apiOnline ? t("in ascolto") : t("non raggiungibile")}
                  </span>
                </div>

                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={`http://127.0.0.1:${snap.port}`}
                    className="h-[34px] border-border bg-surface-2 font-mono text-[11.5px] text-muted-foreground"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-[34px] shrink-0 gap-1.5 border-border bg-surface-2 text-[12px]"
                    onClick={async () => {
                      const ok = await act("copy_api");
                      if (ok) {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1600);
                      }
                    }}
                  >
                    {copied ? (
                      <Check className="size-[13px] text-ok" />
                    ) : (
                      <Copy className="size-[13px]" />
                    )}
                    {copied ? t("Copiato") : t("Copia")}
                  </Button>
                </div>
                <p className="mt-2 text-[11px] text-faint">
                  {t(
                    "L'endpoint resta su 127.0.0.1 e risponde solo a questa macchina.",
                  )}
                </p>
              </Card>

              <Card className="gap-0 border-border/90 bg-card p-4 shadow-none">
                <div className="mb-3 flex items-center gap-2">
                  <RefreshCw className="size-[14px] text-faint" />
                  <span className="text-[12.5px] font-semibold text-foreground">
                    {t("Aggiornamenti")}
                  </span>
                  <span className="text-[11px] text-faint">v{snap.version}</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                    disabled={updating}
                    onClick={() => void checkAppUpdate()}
                  >
                    <RefreshCw className="size-[13px]" />
                    {t("Cerca aggiornamenti")}
                  </Button>
                  {updateVersion ? (
                    <Button
                      size="sm"
                      className="h-8 gap-1.5 text-[12px]"
                      disabled={updating}
                      onClick={() => void installAppUpdate()}
                    >
                      <Download className="size-[13px]" />
                      {updating
                        ? t("Installazione…")
                        : t("Installa v") + updateVersion}
                    </Button>
                  ) : null}
                </div>

                <p className="mt-2 text-[11px] text-faint">
                  {t(
                    "Il pacchetto è firmato e si installa senza wizard, poi l'app si riavvia.",
                  )}
                </p>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
