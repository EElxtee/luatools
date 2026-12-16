import { ArrowUpRight, ImageOff, Loader2, Search, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { searchStore, type StoreHit } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { storeLogo, type LogoArt } from "@/lib/steam-logo";
import {
  FEATURED,
  STORE_GAMES,
  capsuleArt,
  heroArt,
  storeLink,
  type StoreGame,
} from "@/lib/store-games";
import { cn } from "@/lib/utils";

const ROTATE_MS = 3000;

/** The transparent title art in the game's own typeface, trimmed and (when the
    ink is dark) flattened to white by `storeLogo`. Plain title if it fails.
    Height follows the trimmed aspect so every wordmark reads at the same
    optical size: wide lockups cap out, stacked ones get the taller box. */
function GameLogo({
  game,
  className,
}: {
  game: StoreGame;
  className?: string;
}) {
  const [logo, setLogo] = useState<LogoArt | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void storeLogo(game.appid).then((art) => {
      if (!alive) return;
      if (art) setLogo(art);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [game.appid]);

  if (failed) {
    return (
      <span
        className={cn(
          "block font-semibold tracking-[-0.02em] text-white",
          className,
        )}
      >
        {game.title}
      </span>
    );
  }

  if (!logo) return <span className={className} aria-hidden="true" />;

  const height = Math.min(92, Math.max(46, 300 / logo.aspect));

  return (
    <img
      src={logo.url}
      alt={game.title}
      draggable={false}
      style={{ height }}
      className={cn("block w-auto max-w-[420px] object-contain object-left", className)}
    />
  );
}

/** A catalogue card needs an appid and a title, nothing else: the capsule art
    and the store link are both derived. Steam search results have no tag. */
type Tile = { appid: number; title: string; tag?: string };

function GameTile({ game }: { game: Tile }) {
  const { act, t } = useApp();
  const [failed, setFailed] = useState(false);

  return (
    <button
      type="button"
      title={game.title}
      onClick={() => void act("open_store", { appid: game.appid })}
      className="group relative block overflow-hidden rounded-lg border border-border/90 bg-surface-2 text-left transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-[0_18px_40px_-28px_rgba(0,0,0,0.9)]"
    >
      <div className="relative aspect-[460/215] w-full">
        {failed ? (
          <div className="flex size-full items-center justify-center bg-[radial-gradient(120%_90%_at_50%_0%,#262a35_0%,#171a20_60%,#12141a_100%)]">
            <ImageOff className="size-[16px] text-faint" />
          </div>
        ) : (
          <img
            src={capsuleArt(game.appid)}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setFailed(true)}
            className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.035]"
          />
        )}

        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,13,0.15)_0%,rgba(9,9,13,0.35)_55%,rgba(9,9,13,0.92)_100%)]" />

        {game.tag ? (
          <span className="absolute top-2 left-2 rounded-full bg-black/45 px-2 py-0.5 text-[9.5px] font-medium text-foreground/75 ring-1 ring-white/10 backdrop-blur-sm">
            {game.tag}
          </span>
        ) : null}

        <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-end gap-3">
          <span className="flex size-[22px] shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/[0.07] text-white/80 opacity-0 backdrop-blur-md transition-opacity duration-200 group-hover:opacity-100">
            <ArrowUpRight className="size-[12px]" />
          </span>
        </div>
      </div>

      <span className="sr-only">{t("Apri su Steam")}</span>
    </button>
  );
}

/** One wide banner per featured game, cross-faded every three seconds. The
    whole banner is the link: clicking it hands the AppID to Steam. */
