"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Minus, Plus, PlusCircle, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/votely/format";
import { useVotely } from "@/lib/votely/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import type { PollView } from "@/lib/votely/types";

export function PollOptions({ poll, compact = false }: { poll: PollView; compact?: boolean }) {
  const { requestVote, addPollOption, vt } = useVotely();
  const { user } = usePiAuth();
  const [addOpen, setAddOpen] = useState(false);
  const [showAllOptions, setShowAllOptions] = useState(false);
  const [optionText, setOptionText] = useState("");
  const [boostAmount, setBoostAmount] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const isClosed = poll.endsAt <= Date.now();
  const hasVoted = poll.myVote !== null;
  const showResults = hasVoted || isClosed;
  const leadingVotes = Math.max(0, ...poll.options.map((o) => o.votes));
  const isOwner = Boolean(user?.uid && poll.authorUid && user.uid === poll.authorUid);
  const canSuggest = !isClosed && (poll.allowUserOptions !== false || isOwner);
  const validContribution = Number.isSafeInteger(boostAmount) && boostAmount >= 1 && boostAmount <= vt;
  const hasMoreOptions = compact && poll.options.length > 4;
  const rankedOptions = [...poll.options].sort((a, b) => Number(b.booster ?? 0) - Number(a.booster ?? 0));
  const visibleOptions = compact && !showAllOptions ? rankedOptions.slice(0, 4) : rankedOptions;

  async function submitOption() {
    if (isAdding) return;
    if (!optionText.trim() || optionText.trim().length > 60) {
      toast.error("Enter an option of 1–60 characters.");
      return;
    }
    if (!validContribution) {
      toast.error(vt < 1 ? "You need at least 1 VT to add an option." : "Choose a contribution within your available VT balance.");
      return;
    }
    setIsAdding(true);
    try {
      const result = await addPollOption(poll.id, optionText, boostAmount);
      if (!result.ok) {
        toast.error(result.reason);
        return;
      }
      setOptionText("");
      setBoostAmount(1);
      setAddOpen(false);
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <>
      <div
        className="min-w-0"
        role="region"
        aria-label="Poll options"
      >
        <ul className="flex flex-col gap-2">
          {visibleOptions.map((option) => {
            const isMine = poll.myVote === option.id;
            const percent = showResults && poll.total > 0 ? Math.round(option.votes / poll.total * 100) : 0;
            const isLeading = showResults && option.votes === leadingVotes && poll.total > 0;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  disabled={isClosed}
                  onClick={() => requestVote(poll.id, option.id)}
                  aria-label={
                    hasVoted
                      ? `${option.text}${showResults ? `: ${percent} percent` : ""}${isMine ? ", your vote" : ""}`
                      : `Vote for ${option.text}`
                  }
                  className={cn(
                    "relative w-full overflow-hidden rounded-xl border bg-card text-left transition-colors",
                    !isClosed && "hover:border-primary/60 active:scale-[0.99]",
                    isClosed && "cursor-not-allowed opacity-75",
                    isMine && "border-primary",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("absolute inset-y-0 left-0 transition-[width] duration-700 ease-out", isMine ? "bg-primary/25" : "bg-secondary")}
                    style={{ width: showResults ? `${percent}%` : "0%" }}
                  />
                  <span className="relative flex items-center gap-2.5 px-2 py-2">
                    <span aria-hidden="true" className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                      isMine ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
                      showResults && !isMine && "border-transparent",
                    )}>
                      {isMine && <Check className="size-3" strokeWidth={3} />}
                    </span>
                    <span className={cn("min-w-0 flex-1 text-pretty text-sm", (isMine || isLeading) && "font-semibold")}>
                      {option.text}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5 leading-tight">
                      {showResults && <span className="text-sm font-semibold tabular-nums">{percent}%</span>}
                      <span className="flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                        {showResults && <span>{formatCount(option.votes)} votes</span>}
                        {hasVoted && <span className="inline-flex items-center gap-0.5"><Rocket className="size-3" aria-hidden="true" />{formatCount(Number(option.booster ?? 0))} VT</span>}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {hasMoreOptions && (
        <button
          type="button"
          onClick={() => setShowAllOptions((value) => !value)}
          aria-expanded={showAllOptions}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 active:bg-primary/10"
        >
          {showAllOptions ? (
            <>Show less <ChevronUp className="size-4" aria-hidden="true" /></>
          ) : (
            <>Show all {poll.options.length} options <ChevronDown className="size-4" aria-hidden="true" /></>
          )}
        </button>
      )}

      {canSuggest && (
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-3 py-2.5 text-sm font-semibold text-primary transition-colors hover:border-primary hover:bg-primary/10 active:scale-[0.99]"
        >
          <PlusCircle className="size-4" />
          Add your own option
        </button>
      )}

      {!compact && !hasVoted && !isClosed && <p className="px-1 text-[11px] text-muted-foreground">Vote to reveal the results. You can change your vote later.</p>}
      {!compact && isClosed && <p className="px-1 text-[11px] font-medium text-muted-foreground">This poll has closed. Voting and vote changes are no longer available.</p>}
      {!compact && hasVoted && !isClosed && <p className="px-1 text-[11px] text-muted-foreground">Your vote is counted. Select any option, including your current choice, to change your vote or add a Booster.</p>}

      <Drawer open={addOpen} onOpenChange={(open) => { if (!isAdding) setAddOpen(open); }}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-xl">
            <DrawerHeader>
              <DrawerTitle>Add your own option</DrawerTitle>
              <DrawerDescription>{poll.question}</DrawerDescription>
            </DrawerHeader>
            <div className="flex flex-col gap-4 px-4">
              <div className="flex flex-col gap-2">
                <label htmlFor={`new-option-${poll.id}`} className="text-sm font-semibold">Your option</label>
                <Input
                  id={`new-option-${poll.id}`}
                  value={optionText}
                  onChange={(event) => setOptionText(event.target.value)}
                  maxLength={60}
                  placeholder="Enter your option"
                  disabled={isAdding}
                  autoComplete="off"
                />
                <p className="text-right text-xs text-muted-foreground">{optionText.length}/60</p>
              </div>
              <div className="flex flex-col gap-3 rounded-xl border bg-secondary/50 p-3">
                <div className="flex items-center gap-2">
                  <Rocket className="size-4 text-primary" />
                  <span className="text-sm font-semibold">Boost contribution</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Button type="button" variant="outline" size="icon" aria-label="Decrease VT contribution" disabled={boostAmount <= 1 || isAdding} onClick={() => setBoostAmount((value) => Math.max(1, value - 1))}>
                    <Minus className="size-4" />
                  </Button>
                  <div className="flex min-w-0 flex-1 flex-col items-center">
                    <span className="text-2xl font-bold tabular-nums">{boostAmount} VT</span>
                    <span className="text-xs text-muted-foreground">Added to Poll Boost</span>
                  </div>
                  <Button type="button" variant="outline" size="icon" aria-label="Increase VT contribution" disabled={isAdding || boostAmount >= Number.MAX_SAFE_INTEGER || boostAmount >= vt} onClick={() => setBoostAmount((value) => value + 1)}>
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="flex items-center justify-between border-t pt-2 text-sm">
                  <span className="text-muted-foreground">Your available balance</span>
                  <span className="font-semibold tabular-nums">{vt} VT</span>
                </div>
                <p className="text-xs text-muted-foreground">Your contribution is deducted from your VT balance and added to this Poll’s Boost.</p>
                {!validContribution && <p className="text-xs font-medium text-destructive">{vt < 1 ? "You need at least 1 VT to add an option." : "Your contribution exceeds your available balance."}</p>}
              </div>
            </div>
            <DrawerFooter>
              <Button size="lg" onClick={submitOption} disabled={isAdding || !optionText.trim() || optionText.trim().length > 60 || !validContribution}>
                {isAdding ? "Adding option..." : `Add option · ${boostAmount} VT`}
              </Button>
              <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={isAdding}>Cancel</Button>
            </DrawerFooter>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
