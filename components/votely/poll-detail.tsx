"use client";

import { ArrowLeft, CalendarClock, Coins, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CommentThread } from "@/components/votely/comment-thread";
import { PollOptions } from "@/components/votely/poll-options";
import { UserLink } from "@/components/votely/user";
import { pluralize, timeAgo } from "@/lib/votely/format";
import { useNav } from "@/lib/votely/nav";
import { useVotely } from "@/lib/votely/store";
import { useState } from "react";

export function BackBar({ label }: { label: string }) {
  const { back } = useNav();
  return (
    <div className="flex items-center gap-2 pb-3">
      <Button variant="ghost" size="icon" onClick={back} aria-label="Go back">
        <ArrowLeft className="size-5" />
      </Button>
      <span className="font-heading text-lg font-bold">{label}</span>
    </div>
  );
}

export function PollDetail({ pollId }: { pollId: string }) {
  const { pollsById, me, boostPoll, addPollOption, extendPoll, vt } = useVotely();
  const [extensionDays, setExtensionDays] = useState(1);
  const [boostAmount, setBoostAmount] = useState("1");
  const parsedBoostAmount = Number(boostAmount);
  const validBoostAmount = Number.isSafeInteger(parsedBoostAmount) && parsedBoostAmount > 0 && parsedBoostAmount <= vt;
  const [boosting, setBoosting] = useState(false);
  const [newOption, setNewOption] = useState("");
  const [addingOption, setAddingOption] = useState(false);
  const poll = pollsById.get(pollId);

  if (!poll) {
    return (
      <div>
        <BackBar label="Poll" />
        <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          This poll is no longer available.
        </p>
      </div>
    );
  }

  const isClosed = poll.endsAt <= Date.now();
  const isOwn = poll.authorName === me;
  const votedOption = poll.options.find((o) => o.id === poll.myVote);

  function handleExtend() {
    const result = extendPoll(pollId, extensionDays);
    if (!result.ok && result.reason !== "Not enough VT.") toast.error(result.reason);
  }

  async function handleAddOption() {
    if (addingOption) return;
    setAddingOption(true);
    try {
      const result = await addPollOption(pollId, newOption);
      if (!result.ok) toast.error(result.reason);
      else setNewOption("");
    } finally {
      setAddingOption(false);
    }
  }

  async function handleBoost() {
    if (boosting) return;
    setBoosting(true);
    try {
      const result = await boostPoll(pollId, parsedBoostAmount);
      if (!result.ok) toast.error(result.reason);
    } finally {
      setBoosting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BackBar label="Poll" />

      <article className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm">
        <header className="flex items-center justify-between gap-2">
          <UserLink name={poll.authorName} />
          <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            {poll.boost > 0 && (
              <Badge variant="secondary" className="gap-1 bg-accent text-accent-foreground">
                <Rocket className="size-3" aria-hidden="true" />
                Boost {poll.boost}
              </Badge>
            )}
            {isClosed ? <Badge variant="secondary">Closed</Badge> : <Badge variant="outline">{poll.daysRemaining <= 1 ? "Ends today" : `${poll.daysRemaining} days left`}</Badge>}
            <time dateTime={new Date(poll.createdAt).toISOString()}>{timeAgo(poll.createdAt)}</time>
          </div>
        </header>

        {poll.coverImage && (
          <img
            src={poll.coverImage}
            alt="Poll cover"
            className="block h-auto w-full rounded-xl border object-contain"
          />
        )}
        {poll.youtubeUrl && <div className="overflow-hidden rounded-xl border bg-muted"><div className="aspect-video">
          <iframe src={poll.youtubeUrl} title="Related YouTube video" className="h-full w-full" loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen />
        </div></div>}
        <div className="flex flex-col gap-1.5">
          {poll.category && (
            <span className="text-xs font-medium uppercase tracking-wide text-primary">
              {poll.category}
            </span>
          )}
          <h1 className="font-heading text-xl font-bold leading-snug text-balance">{poll.question}</h1>
        </div>

        {poll.galleryImages && poll.galleryImages.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Poll image gallery">
            {poll.galleryImages.slice(0, 4).map((image, index) => <img key={`${poll.id}-detail-${index}`} src={image} alt={`Poll gallery ${index + 1}`} className="aspect-square w-full rounded-lg border object-cover" loading="lazy" />)}
          </div>
        )}

        <PollOptions poll={poll} />

        {!isClosed && (
          <section className="flex flex-col gap-2 rounded-xl border bg-secondary p-3">
            <div>
              <p className="text-sm font-semibold">Add an option</p>
              <p className="text-xs text-muted-foreground">Anyone can suggest another choice. Adding an option costs 1 VT · Your balance: {vt} VT.</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                aria-label="New poll option"
                value={newOption}
                onChange={(event) => setNewOption(event.target.value)}
                maxLength={60}
                placeholder="Enter a new option"
                className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
              />
              <Button size="sm" onClick={handleAddOption} disabled={addingOption || !newOption.trim() || newOption.trim().length > 60 || vt < 1} className="shrink-0">
                {addingOption ? "Adding..." : "Add · 1 VT"}
              </Button>
            </div>
          </section>
        )}

        <div className="flex flex-col gap-1 text-sm text-muted-foreground" aria-live="polite">
          <span className="font-medium text-foreground">{pluralize(poll.total, "vote")} so far</span>
          {votedOption ? (
            <span>You voted for &ldquo;{votedOption.text}&rdquo;.</span>
          ) : (
            <span className="flex items-center gap-1.5">
              <Coins className="size-4 text-accent-foreground" aria-hidden="true" />
              Voting is free. You can change your vote while this poll is open.
            </span>
          )}
        </div>

        {isOwn && (
          <section className="flex flex-col gap-3 rounded-xl border bg-secondary p-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4" />
              <div><p className="text-sm font-semibold">Extend poll duration</p><p className="text-xs text-muted-foreground">1 VT per extra day · Balance: {vt} VT</p></div>
            </div>
            <div className="flex items-center gap-2">
              <select aria-label="Extra days" value={extensionDays} onChange={(event) => setExtensionDays(Number(event.target.value))} className="h-9 flex-1 rounded-md border bg-background px-3 text-sm">
                {[1, 2, 3, 7, 14, 30].map((days) => <option key={days} value={days}>{days} {days === 1 ? "day" : "days"} · {days} VT</option>)}
              </select>
              <Button size="sm" onClick={handleExtend} disabled={vt < extensionDays}>Extend</Button>
            </div>
          </section>
        )}

        {!isClosed && (
          <section className="flex flex-col gap-3 rounded-xl border bg-secondary p-3">
            <div className="flex items-center gap-2">
              <Rocket className="size-4" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Boost this poll</p>
                <p className="text-xs text-muted-foreground">Anyone can support this poll. Current Boost: {poll.boost} VT · Your balance: {vt} VT</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                aria-label="Boost amount in VT"
                type="number"
                inputMode="numeric"
                min={1}
                max={vt}
                step={1}
                value={boostAmount}
                onChange={(event) => setBoostAmount(event.target.value)}
                className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Enter VT amount"
              />
              <Button size="sm" onClick={handleBoost} disabled={boosting || !validBoostAmount} className="shrink-0">
                <Rocket className="size-4" aria-hidden="true" />
                {boosting ? "Boosting..." : `Boost ${boostAmount || "0"} VT`}
              </Button>
            </div>
            {!validBoostAmount && (
              <p className="text-xs text-destructive">
                {vt <= 0 ? "You have no VT available to boost this poll." : "Enter a whole number from 1 VT up to your available balance."}
              </p>
            )}
          </section>
        )}
      </article>

      <CommentThread pollId={pollId} />
    </div>
  );
}
