"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { clearLegacyPollCaches, createSaver, loadSlices } from "./persist";
import { CATEGORIES, LIMITS, type ActionResult, type LedgerEntry, type NewPollInput, type Poll, type PollComment, type PollView } from "./types";

export const VOTE_COST = 1;
export const POST_COST = 1;
export const AD_REWARD = 1;
interface Data { vt: number; ledger: LedgerEntry[]; polls: Poll[]; myVotes: Record<string, string>; commentCounts: Record<string, number>; }
interface PendingVote { pollId: string; optionId: string; }
interface Flash { id: number; delta: number; }
type Status = "loading" | "ready" | "error";
interface VotelyContextValue {
  status: Status; retryLoad: () => void; me: string; vt: number; ledger: LedgerEntry[]; polls: PollView[]; pollsById: Map<string, PollView>;
  comments: PollComment[]; knownUsers: string[]; rankVersion: number; flash: Flash | null; pendingVote: PendingVote | null;
  earnPrompt: string | null; adOpen: boolean; requestVote: (pollId: string, optionId: string) => void; confirmVote: (boostAmount: number) => Promise<void>;
  cancelVote: () => void; createPoll: (input: NewPollInput) => Promise<ActionResult>; boostPoll: (pollId: string, amount: number) => Promise<ActionResult>; addPollOption: (pollId: string, text: string, boostAmount: number) => Promise<ActionResult>;
  extendPoll: (pollId: string, days: number) => Promise<ActionResult>; addComment: (pollId: string, text: string, parentId: string | null) => ActionResult;
  openAd: () => void; closeAd: () => void; promptEarn: (reason: string) => void; dismissEarnPrompt: () => void; refresh: () => Promise<void>;
}
const VotelyContext = createContext<VotelyContextValue | undefined>(undefined);
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
function emptyData(): Data { return { vt: 0, ledger: [], polls: [], myVotes: {}, commentCounts: {} }; }
function normalizePoll(row: any): Poll {
  const createdAt = new Date(row.createdAt).getTime();
  const endsAt = new Date(row.endsAt).getTime();
  return {
    id: String(row.id), question: String(row.title ?? row.question ?? ""), category: ((row.categoryName ?? row.category) && CATEGORIES.includes(row.categoryName ?? row.category) ? (row.categoryName ?? row.category) : "Other"),
    authorName: String(row.authorName ?? "Pioneer"), authorUid: row.authorUid == null ? null : String(row.authorUid), allowUserOptions: row.allowUserOptions == null ? true : Number(row.allowUserOptions) !== 0, createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    endsAt: Number.isFinite(endsAt) ? endsAt : Date.now(), boost: Number(row.boostAmount ?? row.boost ?? 0),
    options: (Array.isArray(row.options) ? row.options : []).map((o: any) => ({ id: String(o.id), text: String(o.text), votes: Number(o.votes ?? 0), booster: Math.max(0, Number(o.booster ?? 0)) })),
    description: row.description ?? null, coverImage: row.coverImage ?? row.imageUrl ?? null, youtubeUrl: row.youtubeUrl ?? null, commentCount: Number(row.commentCount ?? 0), resultsVisible: Boolean(row.resultsVisible),
    totalVotes: Math.max(0, Number(row.totalVotes ?? 0)),
    uniqueVoters: Math.max(0, Number(row.uniqueVoters ?? row.totalVotes ?? 0)),
  } as Poll;
}
export function VotelyProvider({ children }: { children: ReactNode }) {
  const { user, accessToken, login } = usePiAuth();
  const me = user?.username ?? "you";
  const [status, setStatus] = useState<Status>("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [data, setData] = useState<Data>(emptyData);
  const [rankVersion, setRankVersion] = useState(0);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [pendingVote, setPendingVote] = useState<PendingVote | null>(null);
  const [earnPrompt, setEarnPrompt] = useState<string | null>(null);
  const [adOpen, setAdOpen] = useState(false);
  const dataRef = useRef(data);
  const saverRef = useRef<ReturnType<typeof createSaver> | null>(null);
  const setCurrent = useCallback((next: Data) => { dataRef.current = next; setData(next); }, []);

  const loadPolls = useCallback(async () => {
    const response = await fetch("/api/votely/polls/list", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ uid: user?.uid ?? "", accessToken: accessToken ?? "", limit: 100, offset: 0 }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success || !Array.isArray(result.polls)) throw new Error(result.message || result.error || "Unable to load polls.");
    const polls = result.polls.map(normalizePoll);
    const myVotes: Record<string, string> = {};
    const commentCounts: Record<string, number> = {};
    for (const row of result.polls) {
      if (row.myVote) myVotes[String(row.id)] = String(row.myVote);
      commentCounts[String(row.id)] = Number(row.commentCount ?? 0);
    }
    const next = { ...dataRef.current, polls, myVotes, commentCounts };
    setCurrent(next);
  }, [user?.uid, accessToken, setCurrent]);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    const initialize = async () => {
      // Load the local wallet cache and refresh the authoritative wallet in parallel
      // with the poll feed. Previously these network requests ran one after another.
      const walletPromise = (async () => {
        let wallet = { vt: 0, ledger: [] as LedgerEntry[] };
        if (user?.uid) {
          try {
            clearLegacyPollCaches(user.uid);
            const slices = await loadSlices(user.uid);
            const saved = slices.wallet;
            if (saved && typeof saved.vt === "number") {
              wallet = {
                vt: Math.max(0, Math.floor(saved.vt)),
                ledger: Array.isArray(saved.ledger) ? saved.ledger as LedgerEntry[] : [],
              };
            }
          } catch (error) {
            console.warn("[Votely] Wallet cache unavailable", error);
          }
        }

        // The database remains authoritative; the local cache is display-only.
        if (user?.uid && accessToken) {
          try {
            const walletResponse = await fetch("/api/votely/vt/wallet", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              cache: "no-store",
              body: JSON.stringify({ uid: user.uid, accessToken }),
            });
            const walletResult = await walletResponse.json().catch(() => ({}));
            if (walletResponse.ok && walletResult.success === true) {
              const authoritativeBalance = Number(walletResult.balance ?? 0);
              if (Number.isSafeInteger(authoritativeBalance) && authoritativeBalance >= 0) {
                wallet.vt = authoritativeBalance;
              }
              if (Array.isArray(walletResult.entries)) {
                wallet.ledger = walletResult.entries.map((entry: any) => {
                  const amount = Number(entry.amount ?? 0);
                  const createdAt = entry.createdAt ? new Date(entry.createdAt).getTime() : Date.now();
                  return {
                    id: String(entry.id),
                    kind: amount >= 0 ? "earn" as const : "spend" as const,
                    amount: Math.abs(amount),
                    label: String(entry.description || entry.transactionType || "VT transaction"),
                    at: Number.isFinite(createdAt) ? createdAt : Date.now(),
                  };
                });
              }
            } else {
              console.warn("[Votely] Could not refresh authoritative wallet", walletResult);
            }
          } catch (error) {
            console.warn("[Votely] Authoritative wallet request failed", error);
          }
        }
        return wallet;
      })();

      try {
        const [walletResult, pollsResult] = await Promise.allSettled([
          walletPromise,
          loadPolls(),
        ]);
        if (cancelled) return;

        if (walletResult.status === "fulfilled") {
          // Merge with the latest state so the poll data loaded in parallel is preserved.
          const initial = { ...dataRef.current, ...walletResult.value };
          dataRef.current = initial;
          setData(initial);
        } else {
          console.warn("[Votely] Wallet initialization failed", walletResult.reason);
        }

        if (pollsResult.status === "rejected") throw pollsResult.reason;

        if (user?.uid) {
          saverRef.current?.dispose();
          saverRef.current = createSaver({
            uid: user.uid,
            read: () => ({ vt: dataRef.current.vt, ledger: dataRef.current.ledger }),
            onFailure: () => toast.error("Couldn't save wallet cache."),
            onRecovered: () => {},
          });
        } else {
          saverRef.current?.dispose();
          saverRef.current = null;
        }

        setStatus("ready");
      } catch (error) {
        console.error("[Votely] Poll loading failed", error);
        if (!cancelled) setStatus("error");
      }
    };
    void initialize();
    return () => { cancelled = true; saverRef.current?.dispose(); saverRef.current = null; };
  }, [user?.uid, loadAttempt, loadPolls]);

  const commitWallet = useCallback((next: Data) => { setCurrent(next); saverRef.current?.mark(); }, [setCurrent]);

  // Keep the shared VT balance in sync when the Wallet screen completes a purchase/reward.
  useEffect(() => {
    if (!user?.uid || !accessToken) return;
    const refreshAuthoritativeWallet = async () => {
      try {
        const response = await fetch("/api/votely/vt/wallet", {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({ uid: user.uid, accessToken }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) return;
        const balance = Number(result.balance ?? 0);
        if (!Number.isSafeInteger(balance) || balance < 0) return;
        const ledger = Array.isArray(result.entries) ? result.entries.map((entry: any) => {
          const amount = Number(entry.amount ?? 0);
          const at = entry.createdAt ? new Date(entry.createdAt).getTime() : Date.now();
          return { id: String(entry.id), kind: amount >= 0 ? "earn" as const : "spend" as const, amount: Math.abs(amount), label: String(entry.description || entry.transactionType || "VT transaction"), at: Number.isFinite(at) ? at : Date.now() };
        }) : dataRef.current.ledger;
        commitWallet({ ...dataRef.current, vt: balance, ledger });
      } catch (error) {
        console.warn("[Votely] Wallet refresh event failed", error);
      }
    };
    window.addEventListener("votely:wallet-refresh", refreshAuthoritativeWallet);
    return () => window.removeEventListener("votely:wallet-refresh", refreshAuthoritativeWallet);
  }, [user?.uid, accessToken, commitWallet]);
  const promptEarn = useCallback((reason: string) => setEarnPrompt(reason), []);
  const dismissEarnPrompt = useCallback(() => setEarnPrompt(null), []);
  const openAd = useCallback(() => { setEarnPrompt(null); setAdOpen(true); }, []);
  const closeAd = useCallback(() => setAdOpen(false), []);
  const requestVote = useCallback((pollId: string, optionId: string) => {
    if (!user || !accessToken) { toast("Sign in with Pi to vote."); void login(); return; }
    const poll = dataRef.current.polls.find((item) => item.id === pollId);
    if (!poll || poll.endsAt <= Date.now()) { toast.error("This poll is closed or unavailable."); return; }
    if (!poll.options.some((option) => option.id === optionId)) return;
    setPendingVote({ pollId, optionId });
  }, [user, accessToken, login]);
  const cancelVote = useCallback(() => setPendingVote(null), []);
  const confirmVote = useCallback(async (boostAmount: number) => {
    if (!pendingVote || !user || !accessToken) return;
    const selected = pendingVote;
    const previousVote = dataRef.current.myVotes[selected.pollId] ?? null;
    const isChangingVote = Boolean(previousVote);
    const isSameVote = previousVote === selected.optionId;
    const voteCost = isChangingVote ? 0 : VOTE_COST;
    const totalCost = voteCost + boostAmount;
    if (!Number.isSafeInteger(boostAmount) || boostAmount < 0 || !Number.isSafeInteger(totalCost) || totalCost > dataRef.current.vt) {
      toast.error(isChangingVote
        ? "Choose a Booster amount within your available VT balance."
        : `Your first vote costs ${VOTE_COST} VT. Choose a Booster amount within your remaining balance.`);
      return;
    }
    setPendingVote(null);
    const idempotencyKey = crypto.randomUUID();
    try {
      const response = await fetch("/api/votely/votes", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ uid: user.uid, accessToken, pollId: selected.pollId, optionId: selected.optionId, boostAmount, idempotencyKey }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || result.error || "Unable to save your vote.");
      const current = dataRef.current;
      const resultById = new Map((Array.isArray(result.options) ? result.options : []).map((item: any) => [String(item.id), item]));
      const polls = current.polls.map((poll) => poll.id !== selected.pollId ? poll : {
        ...poll,
        options: poll.options.map((option) => {
          const updated = resultById.get(option.id) as any;
          return updated ? { ...option, votes: Number(updated.votes ?? option.votes), booster: Math.max(0, Number(updated.booster ?? option.booster ?? 0)) } : option;
        }),
        totalVotes: Number(result.totalVotes ?? poll.totalVotes ?? 0),
        uniqueVoters: Number(result.uniqueVoters ?? poll.uniqueVoters ?? result.totalVotes ?? poll.totalVotes ?? 0),
      });
      const balance = Number(result.vt?.balanceAfter);
      const debited = Number(result.vt?.debited ?? 0);
      if (Number.isSafeInteger(balance) && balance >= 0 && Number.isSafeInteger(debited) && debited > 0) {
        const selectedPoll = current.polls.find((poll) => poll.id === selected.pollId);
        const selectedOption = selectedPoll?.options.find((option) => option.id === selected.optionId);
        const label = [
          !isChangingVote ? `First vote: ${VOTE_COST} VT` : "",
          boostAmount > 0 ? `Option Booster: ${selectedOption?.text ?? "Poll option"}` : "",
        ].filter(Boolean).join(" · ");
        commitWallet({
          ...current,
          vt: balance,
          ledger: [{ id: newId("tx"), kind: "spend", amount: debited, label, at: Date.now() }, ...current.ledger].slice(0, LIMITS.maxLedger),
          polls,
          myVotes: { ...current.myVotes, [selected.pollId]: String(result.myVote) },
        });
      } else {
        if (Number.isSafeInteger(balance) && balance >= 0) {
          commitWallet({ ...current, vt: balance, polls, myVotes: { ...current.myVotes, [selected.pollId]: String(result.myVote) } });
        } else {
          setCurrent({ ...current, polls, myVotes: { ...current.myVotes, [selected.pollId]: String(result.myVote) } });
        }
      }
      if (boostAmount > 0 && isSameVote) toast.success(`${boostAmount} VT Booster added to your selected option. Your vote is unchanged.`);
      else if (boostAmount > 0) toast.success(`Your vote is saved${!isChangingVote ? ` (${VOTE_COST} VT)` : ""} and ${boostAmount} VT Booster added to this option.`);
      else if (!isChangingVote) toast.success(`Your first vote is saved. ${VOTE_COST} VT has been deducted.`);
      else if (isSameVote) toast("Your existing vote remains unchanged.");
      else toast.success("Your vote has been changed for free.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Unable to save your vote."); }
  }, [pendingVote, user, accessToken, setCurrent, commitWallet]);

  const createPoll = useCallback(async (input: NewPollInput): Promise<ActionResult> => {
    if (!user) { toast("Sign in with Pi to create a poll."); void login(); return { ok: false, reason: "Please sign in with Pi first." }; }
    if (!accessToken) return { ok: false, reason: "Your Pi session is unavailable. Please sign in again." };
    const question = input.question.trim();
    const options = input.options.map((s) => s.trim()).filter((s, i, all) => s && all.findIndex((v) => v.toLowerCase() === s.toLowerCase()) === i);
    if (question.length < 5 || question.length > LIMITS.question) return { ok: false, reason: "Your question must be between 5 and 140 characters." };
    if (options.length < LIMITS.minOptions || options.some((s) => s.length > LIMITS.option)) return { ok: false, reason: "Add at least 2 different options, each 60 characters or fewer." };
    if (!Number.isFinite(input.endsAt) || input.endsAt <= Date.now()) return { ok: false, reason: "Choose a closing date and time in the future." };
    try {
      const response = await fetch("/api/votely/polls", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ uid: user.uid, accessToken, idempotencyKey: crypto.randomUUID(), title: question, description: input.description?.trim() || null, category: input.category, options: options.map((text, i) => ({ id: `option-${i + 1}`, text })), endsAt: new Date(input.endsAt).toISOString(), boostAmount: input.boost, coverImage: input.coverImage ?? null, youtubeUrl: input.youtubeUrl ?? null, allowUserOptions: input.allowUserOptions !== false }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.data?.poll) { if (result.error === "INSUFFICIENT_VT") setEarnPrompt(`Creating this poll costs ${POST_COST + input.boost} VT. Earn VT before trying again.`); return { ok: false, reason: result.message || result.error || "Unable to create your poll." }; }
      const balance = Number(result.data.vt?.balanceAfter);
      const debited = Number(result.data.vt?.debited);
      if (Number.isSafeInteger(balance) && balance >= 0) {
        const actualDebit = Number.isSafeInteger(debited) && debited >= 0
          ? debited
          : POST_COST + input.boost;
        commitWallet({
          ...dataRef.current,
          vt: balance,
          ledger: [{
            id: newId("tx"),
            kind: "spend",
            amount: actualDebit,
            label: input.boost > 0 ? `Created and boosted a poll (+${input.boost} VT)` : "Created a poll",
            at: Date.now()
          }, ...dataRef.current.ledger].slice(0, LIMITS.maxLedger)
        });
      }
      await loadPolls(); setRankVersion((v) => v + 1); toast.success("Your poll has been published."); return { ok: true, id: String(result.data.poll.id) };
    } catch (error) { console.error("[Votely] Create poll failed", error); return { ok: false, reason: "Unable to connect to Votely. Please try again." }; }
  }, [user, accessToken, login, loadPolls, commitWallet]);

  const unavailableAction = useCallback((): ActionResult => ({ ok: false, reason: "This feature is not connected to the database yet." }), []);
  const boostPoll = useCallback(async (pollId: string, amount: number): Promise<ActionResult> => {
    if (!user || !accessToken) {
      toast("Sign in with Pi to boost a poll.");
      if (!user) void login();
      return { ok: false, reason: "Please sign in with Pi first." };
    }
    if (!/^\d{1,20}$/.test(pollId) || !Number.isSafeInteger(amount) || amount < 1) {
      return { ok: false, reason: "Enter a whole-number Boost amount of at least 1 VT." };
    }
    try {
      const response = await fetch("/api/votely/polls/boost", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ uid: user.uid, accessToken, pollId, amount, idempotencyKey: crypto.randomUUID() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        return { ok: false, reason: result.message || result.error || "Unable to boost this poll." };
      }
      const balance = Number(result.vt?.balanceAfter);
      const current = dataRef.current;
      const polls = current.polls.map((poll) => poll.id === pollId
        ? { ...poll, boost: Number(result.poll?.boostAmount ?? (poll.boost + amount)) }
        : poll);
      const next = {
        ...current,
        polls,
        ...(Number.isSafeInteger(balance) && balance >= 0 ? {
          vt: balance,
          ledger: [{ id: newId("tx"), kind: "spend" as const, amount, label: `Boosted poll #${pollId}`, at: Date.now() }, ...current.ledger].slice(0, LIMITS.maxLedger),
        } : {}),
      };
      commitWallet(next);
      await loadPolls();
      setRankVersion((version) => version + 1);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("votely:wallet-refresh"));
      toast.success(`Poll boosted with ${amount} VT.`);
      return { ok: true, id: pollId };
    } catch (error) {
      console.error("[Votely] Boost poll failed", error);
      return { ok: false, reason: "Unable to connect to Votely. Please try again." };
    }
  }, [user, accessToken, login, commitWallet, loadPolls]);
  const addPollOption = useCallback(async (pollId: string, text: string, boostAmount: number): Promise<ActionResult> => {
    const optionText = text.trim();
    if (!user || !accessToken) {
      toast("Sign in with Pi to add an option.");
      if (!user) void login();
      return { ok: false, reason: "Please sign in with Pi first." };
    }
    if (!/^\d{1,20}$/.test(pollId) || !optionText || optionText.length > LIMITS.option || !Number.isSafeInteger(boostAmount) || boostAmount < 1) {
      return { ok: false, reason: "Enter an option of 1–60 characters and a valid contribution of at least 1 VT." };
    }
    const currentPoll = dataRef.current.polls.find((poll) => poll.id === pollId);
    if (!currentPoll || currentPoll.endsAt <= Date.now()) return { ok: false, reason: "Only active polls can receive new options." };
    if (!currentPoll.allowUserOptions && currentPoll.authorUid !== user.uid) return { ok: false, reason: "The poll creator has disabled community suggestions." };
    if (currentPoll.options.some((option) => option.text.trim().toLowerCase() === optionText.toLowerCase())) {
      return { ok: false, reason: "This option already exists in the poll." };
    }
    try {
      const response = await fetch("/api/votely/polls/options/add", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ uid: user.uid, accessToken, pollId, text: optionText, boostAmount, idempotencyKey: crypto.randomUUID() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !result.option) {
        if (result.error === "INSUFFICIENT_VT") setEarnPrompt(`Adding this option requires ${boostAmount} VT. Earn VT before trying again.`);
        return { ok: false, reason: result.message || result.error || "Unable to add this option." };
      }
      const balance = Number(result.vt?.balanceAfter);
      const current = dataRef.current;
      const polls = current.polls.map((poll) => poll.id !== pollId ? poll : {
        ...poll,
        boost: Number(result.poll?.boostAmount ?? (poll.boost + boostAmount)),
        options: [...poll.options, { id: String(result.option.id), text: String(result.option.text), votes: 0 }],
      });
      commitWallet({
        ...current,
        polls,
        ...(Number.isSafeInteger(balance) && balance >= 0 ? {
          vt: balance,
          ledger: [{ id: newId("tx"), kind: "spend" as const, amount: boostAmount, label: `Added an option to poll #${pollId}`, at: Date.now() }, ...current.ledger].slice(0, LIMITS.maxLedger),
        } : {}),
      });
      await loadPolls();
      if (typeof window !== "undefined") window.dispatchEvent(new Event("votely:wallet-refresh"));
      toast.success(`Option added. ${boostAmount} VT was added to this Poll’s Boost.`);
      return { ok: true, id: String(result.option.id) };
    } catch (error) {
      console.error("[Votely] Add poll option failed", error);
      return { ok: false, reason: "Unable to connect to Votely. Please try again." };
    }
  }, [user, accessToken, login, commitWallet, loadPolls]);

  const extendPoll = useCallback(async (pollId: string, days: number): Promise<ActionResult> => {
    if (!user || !accessToken) {
      toast("Sign in with Pi to extend a poll.");
      if (!user) void login();
      return { ok: false, reason: "Please sign in with Pi first." };
    }
    if (!/^\d{1,20}$/.test(pollId) || !Number.isSafeInteger(days) || days < 1 || days > 30) {
      return { ok: false, reason: "Choose a valid extension between 1 and 30 days." };
    }
    const currentPoll = dataRef.current.polls.find((poll) => poll.id === pollId);
    if (!currentPoll || currentPoll.authorUid !== user.uid) {
      return { ok: false, reason: "Only the poll creator can extend this poll." };
    }
    try {
      const response = await fetch("/api/votely/polls/extend", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ uid: user.uid, accessToken, pollId, days, idempotencyKey: crypto.randomUUID() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !result.poll) {
        if (result.error === "INSUFFICIENT_VT") setEarnPrompt(`Extending this poll by ${days} day${days === 1 ? "" : "s"} requires ${days} VT. Earn VT before trying again.`);
        return { ok: false, reason: result.message || result.error || "Unable to extend this poll." };
      }
      const balance = Number(result.vt?.balanceAfter);
      const endsAt = new Date(result.poll.endsAt).getTime();
      const current = dataRef.current;
      const polls = current.polls.map((poll) => poll.id === pollId && Number.isFinite(endsAt)
        ? { ...poll, endsAt }
        : poll);
      commitWallet({
        ...current,
        polls,
        ...(Number.isSafeInteger(balance) && balance >= 0 ? {
          vt: balance,
          ledger: [{ id: newId("tx"), kind: "spend" as const, amount: days, label: `Extended poll #${pollId} by ${days} day${days === 1 ? "" : "s"}`, at: Date.now() }, ...current.ledger].slice(0, LIMITS.maxLedger),
        } : {}),
      });
      try {
        await loadPolls();
      } catch (refreshError) {
        console.warn("[Votely] Poll extended, but feed refresh failed", refreshError);
      }
      if (typeof window !== "undefined") window.dispatchEvent(new Event("votely:wallet-refresh"));
      toast.success(`Poll extended by ${days} day${days === 1 ? "" : "s"}. ${days} VT deducted.`);
      return { ok: true, id: pollId };
    } catch (error) {
      console.error("[Votely] Extend poll failed", error);
      return { ok: false, reason: "Unable to connect to Votely. Please try again." };
    }
  }, [user, accessToken, login, commitWallet, loadPolls]);
  const addComment = useCallback((_id: string, _text: string, _parent: string | null) => unavailableAction(), [unavailableAction]);
  const refresh = useCallback(async () => { await loadPolls(); setRankVersion((v) => v + 1); }, [loadPolls]);

  const polls = useMemo<PollView[]>(() => data.polls.map((poll) => {
    const myVote = data.myVotes[poll.id] ?? null;
    const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
    const now = Date.now();
    const isClosed = poll.endsAt <= now;
    const resultsVisible = Boolean(myVote) || isClosed;
    const options = poll.options.map((option) => ({ ...option, percent: resultsVisible && total > 0 ? Math.round(option.votes / total * 100) : 0 }));
    const commentCount = data.commentCounts[poll.id] ?? 0;
    const ageHours = (now - poll.createdAt) / 3_600_000;
    return { ...poll, options, total: Math.max(0, Number(poll.totalVotes ?? total)), myVote, commentCount, isClosed, daysRemaining: Math.max(0, Math.ceil((poll.endsAt - now) / 86_400_000)), score: total + commentCount * 4 + poll.boost * 40 + Math.max(0, 72 - ageHours) * 3 + Math.max(0, 12 - ageHours) * 150 };
  }), [data]);
  const pollsById = useMemo(() => new Map(polls.map((p) => [p.id, p])), [polls]);
  const knownUsers = useMemo(() => Array.from(new Set(polls.map((p) => p.authorName))), [polls]);
  const value = useMemo<VotelyContextValue>(() => ({ status, retryLoad: () => setLoadAttempt((n) => n + 1), me, vt: data.vt, ledger: data.ledger, polls, pollsById, comments: [], knownUsers, rankVersion, flash, pendingVote, earnPrompt, adOpen, requestVote, confirmVote, cancelVote, createPoll, boostPoll, addPollOption, extendPoll, addComment, openAd, closeAd, promptEarn, dismissEarnPrompt, refresh }), [status, me, data.vt, data.ledger, polls, pollsById, knownUsers, rankVersion, flash, pendingVote, earnPrompt, adOpen, requestVote, confirmVote, cancelVote, createPoll, boostPoll, addPollOption, extendPoll, addComment, openAd, closeAd, promptEarn, dismissEarnPrompt, refresh]);
  return <VotelyContext.Provider value={value}>{children}</VotelyContext.Provider>;
}
export function useVotely() { const context = useContext(VotelyContext); if (!context) throw new Error("useVotely must be used within VotelyProvider"); return context; }
