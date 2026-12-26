import {
  ExternalLink,
  ImageOff,
  MoreHorizontal,
  Play,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToneBadge } from "@/components/tone-badge";
import { useApp } from "@/lib/app-context";
import { coverUrl, type Game } from "@/lib/api";
import { localize } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function Actions({ game }: { game: Game }) {
  const { act, t } = useApp();
  return (
    <>
      <DropdownMenuLabel className="flex items-center justify-between gap-3 py-1 text-[11px] font-normal text-faint">
        <span className="max-w-[170px] truncate text-muted-foreground">
          {game.title}
        </span>
        <span className="font-mono text-[10.5px]">{game.appid}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        className="gap-2 text-[12.5px]"
        onSelect={() => void act("open_app", { appid: game.appid })}
      >
        <Play className="size-[13px]" /> {t("Avvia il gioco")}
      </DropdownMenuItem>
      <DropdownMenuItem
        className="gap-2 text-[12.5px]"
        onSelect={() => void act("open_store", { appid: game.appid })}
      >
        <ExternalLink className="size-[13px]" /> {t("Pagina store")}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        className="gap-2 text-[12.5px]"
        onSelect={() => void act("remove_app", { appid: game.appid })}
      >
        <Trash2 className="size-[13px]" /> {t("Rimuovi lua")}
      </DropdownMenuItem>
    </>
  );
}

export function Poster({
  game,
  version,
  compact = false,
}: {
  game: Game;
  version: number;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    if (compact) {
      return (
        <div className="flex size-full items-center justify-center bg-surface-3 text-[11px] font-semibold text-faint">
          {game.title.slice(0, 1).toUpperCase()}
        </div>
      );
    }
    return (
      <div className="flex size-full flex-col items-center justify-center gap-2 bg-[linear-gradient(180deg,#15181e_0%,#0d0f13_100%)] px-2.5 text-center">
        <span className="flex size-7 items-center justify-center rounded-md border border-border bg-surface-2">
          <ImageOff className="size-3.5 text-faint" strokeWidth={1.7} />
        </span>
        <span className="line-clamp-3 text-[11px] leading-snug font-medium text-muted-foreground">
          {game.title}
        </span>
        <span className="font-mono text-[9.5px] text-faint">{game.appid}</span>
      </div>
    );
  }

  return (
    <div className="relative size-full overflow-hidden bg-surface-3">
      {/* Steam ships a landscape header for games it never captured a poster
          for; waterfall it over a blurred copy instead of cropping a sliver. */}
      <img
        src={coverUrl(game.appid, version)}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute inset-0 size-full scale-110 object-cover opacity-70 blur-xl"
      />
      <img
        src={coverUrl(game.appid, version)}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="relative size-full object-contain transition-transform duration-300 ease-out group-hover:scale-[1.03]"
      />
    </div>
  );
}

export function GameCard({
  game,
  version,
}: {
  game: Game;
  version: number;
}) {
  const { act, lang, t } = useApp();

  return (
    <DropdownMenu>
      <div className="group relative">
        <button
          type="button"
          onClick={() => void act("open_app", { appid: game.appid })}
          className="block w-full text-left"
        >
          <div
            className={cn(
              "relative aspect-[2/3] overflow-hidden rounded-xl border border-border bg-surface-2",
              "transition-[border-color,box-shadow,transform] duration-200 ease-out",
              "group-hover:-translate-y-0.5 group-hover:border-primary/50 group-hover:shadow-[0_12px_28px_-16px_rgba(0,0,0,0.9)]",
            )}
          >
            <Poster game={game} version={version} />

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/25 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />

            <ToneBadge
              label={localize(lang, game.status)}
              tone={game.tone}
              dot
              className="absolute top-2 left-2 border-white/10 bg-black/70 text-white/90 backdrop-blur-md"
            />
          </div>
        </button>

        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("Azioni")}
            className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full border border-white/10 bg-black/65 text-foreground/85 opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-black/80 hover:text-foreground data-[state=open]:opacity-100"
          >
            <MoreHorizontal className="size-[14px]" />
          </button>
        </DropdownMenuTrigger>

        <div className="mt-2 flex items-start gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] leading-tight font-medium text-foreground/90 transition-colors duration-150 group-hover:text-foreground">
              {game.title}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <ToneBadge
                label={game.category}
                tone={game.tone}
                dot
                className="h-[19px] px-1.5 text-[10px]"
              />
              {game.meta ? (
                <span className="shrink-0 font-mono text-[10px] text-faint">
                  {game.meta}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <DropdownMenuContent align="end" className="w-[196px]">
        <Actions game={game} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function GameRow({
  game,
  version,
}: {
  game: Game;
  version: number;
}) {
  const { act, lang, t } = useApp();

  return (
    <DropdownMenu>
      <div className="group relative flex h-[56px] items-center gap-3 px-3 transition-colors duration-150 hover:bg-surface-2/60">
        <button
          type="button"
          onClick={() => void act("open_app", { appid: game.appid })}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="h-[42px] w-[30px] shrink-0 overflow-hidden rounded-md border border-border bg-surface-2">
            <Poster game={game} version={version} compact />
          </div>

          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium text-foreground/90">
              {game.title}
            </div>
            <div className="mt-0.5 truncate font-mono text-[10.5px] text-faint">
              {game.appid}
              {game.meta ? ` · ${game.meta}` : ""}
            </div>
          </div>

          <span className="hidden w-[110px] shrink-0 md:block">
            <ToneBadge
              label={game.category}
              tone={game.tone}
              dot
              className="h-[19px] px-1.5 text-[10px]"
            />
          </span>

          <ToneBadge
            label={localize(lang, game.status)}
            tone={game.tone}
            dot
          />
        </button>

        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("Azioni")}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-accent hover:text-foreground data-[state=open]:opacity-100"
          >
            <MoreHorizontal className="size-[15px]" />
          </button>
        </DropdownMenuTrigger>
      </div>

      <DropdownMenuContent align="end" className="w-[196px]">
        <Actions game={game} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
