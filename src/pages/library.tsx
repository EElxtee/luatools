import { LayoutGrid, List, Library as LibraryIcon, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AddGameDialog } from "@/components/add-game-dialog";
import { EmptyState } from "@/components/empty-state";
import { GameCard, GameRow } from "@/components/game-card";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useApp } from "@/lib/app-context";
import { count } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SORTS = [
  { value: "name", label: "Nome A-Z" },
  { value: "appid-desc", label: "AppID decrescente" },
  { value: "appid-asc", label: "AppID crescente" },
];

export function LibraryPage() {
  const { snap, t, lang } = useApp();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("name");
  const [grid, setGrid] = useState(true);
  const [adding, setAdding] = useState(false);

  // "Apri correzione" from the + page arrives as a one-shot search for an AppID.
  useEffect(() => {
    if (snap.focus?.page === "library" && snap.focus.search) {
      setQuery(snap.focus.search);
    }
  }, [snap.focus]);

  const games = useMemo(() => {
    const needle = query.trim().toLowerCase();
    // The library is the lua catalogue, not everything Steam owns: a paid game
    // has no lua and a tool is not a game, so neither belongs here.
    const list = snap.apps.filter((game) => {
      if (!game.hasLua) return false;
      if (game.kind && game.kind !== "game") return false;
      if (needle && !game.title.toLowerCase().includes(needle) && !String(game.appid).includes(needle)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sort === "appid-desc") return b.appid - a.appid;
      if (sort === "appid-asc") return a.appid - b.appid;
      return a.title.localeCompare(b.title, lang);
    });
  }, [snap.apps, query, sort, lang]);

  const filtered = query !== "";

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-6 pt-4 pb-6">
        <PageHeader
          eyebrow="Library"
          title={t("Libreria")}
          subtitle={
            snap.apps.length === 0
              ? t("Nessun gioco in libreria")
              : count(lang, games.length, "gioco", "giochi", "game", "games")
          }
          actions={
            <Button
              size="sm"
              className="h-8 gap-1.5 text-[12px] font-semibold"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-[13px]" /> {t("Aggiungi gioco")}
            </Button>
          }
        />

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-[14px] -translate-y-1/2 text-faint" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Cerca per titolo o AppID")}
              className="h-[32px] border-border bg-card pl-8 text-[12px] placeholder:text-faint focus-visible:border-primary/50"
            />
          </div>

          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-[32px] w-[166px] border-border bg-card text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((item) => (
                <SelectItem key={item.value} value={item.value} className="text-[12.5px]">
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="h-[22px] w-px bg-border" />

          <div className="flex h-[32px] items-center gap-0.5 rounded-md border border-border bg-card p-0.5">
            {[
              { id: true, icon: LayoutGrid, label: "Griglia" },
              { id: false, icon: List, label: "Elenco" },
            ].map((option) => (
              <button
                key={String(option.id)}
                type="button"
                aria-label={t(option.label)}
                onClick={() => setGrid(option.id)}
                className={cn(
                  "flex size-[26px] items-center justify-center rounded-[5px] transition-colors duration-150",
                  grid === option.id
                    ? "bg-surface-3 text-foreground"
                    : "text-faint hover:text-muted-foreground",
                )}
              >
                <option.icon className="size-[14px]" strokeWidth={1.9} />
              </button>
            ))}
          </div>
        </div>

        {snap.version === "" ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-3.5 gap-y-5">
            {Array.from({ length: 10 }).map((_, index) => (
              <div key={index} className="flex flex-col gap-2">
                <Skeleton className="aspect-[2/3] w-full rounded-[10px] bg-surface-2" />
                <Skeleton className="h-3 w-3/4 rounded bg-surface-2" />
                <Skeleton className="h-2.5 w-2/5 rounded bg-surface-2" />
              </div>
            ))}
          </div>
        ) : games.length === 0 ? (
          <Card className="h-[320px] gap-0 overflow-hidden border-border/90 bg-card p-0 shadow-none">
            {!filtered ? (
              <EmptyState
                icon={LibraryIcon}
                title={t("Nessun gioco con lua")}
                body={t("Aggiungi un gioco con il suo AppID: comparirà qui con la sua lua.")}
                action={t("Aggiungi gioco")}
                onAction={() => setAdding(true)}
              />
            ) : (
              <EmptyState
                icon={Search}
                title={t("Nessun risultato")}
                body={t("Nessun gioco corrisponde alla ricerca.")}
                action={t("Azzera ricerca")}
                onAction={() => setQuery("")}
              />
            )}
          </Card>
        ) : grid ? (
          <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-x-3.5 gap-y-5">
            {games.map((game) => (
              <GameCard key={game.appid} game={game} version={snap.coverVersion} />
            ))}
          </div>
        ) : (
          <Card className="stagger gap-0 border-border/90 bg-card p-1 shadow-none">
            {games.map((game) => (
              <GameRow key={game.appid} game={game} version={snap.coverVersion} />
            ))}
          </Card>
        )}
      </div>

      <AddGameDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
