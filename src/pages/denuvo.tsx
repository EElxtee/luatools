import {
  AlertTriangle,
  ChevronDown,
  Download,
  Fingerprint,
  Gamepad2,
  Globe,
  LogIn,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { ToneBadge } from "@/components/tone-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useApp } from "@/lib/app-context";
import {
  coverUrl,
  denuvoApplyFix,
  denuvoManifest,
  denuvoRevert,
  denuvoScan,
  denuvoThumbUrl,
  luatoolsLogin,
  type DenuvoFix,
  type DenuvoGame,
  type DenuvoScan,
} from "@/lib/api";
import { count, localize } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Busy = { appid: number; fixId: string; kind: "manifest" | "apply" | "revert" } | null;
type Tab = "denuvo" | "online";
type Entry = { game: DenuvoGame; fixes: DenuvoFix[] };
type Row = Entry & { tab: Tab };

const CATALOG_PAGE = 48;

function isOnlineFix(fix: DenuvoFix) {
  return fix.tags.some((tag) => tag.slug.toLowerCase() === "online-fix");
}

function isOnlineListing(game: DenuvoGame) {
  return game.tags.some((tag) => tag.slug.toLowerCase() === "online-fix");
}

function hasOtherListingTag(game: DenuvoGame) {
  return game.tags.some((tag) => tag.slug.toLowerCase() !== "online-fix");
}

function rowsFor(games: DenuvoGame[], tab: Tab): Entry[] {
  const out: Entry[] = [];
  for (const game of games) {
    if (game.inLibrary) {
      const fixes = game.fixes.filter((fix) =>
        tab === "online" ? isOnlineFix(fix) : !isOnlineFix(fix),
      );
      if (fixes.length > 0 || (game.error && tab === "denuvo")) {
        out.push({ game, fixes });
      }
      continue;
    }
    const online = isOnlineListing(game);
    const denuvo = hasOtherListingTag(game) || game.tags.length === 0;
    const belongs = tab === "online" ? online : denuvo;
    if (belongs) out.push({ game, fixes: [] });
  }
  return out;
}

function TagPill({ name, color }: { name: string; color: string }) {
  const tint = /^#[0-9a-f]{3,8}$/i.test(color) ? color : "";
  return (
    <span
      className="inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2.5 text-[10.5px] font-medium whitespace-nowrap"
      style={
        tint
          ? {
              borderColor: `color-mix(in oklab, ${tint} 30%, transparent)`,
              backgroundColor: `color-mix(in oklab, ${tint} 12%, transparent)`,
              color: `color-mix(in oklab, ${tint} 76%, white)`,
            }
          : {
              borderColor: "var(--border)",
              backgroundColor: "var(--surface-2)",
              color: "var(--muted-foreground)",
            }
      }
    >
      <span
        className="size-[6px] shrink-0 rounded-full"
        style={{ backgroundColor: tint || "var(--faint)" }}
      />
      {name}
    </span>
  );
}

function GameThumb({
  game,
  coverVersion,
  localFallback = true,
}: {
  game: DenuvoGame;
  coverVersion: number;
  localFallback?: boolean;
}) {
  // 0 = loopback proxy image, 1 = local cached cover, 2 = icon placeholder.
  const [stage, setStage] = useState(0);
  const proxied = stage === 0 ? denuvoThumbUrl(game.appid) : "";
  const local = !proxied && localFallback && stage <= 1 ? coverUrl(game.appid, coverVersion) : "";
  const src = proxied || local;

  if (!src) {
    return (
      <div className="flex size-full items-center justify-center bg-surface-2">
        <Gamepad2 className="size-[18px] text-faint" strokeWidth={1.8} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setStage((value) => (value === 0 && localFallback ? 1 : 2))}
      className="size-full object-cover"
    />
  );
}

function FixRow({
  game,
  fix,
  busy,
  onAction,
}: {
  game: DenuvoGame;
  fix: DenuvoFix;
  busy: Busy;
  onAction: (kind: "manifest" | "apply" | "revert", game: DenuvoGame, fix: DenuvoFix) => void;
}) {
  const { t } = useApp();
  const [showDescription, setShowDescription] = useState(false);
  const working = busy?.appid === game.appid && busy.fixId === fix.id;
  const pending = (kind: "manifest" | "apply" | "revert") =>
    working && busy?.kind === kind;

  return (
    <div
      data-applied={fix.applied ? "true" : undefined}
      className="fix-block flex flex-col gap-2.5 rounded-md px-3.5 py-3 transition-colors"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-foreground">
          {fix.title || fix.id}
        </span>
        {fix.applied ? <ToneBadge label={t("Applicato")} tone={1} dot /> : null}
        {fix.hasManifest ? <ToneBadge label={t("Manifest")} tone={4} /> : null}
        {fix.hasFix ? <ToneBadge label={t("Fix file")} tone={4} /> : null}
        {fix.tags.map((tag) => (
          <TagPill key={tag.slug || tag.name} name={tag.name} color={tag.color} />
        ))}
        {fix.createdAt ? (
          <span className="ml-auto font-mono text-[10.5px] text-faint">
            {fix.createdAt.slice(0, 10)}
          </span>
        ) : null}
      </div>

      {fix.description ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showDescription}
            onClick={() => setShowDescription((value) => !value)}
            className="flex w-fit items-center gap-1.5 rounded-sm text-[12px] font-medium text-primary transition-colors hover:text-primary/80"
          >
            <ChevronDown
              className={cn(
                "size-[14px] transition-transform duration-150",
                showDescription && "rotate-180",
              )}
            />
            {showDescription ? t("Nascondi descrizione") : t("Mostra descrizione")}
          </button>
          {showDescription ? (
            <p className="max-h-[280px] overflow-y-auto rounded-md border border-border bg-background/60 px-3 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-line text-muted-foreground select-text">
              {fix.description}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {fix.hasManifest ? (
          <Button
            variant="outline"
            size="sm"
            disabled={working}
            className="h-8 gap-1.5 px-2.5 text-[12px]"
            onClick={() => onAction("manifest", game, fix)}
          >
            <Download className="size-[13px]" />
            {pending("manifest") ? t("Scaricamento...") : t("Scarica manifest")}
          </Button>
        ) : null}

        {fix.hasFix ? (
          <Button
            size="sm"
            variant={fix.applied ? "outline" : "default"}
            disabled={working || (!fix.applied && !game.installed)}
            className="h-8 gap-1.5 px-2.5 text-[12px]"
            onClick={() => onAction("apply", game, fix)}
          >
            <Wrench className="size-[13px]" />
            {pending("apply")
              ? t("Applicazione...")
              : fix.applied
                ? t("Riapplica fix")
                : t("Applica fix")}
          </Button>
        ) : null}

        {fix.applied ? (
          <Button
            variant="outline"
            size="sm"
            disabled={working}
            className="h-8 gap-1.5 border-err/35 bg-err/5 px-2.5 text-[12px] text-err hover:border-err/50 hover:bg-err/10 hover:text-err"
            onClick={() => onAction("revert", game, fix)}
          >
            <RotateCcw className="size-[13px]" />
            {pending("revert") ? t("Ripristino...") : t("Ripristina fix")}
          </Button>
        ) : null}

        {fix.manifestFilename ? (
          <span className="ml-auto truncate font-mono text-[10.5px] text-faint">
            {fix.manifestFilename}
          </span>
        ) : null}
      </div>

      {!game.installed && fix.hasFix && !fix.applied ? (
        <p className="text-[11.5px] text-warn">
          {t("Installa il gioco da Steam per applicare il fix.")}
        </p>
      ) : null}
    </div>
  );
}

/** Active card: the game is in the local library, so its fixes can be used. */
function LibraryGameBlock({
  entry,
  busy,
  onAction,
  coverVersion,
}: {
  entry: Entry;
  busy: Busy;
  onAction: (kind: "manifest" | "apply" | "revert", game: DenuvoGame, fix: DenuvoFix) => void;
  coverVersion: number;
}) {
  const { game, fixes } = entry;
  const { t, lang } = useApp();

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div className="flex items-center gap-4 px-4 py-3.5">
        <div className="h-[63px] w-[112px] shrink-0 overflow-hidden rounded-md border border-border bg-surface-2">
          <GameThumb game={game} coverVersion={coverVersion} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-foreground">
              {game.title}
            </span>
            <span className="font-mono text-[11px] text-faint">{game.appid}</span>
            {game.installed ? (
              <ToneBadge label={t("Installato")} tone={1} dot />
            ) : (
              <ToneBadge label={t("Non installato")} tone={2} />
            )}
            {game.hasLua ? <ToneBadge label={t("Lua attiva")} tone={4} /> : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {game.tags.map((tag) => (
              <TagPill key={tag.slug || tag.name} name={tag.name} color={tag.color} />
            ))}
            <span className="text-[11px] text-faint">
              {count(lang, fixes.length, "fix", "fix", "fix", "fix")}
            </span>
          </div>
          {game.installDir ? (
            <div className="mt-1.5 truncate font-mono text-[10.5px] text-faint">
              {game.installDir}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 border-t border-border bg-background/40 p-3.5">
        {game.error ? (
          <div className="flex items-center gap-1.5 text-[12px] text-err">
            <AlertTriangle className="size-[13px] shrink-0" />
            {localize(lang, game.error)}
          </div>
        ) : null}
        {fixes.length === 0 && !game.error ? (
          <div className="text-[12px] text-faint">{t("Nessun fix disponibile.")}</div>
        ) : (
          fixes.map((fix) => (
            <FixRow key={fix.id} game={game} fix={fix} busy={busy} onAction={onAction} />
          ))
        )}
      </div>
    </Card>
  );
}

/** Dimmed catalogue card: not in the local library, so nothing here reacts. */
function DimGameBlock({
  game,
  coverVersion,
}: {
  game: DenuvoGame;
  coverVersion: number;
}) {
  const { t } = useApp();
  return (
    <div
      aria-disabled="true"
      className="pointer-events-none flex select-none items-center gap-2.5 rounded-md border border-border/60 bg-card/40 p-2 opacity-50 saturate-0"
    >
      <div className="h-[42px] w-[72px] shrink-0 overflow-hidden rounded-[4px] border border-border bg-surface-2">
        <GameThumb game={game} coverVersion={coverVersion} localFallback={false} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-medium text-muted-foreground">
          {game.title || game.appid}
        </div>
        <div className="mt-0.5 truncate font-mono text-[10px] text-faint">
          {game.appid}
          {game.fixCount > 0 ? ` · ${game.fixCount} fix` : ""}
        </div>
        <div className="mt-0.5 truncate text-[10px] text-faint">
          {t("Fuori libreria")}
        </div>
      </div>
    </div>
  );
}

function ScanSkeleton() {
  return (
    <div className="flex flex-col gap-2.5">
      {Array.from({ length: 3 }).map((_, index) => (
        <Card key={index} className="gap-0 overflow-hidden p-0">
          <div className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="h-[63px] w-[112px] rounded-md bg-surface-2" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-52 rounded bg-surface-2" />
              <Skeleton className="h-3 w-36 rounded bg-surface-2" />
            </div>
          </div>
          <div className="border-t border-border p-3.5">
            <Skeleton className="h-24 w-full rounded-md bg-surface-2" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function DenuvoPage() {
  const { snap, t, lang, toast, reload } = useApp();
  const [scan, setScan] = useState<DenuvoScan | null>(null);
  const [tab, setTab] = useState<Tab>("denuvo");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(CATALOG_PAGE);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await denuvoScan();
      if (request.current === id) setScan(result);
    } catch (error) {
      if (request.current === id) {
        setScan({ loggedIn: false, totalListings: 0, games: [], error: String(error) });
      }
    } finally {
      if (request.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      request.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    setLimit(CATALOG_PAGE);
  }, [tab, query]);

  async function signIn() {
    setSigningIn(true);
    try {
      await luatoolsLogin();
      toast(t("lua.tools collegato"), 1);
      await reload();
      await refresh();
    } catch (error) {
      toast(String(error), 3);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleAction(
    kind: "manifest" | "apply" | "revert",
    game: DenuvoGame,
    fix: DenuvoFix,
  ) {
    setBusy({ appid: game.appid, fixId: fix.id, kind });
    try {
      const result =
        kind === "manifest"
          ? await denuvoManifest(game.appid, fix.id)
          : kind === "apply"
            ? await denuvoApplyFix(game.appid, fix.id)
            : await denuvoRevert(game.appid, fix.id);
      if (result.message) {
        toast(localize(lang, result.message), result.ok ? 1 : 3);
      }
      await reload();
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const loggedIn = !snap.settings.luatoolsCookie.trim() ? scan?.loggedIn ?? false : true;
  const games = scan?.games ?? [];

  const denuvoRows = useMemo<Row[]>(
    () => rowsFor(games, "denuvo").map((entry) => ({ ...entry, tab: "denuvo" })),
    [games],
  );
  const onlineRows = useMemo<Row[]>(
    () => rowsFor(games, "online").map((entry) => ({ ...entry, tab: "online" })),
    [games],
  );

  const activeRows = tab === "online" ? onlineRows : denuvoRows;
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? activeRows.filter(
        ({ game }) =>
          game.title.toLowerCase().includes(needle) ||
          String(game.appid).includes(needle),
      )
    : activeRows;
  const libraryRows = filtered.filter((row) => row.game.inLibrary);
  const catalogRows = filtered.filter((row) => !row.game.inLibrary);
  const visibleCatalog = catalogRows.slice(0, limit);

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 pt-5 pb-8">
        <PageHeader
          eyebrow={t("Fix")}
          title={t("Fix")}
          subtitle={t(
            "Scegli un gioco della tua libreria per scaricare e applicare i fix. Gli altri giochi del catalogo sono in grigio e non si possono aprire.",
          )}
          actions={
            <>
              {!loggedIn ? (
                <Button
                  size="sm"
                  disabled={signingIn}
                  className="h-8 gap-1.5 text-[12px]"
                  onClick={() => void signIn()}
                >
                  <LogIn className="size-[13px]" />
                  {signingIn ? t("Accesso...") : t("Accedi a lua.tools")}
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                className="h-8 gap-1.5 px-2.5 text-[12px]"
                onClick={() => void refresh()}
              >
                <RefreshCw className={cn("size-[13px]", loading && "animate-spin")} />
                {t("Aggiorna")}
              </Button>
            </>
          }
        />

        {scan?.error ? (
          <Card className="flex-row items-center gap-2.5 border-err/30 bg-err/[0.06] px-4 py-3">
            <AlertTriangle className="size-[15px] shrink-0 text-err" />
            <div className="min-w-0 flex-1 text-[12px] text-err">
              {localize(lang, scan.error)}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-7 border-err/30 bg-transparent px-2 text-[11.5px] text-err"
              onClick={() => void refresh()}
            >
              {t("Riprova")}
            </Button>
          </Card>
        ) : null}

        {!loggedIn && scan && !scan.error ? (
          <Card className="flex-row items-center gap-2.5 border-primary/25 bg-primary/[0.05] px-4 py-3">
            <ShieldCheck className="size-[15px] shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-[12px] text-muted-foreground">
              {t("Accedi con Discord per scaricare manifest e fix Denuvo da lua.tools.")}
            </div>
          </Card>
        ) : null}

        <div className="panel flex flex-wrap items-center gap-2 p-2">
          <div className="cat-tabs">
            {(["denuvo", "online"] as const).map((key) => {
              const active = tab === key;
              const countFor = key === "denuvo" ? denuvoRows.length : onlineRows.length;
              const Icon = key === "denuvo" ? Fingerprint : Globe;
              return (
                <button
                  key={key}
                  type="button"
                  data-active={active ? "true" : undefined}
                  onClick={() => setTab(key)}
                  className="cat-tab"
                >
                  <Icon className="size-[14px]" strokeWidth={1.9} />
                  {key === "denuvo" ? t("Denuvo") : t("Online")}
                  <span className="cat-tab-badge">{countFor}</span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-[14px] -translate-y-1/2 text-faint" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Cerca per titolo o AppID")}
              className="h-9 pl-9 text-[12.5px] placeholder:text-faint"
            />
          </div>
        </div>

        {loading && !scan ? (
          <ScanSkeleton />
        ) : filtered.length === 0 ? (
          <Card className="h-[280px] gap-0 overflow-hidden p-0">
            <EmptyState
              icon={query.trim() ? Search : Fingerprint}
              title={
                query.trim()
                  ? t("Nessun gioco trovato")
                  : tab === "online"
                    ? t("Nessun gioco con fix Online in libreria")
                    : t("Nessun gioco con fix Denuvo in libreria")
              }
              body={
                query.trim()
                  ? t("Prova con un altro titolo o un AppID.")
                  : tab === "online"
                    ? t("Qui trovi i giochi della libreria coperti dal fix Online di lua.tools.")
                    : t("Nessun gioco del catalogo in questa categoria.")
              }
              action={query.trim() ? t("Azzera ricerca") : undefined}
              onAction={query.trim() ? () => setQuery("") : undefined}
            />
          </Card>
        ) : (
          <div className="flex flex-col gap-7">
            {libraryRows.length > 0 ? (
              <section className="flex flex-col gap-3">
                <SectionHeading
                  title={t("Nella tua libreria")}
                  hint={count(
                    lang,
                    libraryRows.length,
                    "gioco attivo",
                    "giochi attivi",
                    "active game",
                    "active games",
                  )}
                />
                <div className="stagger flex flex-col gap-3">
                  {libraryRows.map((entry) => (
                    <LibraryGameBlock
                      key={entry.game.appid}
                      entry={entry}
                      busy={busy}
                      onAction={(kind, g, f) => void handleAction(kind, g, f)}
                      coverVersion={snap.coverVersion}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {catalogRows.length > 0 ? (
              <section className="flex flex-col gap-3">
                <SectionHeading
                  title={t("Catalogo lua.tools")}
                  hint={t("Grigio: non in libreria, non cliccabile")}
                />
                <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
                  {visibleCatalog.map(({ game }) => (
                    <DimGameBlock
                      key={game.appid}
                      game={game}
                      coverVersion={snap.coverVersion}
                    />
                  ))}
                </div>
                {catalogRows.length > limit ? (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-3 text-[12px]"
                      onClick={() => setLimit((current) => current + CATALOG_PAGE)}
                    >
                      {t("Mostra altri")} ({catalogRows.length - limit})
                    </Button>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
