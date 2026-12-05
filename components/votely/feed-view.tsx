"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Clock3, Compass, Flame, Plus, RefreshCw, Sparkles, TrendingUp, Users, ChevronDown, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PollCard } from "@/components/votely/poll-card";
import { useNav } from "@/lib/votely/nav";
import { useVotely } from "@/lib/votely/store";
import { CATEGORIES, type Category, type PollView } from "@/lib/votely/types";
import { cn } from "@/lib/utils";

type FeedMode = "sponsored" | "trending" | "latest" | "ended";
type CategoryFilter = Category | "All";
const PAGE_SIZE = 5;
const PULL_THRESHOLD = 56;

export function FeedView() {
  const { polls, rankVersion, refresh } = useVotely();
  const { setTab, openPoll } = useNav();
  const [mode, setMode] = useState<FeedMode>("sponsored");
  const [filter, setFilter] = useState<CategoryFilter>("All");
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const touchStart = useRef<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const activePolls = useMemo(
    () => polls.filter((poll) => poll.endsAt > now),
    [polls, now],
  );
  const endedPolls = useMemo(
    () => polls.filter((poll) => poll.endsAt <= now),
    [polls, now],
  );

  const feedPolls = useMemo(() => {
    if (mode === "sponsored") {
      return [...activePolls]
        .filter((poll) => poll.boost > 0)
        .sort((a, b) => b.boost - a.boost || b.createdAt - a.createdAt);
    }
    if (mode === "trending") {
      return [...activePolls]
        .sort((a, b) => b.total - a.total || b.createdAt - a.createdAt)
        .slice(0, 20);
    }
    if (mode === "latest") {
      return [...activePolls].sort((a, b) => b.createdAt - a.createdAt);
    }
    return [...endedPolls]
      .sort((a, b) => b.total - a.total || b.endsAt - a.endsAt || b.createdAt - a.createdAt);
  }, [activePolls, endedPolls, mode, rankVersion]);

  const filtered = useMemo(
    () => feedPolls.filter((poll) => filter === "All" || poll.category === filter),
    [feedPolls, filter],
  );
  const shown = filtered.slice(0, visible);
  const hasMore = visible < filtered.length;
  const trendingPreview = useMemo(
    () => [...activePolls].sort((a, b) => b.total - a.total || b.createdAt - a.createdAt).slice(0, 3),
    [activePolls],
  );

  const feedCopy: Record<FeedMode, { eyebrow: string; title: string; description: string }> = {
    sponsored: {
      eyebrow: "PAID VISIBILITY",
      title: "Sponsored polls",
      description: "Polls with the highest community-funded Boost appear first.",
    },
    trending: {
      eyebrow: "COMMUNITY FAVORITES",
      title: "Trending polls",
      description: "The 20 active polls with the most votes from the community.",
    },
    latest: {
      eyebrow: "FRESH PERSPECTIVES",
      title: "Latest polls",
      description: "The newest active questions from across the Votely community.",
    },
    ended: {
      eyebrow: "POLL ARCHIVE",
      title: "Ended polls",
      description: "Explore completed polls and their final results.",
    },
  };

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) setVisible((current) => current + PAGE_SIZE);
    }, { rootMargin: "320px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visible]);

  async function runRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setPull(PULL_THRESHOLD);
    try {
      await refresh();
      setVisible(PAGE_SIZE);
    } finally {
      setRefreshing(false);
      setPull(0);
    }
  }

  function onTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    touchStart.current = window.scrollY <= 0 ? event.touches[0]?.clientY ?? null : null;
  }
  function onTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    if (touchStart.current === null || refreshing) return;
    const distance = (event.touches[0]?.clientY ?? touchStart.current) - touchStart.current;
    setPull(distance > 0 ? Math.min(distance * 0.5, 80) : 0);
  }
  function onTouchEnd() {
    const shouldRefresh = pull >= PULL_THRESHOLD && !refreshing;
    touchStart.current = null;
    if (shouldRefresh) void runRefresh();
    else if (!refreshing) setPull(0);
  }
  function changeMode(next: FeedMode) { setMode(next); setVisible(PAGE_SIZE); }
  function changeFilter(next: CategoryFilter) { setFilter(next); setVisible(PAGE_SIZE); }

  return (
    <div className="mx-auto w-full max-w-6xl" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <div className="flex items-center justify-center overflow-hidden text-xs text-muted-foreground transition-[height] duration-200"
        style={{ height: pull }} aria-hidden={pull === 0}>
        <RefreshCw className={cn("mr-2 size-4", refreshing && "animate-spin")} />
        {refreshing ? "Refreshing polls…" : "Release to refresh"}
      </div>

      <section className="relative mb-5 w-full overflow-hidden rounded-2xl border bg-gradient-to-r from-card via-card to-primary/10 px-4 py-4 shadow-sm sm:rounded-3xl sm:px-6 sm:py-5">
        <div className="pointer-events-none absolute -right-12 -top-20 size-56 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-1/3 size-44 rounded-full bg-sky-400/10 blur-3xl" />
        <div className="relative grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border bg-background/80 px-2.5 py-1 text-[10px] font-bold tracking-[0.12em] text-primary">
              <Sparkles className="size-3" aria-hidden="true" /> A WORLD OF PERSPECTIVES
            </div>
            <h1 className="max-w-2xl font-heading text-2xl font-extrabold leading-tight tracking-tight text-balance sm:text-3xl">
              Every opinion adds a new perspective.
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Ask a question, share your point of view, and discover what the community thinks.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><Users className="size-3" /> Community-powered</span>
              <span className="inline-flex items-center gap-1.5"><Compass className="size-3" /> Global conversations</span>
              <span className="inline-flex items-center gap-1.5"><TrendingUp className="size-3" /> Your voice matters</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center">
            <div className="hidden min-w-36 rounded-2xl border border-primary/15 bg-background/65 px-4 py-3 text-right shadow-sm sm:block">
              <div className="font-heading text-lg font-black tracking-tight text-primary">VOTELY</div>
              <div className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Your voice matters</div>
            </div>
            <Button onClick={() => setTab("create")} className="h-10 shrink-0 gap-2 rounded-full px-4 text-xs sm:h-11 sm:px-5 sm:text-sm">
              <Plus className="size-4" aria-hidden="true" /> Create a poll
            </Button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-8">
        <section className="min-w-0">
          <section aria-labelledby="community-feed-heading">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">{feedCopy[mode].eyebrow}</p>
                <h2 id="community-feed-heading" className="font-heading text-xl font-bold tracking-tight sm:text-2xl">{feedCopy[mode].title}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{feedCopy[mode].description}</p>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => void runRefresh()}
                disabled={refreshing} aria-label="Refresh the feed" className="shrink-0 rounded-full">
                <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
              </Button>
            </div>

            <div className="mb-4 grid grid-cols-4 gap-1 rounded-xl border bg-muted/60 p-1" role="tablist" aria-label="Poll feed">
              {([
                ["sponsored", "Sponsored", Sparkles],
                ["latest", "Latest", Compass],
                ["trending", "Trending", Flame],
                ["ended", "Ended", Clock3],
              ] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => changeMode(id)}
                  className={cn("flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-xs font-semibold transition-colors sm:gap-2 sm:px-3 sm:text-sm",
                    mode === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>

            <div className="relative mb-4">
              <Button type="button" variant="outline" onClick={() => setCategoriesOpen((open) => !open)}
                aria-expanded={categoriesOpen} aria-controls="poll-category-options"
                className="h-9 gap-2 rounded-full px-3.5 text-xs font-semibold">
                <LayoutGrid className="size-3.5" aria-hidden="true" />
                Categories
                {filter !== "All" && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">{filter}</span>}
                <ChevronDown className={cn("size-3.5 transition-transform", categoriesOpen && "rotate-180")} />
              </Button>
              {categoriesOpen && (
                <div id="poll-category-options" className="absolute left-0 top-full z-30 mt-2 grid w-full max-w-md grid-cols-2 gap-2 rounded-xl border bg-popover p-3 shadow-lg sm:grid-cols-3" role="group" aria-label="Poll categories">
                  {(["All", ...CATEGORIES] as CategoryFilter[]).map((category) => (
                    <button key={category} type="button" onClick={() => { changeFilter(category); setCategoriesOpen(false); }}
                      aria-pressed={filter === category}
                      className={cn("rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors",
                        filter === category ? "border-primary bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground")}>
                      {category}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4">
              {shown.map((poll) => <PollCard key={poll.id} poll={poll} />)}
              {shown.length === 0 && (
                <div className="rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
                  <Compass className="mx-auto size-8 text-muted-foreground/60" />
                  <h3 className="mt-3 font-semibold">{mode === "ended" ? "No ended polls yet" : mode === "sponsored" ? "No sponsored polls yet" : "No polls here yet"}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{mode === "ended" ? "Completed polls will appear here when their closing time has passed." : mode === "sponsored" ? "Boosted polls will appear here, ranked by their total Boost." : "Try another topic or start a conversation."}</p>
                  {mode !== "ended" && <Button onClick={() => setTab("create")} variant="outline" className="mt-4 rounded-full">Create a poll</Button>}
                </div>
              )}
            </div>
            {hasMore ? (
              <div ref={sentinel} className="flex justify-center py-6" role="status" aria-label="Loading more polls">
                <RefreshCw className="size-4 animate-spin text-muted-foreground" />
              </div>
            ) : shown.length > 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">You&apos;re all caught up.</p>
            ) : null}
          </section>
        </section>

        <aside className="hidden space-y-4 lg:block">
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-center gap-2 text-primary"><Users className="size-4" />
              <p className="text-[10px] font-bold uppercase tracking-[0.16em]">The Votely community</p></div>
            <h2 className="mt-3 font-heading text-xl font-bold">Curiosity connects us.</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Every poll is a chance to learn something new from someone new.</p>
            <div className="mt-4 flex items-center justify-between border-t pt-4 text-xs text-muted-foreground">
              <span>Polls to explore</span><span className="font-semibold text-foreground">{polls.length.toLocaleString()}</span>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-heading font-bold"><Flame className="size-4 text-orange-500" /> Trending now</h2>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Organic</span>
            </div>
            <div className="space-y-4">
              {trendingPreview.map((poll, index) => (
                <button key={poll.id} type="button" onClick={() => openPoll(poll.id)} className="flex w-full items-start gap-3 text-left">
                  <span className="font-heading text-lg font-bold text-primary/50">0{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-sm font-semibold">{poll.question}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{poll.total.toLocaleString()} votes · {poll.category ?? "General"}</span>
                  </span>
                  <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          </section>



          <footer className="px-2 text-[11px] leading-6 text-muted-foreground">
            <span>About</span><span className="px-2">·</span><span>Community guidelines</span><span className="px-2">·</span><span>Privacy</span>
            <p>© 2026 Votely</p>
          </footer>
        </aside>
      </div>
    </div>
  );
}
