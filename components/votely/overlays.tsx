"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Coins, Minus, Plus, Rocket, Tv } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { AD_REWARD, VOTE_COST, useVotely } from "@/lib/votely/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { showPiRewardedAd } from "@/lib/pi-ads";
import { toast } from "sonner";

export function VoteConfirmDrawer() {
  const { pendingVote, pollsById, confirmVote, cancelVote, vt } = useVotely();
  const [boostAmount, setBoostAmount] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const lastPending = useRef(pendingVote);
  if (pendingVote) lastPending.current = pendingVote;

  const shown = pendingVote ?? lastPending.current;
  const poll = shown ? pollsById.get(shown.pollId) : undefined;
  useEffect(() => {
    if (pendingVote) setBoostAmount(0);
  }, [pendingVote?.pollId, pendingVote?.optionId]);
  const handleConfirm = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try { await confirmVote(boostAmount); }
    finally { setIsSubmitting(false); }
  };
  const option = poll?.options.find((o) => o.id === shown?.optionId);
  const isChangingVote = Boolean(poll?.myVote);
  const isSameVote = Boolean(poll?.myVote && poll.myVote === shown?.optionId);
  const baseVoteCost = isChangingVote ? 0 : VOTE_COST;
  const availableForBooster = Math.max(0, vt - baseVoteCost);
  const totalCost = baseVoteCost + boostAmount;

  return (
    <Drawer open={pendingVote !== null} onOpenChange={(open) => !open && cancelVote()}>
      <DrawerContent className="h-[90dvh] max-h-[90dvh] overflow-hidden">
        <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col overflow-hidden">
          <DrawerHeader className="shrink-0">
            <DrawerTitle>{isSameVote ? "Boost your selected option" : isChangingVote ? "Change your vote" : "Confirm your vote"}</DrawerTitle>
            <DrawerDescription>{poll?.question}</DrawerDescription>
          </DrawerHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 [touch-action:pan-y]">
            <div className="flex items-center gap-3 rounded-xl border border-primary bg-primary/10 p-3">
              <Check className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold">{option?.text}</span>
            </div>
            <p className="text-xs text-muted-foreground">{isSameVote ? "This is already your selected option. You can add a Booster without changing your vote." : isChangingVote ? "Changing your vote is free. Your previous choice will be replaced." : `Your first vote costs ${VOTE_COST} VT. Changing your choice later is free while the poll is open.`}</p>
            <div className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">Option boost overview</span>
                <span className="text-[11px] text-muted-foreground">Current VT boost</span>
              </div>
              <div className="flex flex-col gap-2">
                {(poll?.options ?? []).map((item) => {
                  const isSelected = item.id === shown?.optionId;
                  const currentBoost = Math.max(0, Number(item.booster ?? 0));
                  return (
                    <div key={item.id} className={`flex items-center gap-2 rounded-lg px-2 py-2 ${isSelected ? "bg-primary/10 ring-1 ring-primary/40" : "bg-secondary/40"}`}>
                      <span className="min-w-0 flex-1 text-sm">{item.text}</span>
                      {currentBoost > 0 && <Rocket className="size-3.5 shrink-0 text-primary" aria-label="Sponsored option" />}
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{currentBoost.toLocaleString()} VT</span>
                      {isSelected && <Check className="size-4 shrink-0 text-primary" aria-label="Selected option" />}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border bg-secondary/50 p-3">
              <div className="flex items-center gap-2">
                <Rocket className="size-4 text-primary" aria-hidden="true" />
                <span className="text-sm font-semibold">Boost this option (optional)</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <Button type="button" variant="outline" size="icon" aria-label="Decrease option Booster" disabled={boostAmount <= 0 || isSubmitting} onClick={() => setBoostAmount((value) => Math.max(0, value - 1))}>
                  <Minus className="size-4" />
                </Button>
                <div className="flex min-w-0 flex-1 flex-col items-center">
                  <span className="text-2xl font-bold tabular-nums">{boostAmount} VT</span>
                  <span className="text-xs text-muted-foreground">{boostAmount === 0 ? "No Booster selected" : "Added to this option's Booster"}</span>
                </div>
                <Button type="button" variant="outline" size="icon" aria-label="Increase option Booster" disabled={isSubmitting || boostAmount >= availableForBooster || boostAmount >= Number.MAX_SAFE_INTEGER} onClick={() => setBoostAmount((value) => value + 1)}>
                  <Plus className="size-4" />
                </Button>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Boost after this action</span>
                <span className="font-semibold tabular-nums">{(Number(option?.booster ?? 0) + boostAmount).toLocaleString()} VT</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Your available balance</span>
                <span className="font-semibold tabular-nums">{vt} VT</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{isChangingVote ? "Change vote" : `First vote (${VOTE_COST} VT)`}</span>
                <span className="font-medium tabular-nums">{baseVoteCost} VT</span>
              </div>
              <div className="flex items-center justify-between border-t pt-2 text-sm">
                <span className="font-semibold">Total cost</span>
                <span className="font-bold tabular-nums">{totalCost} VT</span>
              </div>
              <p className="text-xs text-muted-foreground">{isChangingVote ? "Changing your vote is free. Only an optional Booster is charged." : `The first vote costs ${VOTE_COST} VT. An optional Booster is charged in addition.`}</p>
            </div>
          </div>
          <DrawerFooter className="shrink-0 border-t bg-background pb-[calc(env(safe-area-inset-bottom)+1rem)]">
            <Button size="lg" onClick={handleConfirm} disabled={isSubmitting || totalCost > vt || (isSameVote && boostAmount === 0)}>
              {isSubmitting ? "Saving..." : isSameVote ? `Add Booster · ${boostAmount} VT` : isChangingVote ? (boostAmount > 0 ? `Update vote · Boost ${boostAmount} VT` : "Update vote") : (boostAmount > 0 ? `Submit vote · Boost ${boostAmount} VT` : "Submit vote")}
            </Button>
            <Button variant="ghost" onClick={cancelVote} disabled={isSubmitting}>
              Cancel
            </Button>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function EarnPromptDrawer() {
  const { earnPrompt, dismissEarnPrompt, openAd } = useVotely();
  const lastPrompt = useRef(earnPrompt);
  if (earnPrompt) lastPrompt.current = earnPrompt;

  return (
    <Drawer open={earnPrompt !== null} onOpenChange={(open) => !open && dismissEarnPrompt()}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-xl">
          <DrawerHeader>
            <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Coins className="size-6" aria-hidden="true" />
            </div>
            <DrawerTitle>You need more VT</DrawerTitle>
            <DrawerDescription>{lastPrompt.current}</DrawerDescription>
          </DrawerHeader>
          <DrawerFooter>
            <Button size="lg" onClick={openAd}>
              <Tv className="size-5" aria-hidden="true" />
              Watch ad, earn {AD_REWARD} VT
            </Button>
            <Button variant="ghost" onClick={dismissEarnPrompt}>
              Not now
            </Button>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function AdDialog() {
  const { adOpen, closeAd } = useVotely();
  const { isAuthenticated, login, user, accessToken } = usePiAuth();
  const [isLoading, setIsLoading] = useState(false);

  const handleShowAd = async () => {
    if (!isAuthenticated) {
      toast.error("Please sign in with Pi before watching a rewarded ad.");
      void login();
      return;
    }
    if (!/PiBrowser/i.test(navigator.userAgent)) {
      toast.error("Rewarded ads are available in Pi Browser. Please open Votely in Pi Browser.");
      return;
    }

    setIsLoading(true);
    try {
      const result = await showPiRewardedAd();
      switch (result.result) {
        case "AD_REWARDED":
          if (!user?.uid || !accessToken) {
            toast.error("Your Pi session is unavailable. Please sign in again. No VT has been credited.");
            closeAd();
            break;
          }

          try {
            // Temporary mode: Pi has signaled AD_REWARDED, but Ads Network
            // approval is pending and no verifiable adId may be available.
            // claimId provides request idempotency only; it is NOT proof of an ad.
            const claimId = crypto.randomUUID();
            const response = await fetch("/api/votely/vt/reward-ad", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ uid: user.uid, accessToken, claimId }),
            });
            const reward = await response.json().catch(() => ({}));
            if (!response.ok || reward.success !== true || reward.rewarded !== true) {
              console.error("[Votely Ads] Reward verification was rejected:", reward);
              throw new Error(reward.error || "Pi could not verify this rewarded ad.");
            }

            window.dispatchEvent(new Event("votely:wallet-refresh"));
            toast.success("You completed the ad and received your VT reward.", {
              description: `You received ${reward.earned} VT. Today's progress: ${reward.watched}/${reward.dailyLimit}.`,
            });
          } catch (verificationError) {
            console.error("[Votely Ads] Server verification failed:", verificationError);
            toast.error(
              verificationError instanceof Error
                ? verificationError.message
                : "Unable to verify the rewarded ad. No VT has been credited.",
            );
          }
          closeAd();
          break;
        case "AD_CLOSED":
          toast.info("The ad was closed before completion. No reward was earned.");
          break;
        case "AD_NOT_AVAILABLE":
          toast.error("No rewarded ad is available right now. Please try again later.");
          break;
        case "AD_DISPLAY_ERROR":
          toast.error("The rewarded ad could not be displayed. Please try again.");
          break;
        case "AD_NETWORK_ERROR":
          toast.error("A network error interrupted the ad. Please check your connection.");
          break;
        case "ADS_NOT_SUPPORTED":
          toast.error("Pi Ads are not supported by this Pi Browser version. Please update Pi Browser.");
          break;
        case "USER_UNAUTHENTICATED":
          toast.error("Your Pi session is not authenticated. Please sign in again.");
          break;
      }
    } catch (error) {
      console.error("[Votely Ads] Failed to show rewarded ad:", error);
      toast.error(error instanceof Error ? error.message : "Unable to show a rewarded ad. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={adOpen} onOpenChange={(open) => !open && closeAd()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Pi rewarded ads</DialogTitle>
          <DialogDescription>
            Watch a rewarded ad to earn {AD_REWARD} VT. Temporary rewards are based on the Pi SDK completion signal while Votely awaits Ads Network approval.
          </DialogDescription>
        </DialogHeader>
        <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl bg-secondary px-5 text-center">
          <Tv className="size-9 text-primary" aria-hidden="true" />
          <span className="text-sm font-semibold text-secondary-foreground">Ready to watch a Pi rewarded ad?</span>
          <span className="text-xs text-muted-foreground">Ads are displayed by the Pi SDK inside Pi Browser. Temporary rewards are not independently verified by Pi.</span>
        </div>
        <Button size="lg" onClick={handleShowAd} disabled={isLoading}>
          <Tv className="mr-2 size-4" aria-hidden="true" />
          {isLoading ? "Loading ad..." : "Watch rewarded ad"}
        </Button>
        <Button size="lg" variant="outline" onClick={closeAd}>Close</Button>
      </DialogContent>
    </Dialog>
  );
}