function Banner() {
  const { act, t, lang } = useApp();
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<number[]>([]);

  useEffect(() => {
    const id = window.setInterval(
      () => setIndex((current) => (current + 1) % FEATURED.length),
      ROTATE_MS,
    );
    return () => window.clearInterval(id);
  }, []);

  const game = FEATURED[index];
  const tag = lang === "en" ? game.tag.en : game.tag.it;
  const tagline =
    (lang === "en" ? game.tagline?.en : game.tagline?.it) ?? "";

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => void act("open_store", { appid: game.appid })}
        className="group relative block w-full overflow-hidden rounded-xl border border-border/90 bg-card text-left shadow-[0_30px_80px_-60px_rgba(0,0,0,0.9)] transition-colors duration-200 hover:border-primary/45"
      >
        <div className="relative aspect-[16/6.4] w-full">
          <div className="absolute inset-0 bg-[radial-gradient(120%_140%_at_15%_0%,#2a2340_0%,#15151d_55%,#101014_100%)]" />

          {FEATURED.map((item, slot) => (
            <div
              key={item.appid}
              aria-hidden={slot !== index}
              className={cn(
                "absolute inset-0 transition-opacity duration-700 ease-out",
                slot === index ? "opacity-100" : "pointer-events-none opacity-0",
              )}
            >
              {failed.includes(item.appid) ? null : (
                <img
                  src={heroArt(item.appid)}
                  alt=""
                  draggable={false}
                  onError={() =>
                    setFailed((current) =>
                      current.includes(item.appid)
                        ? current
                        : [...current, item.appid],
                    )
                  }
                  className={cn(
                    "size-full object-cover object-center",
                    slot === index && "store-art-zoom",
                  )}
                />
              )}
            </div>
          ))}

          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,9,13,0.94)_0%,rgba(9,9,13,0.72)_38%,rgba(9,9,13,0.16)_72%,rgba(9,9,13,0.55)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/70 to-transparent" />

          <div className="absolute inset-y-0 left-0 flex max-w-[560px] flex-col justify-end gap-2.5 p-7">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-bold tracking-[0.14em] text-primary uppercase ring-1 ring-primary/25 backdrop-blur-sm">
                <span className="size-[4px] rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" />
                {t("In evidenza")}
              </span>
              <span className="rounded-full bg-black/40 px-2.5 py-1 text-[10.5px] font-medium text-foreground/70 ring-1 ring-white/10 backdrop-blur-sm">
                {tag}
              </span>
            </div>

            <GameLogo
              game={game}
              className="drop-shadow-[0_6px_24px_rgba(0,0,0,0.75)]"
            />

            <p className="max-w-[460px] text-[12.5px] leading-relaxed text-white/70">
              {tagline}
            </p>

            <span className="mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11.5px] font-semibold text-white/90 backdrop-blur-md transition-colors duration-200 group-hover:border-primary/50 group-hover:bg-primary/20 group-hover:text-white">
              {t("Apri su Steam")}
              <ArrowUpRight className="size-[13px] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </div>

          <div className="absolute top-5 right-5 flex items-center gap-1.5 font-mono text-[10px] text-white/45">
            {failed.includes(game.appid) ? (
              <>
                <ImageOff className="size-[12px]" />
                {t("Non è stato possibile caricare l'immagine")}
              </>
            ) : (
              <>
                {String(index + 1).padStart(2, "0")}
                <span className="text-white/25">/</span>
                {String(FEATURED.length).padStart(2, "0")}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 border-t border-border/70 px-5 py-3">
          {FEATURED.map((item, slot) => (
            <span
              key={item.appid}
              className={cn(
                "h-[3px] flex-1 overflow-hidden rounded-full bg-white/[0.07] transition-colors",
                slot === index && "bg-primary/20",
              )}
            >
              {slot === index ? (
                <span key={index} className="store-dot-fill block h-full bg-primary" />
              ) : null}
            </span>
          ))}
        </div>
      </button>

      <a
        href={storeLink(game.appid)}
        onClick={(event) => {
          event.preventDefault();
          void act("open_store", { appid: game.appid });
        }}
        className="w-fit self-end rounded-sm text-[11px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
      >
        {game.title}
      </a>
    </div>
  );
}

/** Catalogue entries carry a genre tag; they're the instant results while the
    live Steam search is still in flight. */
function catalogueTiles(lang: string): Tile[] {
  return STORE_GAMES.map((game) => ({
    appid: game.appid,
    title: game.title,
    tag: lang === "en" ? game.tag.en : game.tag.it,
  }));
}

export function StorePage() {
  const { t, lang } = useApp();
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<{ term: string; hits: StoreHit[] } | null>(
    null,
  );
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  const needle = query.trim();

  const catalogue = useMemo(() => catalogueTiles(lang), [lang]);

  const matching = useMemo(() => {
    if (!needle) return catalogue;
    const q = needle.toLowerCase();
    return catalogue.filter(
      (game) =>
        game.title.toLowerCase().includes(q) ||
        (game.tag ?? "").toLowerCase().includes(q),
    );
  }, [catalogue, needle]);

  // Debounced: Steam's search is a network call, so it waits for a pause in
  // typing. A stale answer is dropped by comparing the term it carries.
  useEffect(() => {
    if (needle.length < 2) {
      setRemote(null);
      setRemoteFailed(false);
      setLoading(false);
      return;
    }

    let alive = true;
    setLoading(true);
    const id = window.setTimeout(() => {
      searchStore(needle, lang)
        .then((hits) => {
          if (!alive) return;
          setRemote({ term: needle, hits });
          setRemoteFailed(false);
        })
        .catch(() => {
          if (!alive) return;
          setRemote({ term: needle, hits: [] });
          setRemoteFailed(true);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 280);

    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [needle, lang]);

  const live =
    remote && remote.term === needle
      ? remote.hits.map((hit) => ({ appid: hit.appid, title: hit.title }))
      : null;
  const results = live && !remoteFailed ? live : matching;
  const searching = needle.length >= 2 && loading;

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-6 pt-4 pb-6">
        <PageHeader
          eyebrow={t("In evidenza")}
          title={t("Negozio")}
          subtitle={t(
            "Titoli in evidenza, a rotazione. Clicca il banner e Steam apre la pagina del gioco.",
          )}
          actions={
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-[14px] -translate-y-1/2 text-faint" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Cerca qualsiasi gioco su Steam")}
                className="h-8 w-[260px] border-border bg-card pl-8 text-[12px] placeholder:text-faint focus-visible:border-primary/50"
              />
            </div>
          }
        />

        {needle ? null : <Banner />}

        <div className="mt-1 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Store className="size-[13px] text-faint" />
            <span className="text-[10px] font-bold tracking-[0.14em] text-faint uppercase">
              {needle ? t("Risultati") : t("Catalogo")}
            </span>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {searching ? (
              <>
                <Loader2 className="size-[11px] animate-spin" />
                {t("Ricerca in corso")}
              </>
            ) : remoteFailed && needle ? (
              t("Steam non risponde: mostro il catalogo locale")
            ) : (
              t("{n} giochi", { n: results.length })
            )}
          </span>
        </div>

        {results.length === 0 ? (
          <div className="flex h-[180px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/80 bg-card/40">
            <ImageOff className="size-[18px] text-faint" />
            <span className="text-[12.5px] font-medium text-foreground/80">
              {t("Nessun gioco trovato")}
            </span>
            <span className="text-[11.5px] text-faint">
              {t("Prova con un altro titolo o un genere diverso.")}
            </span>
          </div>
        ) : (
          <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {results.map((game) => (
              <GameTile key={game.appid} game={game} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
