"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Coins, CreditCard, Info, Loader2, ShieldCheck, Tv, Wallet as WalletIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/votely/format";
import { AD_REWARD, POST_COST, useVotely, VOTE_COST } from "@/lib/votely/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { initializePiSDK } from "@/lib/pi-sdk";
import type { PiPaymentDTO } from "@/lib/sdklite-types";
import { WalletEruda } from "@/components/votely/wallet-eruda";

const VT_PURCHASES_ENABLED = process.env.NEXT_PUBLIC_VOTELY_VT_PURCHASES_ENABLED === "true";

const VT_PACKAGES = [
  { id: "vt-100", amount: 100, price: 1 },
  { id: "vt-500", amount: 500, price: 5, popular: true },
  { id: "vt-1000", amount: 1000, price: 10 },
] as const;

type PiErrorLike = {
  message?: string;
  code?: string;
  status?: number;
  response?: { status?: number; data?: unknown };
  config?: { url?: string; baseURL?: string; method?: string };
};

/** Log a Pi SDK error WITHOUT the request headers (they contain the user's access token). */
function logPiPaymentError(context: string, error: unknown, payment?: PiPaymentDTO) {
  const e = (error ?? {}) as PiErrorLike;
  console.error(`[Votely Payments] ${context}:`, {
    message: e.message,
    code: e.code,
    status: e.response?.status ?? e.status,
    method: e.config?.method,
    url: `${e.config?.baseURL ?? ""}${e.config?.url ?? ""}`,
    responseData: e.response?.data,
    paymentId: payment?.identifier,
  });
}

function describePiPaymentError(error: unknown): string {
  const e = (error ?? {}) as PiErrorLike;
  const status = e.response?.status ?? e.status;
  if (status === 404) {
    return "Pi could not find this app's payment endpoint (404). Check the app URL and Sandbox setting in the Pi Developer Portal, then try again.";
  }
  if (status === 401 || status === 403) {
    return "Pi rejected the payment authorization. Please sign in again and approve the payments permission.";
  }
  return e.message || "The Pi payment could not be completed.";
}

export function WalletView() {
  const { openAd } = useVotely();
  const { user, accessToken } = usePiAuth();
  const pendingRecoveryStarted = useRef<string | null>(null);
  const [purchasingPackage, setPurchasingPackage] = useState<string | null>(null);
  const [walletSnapshot, setWalletSnapshot] = useState<{
    balance: string;
    entries: Array<{ id: string; amount: number; kind: "earn" | "spend"; label: string; at: number }>;
    ads: { watched: number; dailyLimit: number; remaining: number };
  } | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  const refreshWallet = useCallback(async () => {
    if (!user?.uid || !accessToken) {
      setWalletSnapshot(null);
      return;
    }
    setWalletLoading(true);
    setWalletError(null);
    try {
      const response = await fetch("/api/votely/vt/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: user.uid, accessToken }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.error || "Unable to load your Votely wallet.");
      }
      setWalletSnapshot({
        balance: String(result.balance ?? "0"),
        entries: Array.isArray(result.entries)
          ? result.entries.map((entry: Record<string, unknown>) => {
              const amount = Number(entry.amount ?? 0);
              const createdAt = entry.createdAt ? new Date(String(entry.createdAt)).getTime() : Date.now();
              return {
                id: String(entry.id),
                amount: Math.abs(amount),
                kind: amount >= 0 ? "earn" as const : "spend" as const,
                label: String(entry.description || entry.transactionType || "VT transaction"),
                at: Number.isFinite(createdAt) ? createdAt : Date.now(),
              };
            })
          : [],
        ads: {
          watched: Number(result.ads?.watched ?? 0),
          dailyLimit: Number(result.ads?.dailyLimit ?? 5),
          remaining: Number(result.ads?.remaining ?? 5),
        },
      });
    } catch (error) {
      console.error("[Votely Wallet] Failed to load wallet:", error);
      setWalletError(error instanceof Error ? error.message : "Unable to load your Votely wallet.");
    } finally {
      setWalletLoading(false);
    }
  }, [user?.uid, accessToken]);

  useEffect(() => {
    void refreshWallet();
  }, [refreshWallet]);

  useEffect(() => {
    const handleRefresh = () => void refreshWallet();
    window.addEventListener("votely:wallet-refresh", handleRefresh);
    return () => window.removeEventListener("votely:wallet-refresh", handleRefresh);
  }, [refreshWallet]);

  const handleOpenAd = () => {
    if (walletSnapshot && walletSnapshot.ads.remaining <= 0) {
      toast.info("You have reached today's rewarded ad limit.");
      return;
    }
    openAd();
  };

  const startPurchase = async (item: (typeof VT_PACKAGES)[number]) => {
    if (purchasingPackage) return;
    if (!VT_PURCHASES_ENABLED) {
      toast.info("VT purchases will be enabled after the payment server is deployed.");
      return;
    }

    if (!/PiBrowser/i.test(navigator.userAgent)) {
      toast.error("Pi payments are available in Pi Browser. Please open Votely in Pi Browser.");
      return;
    }

    if (!user?.uid) {
      toast.error("Please sign in with Pi before purchasing VT.");
      return;
    }

    setPurchasingPackage(item.id);
    try {
      // OAuth Pi Sign-In tokens may authenticate the user without granting the
      // native Pi SDK's payments scope. Request the payments scope explicitly
      // before creating a payment, following the ChototPi native SDK flow.
      if (!accessToken) {
        toast.info("Your Pi session is not ready. Please sign in again.");
        setPurchasingPackage(null);
        return;
      }

      await initializePiSDK();
      if (!window.Pi?.authenticate || !window.Pi?.createPayment) {
        throw new Error("Pi Payments are unavailable in this Pi Browser version. Please update Pi Browser.");
      }

      const paymentAuth = await window.Pi.authenticate(
        ["username", "payments"],
        (payment) => console.warn("[Votely Payments] Incomplete Pi payment detected:", payment),
      );
      if (!paymentAuth?.accessToken || !paymentAuth.user?.uid) {
        throw new Error("Pi did not return a payment-authorized session. Please sign in again.");
      }
      if (paymentAuth.user.uid !== user.uid) {
        throw new Error("The Pi account authorized for payment does not match the Votely account currently signed in. Please sign out and sign in with the correct Pi account.");
      }
      const paymentAccessToken = paymentAuth.accessToken;

      window.Pi.createPayment(
        {
          amount: item.price,
          memo: `Purchase ${item.amount} VT on Votely`,
          metadata: {
            app: "votely",
            purpose: "vt_purchase",
            packageId: item.id,
            vtAmount: item.amount,
            buyerUid: user.uid,
          },
        },
        {
          onReadyForServerApproval: async (paymentId: string) => {
            try {
              const response = await fetch("/api/votely/vt/purchase/approve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  uid: user.uid,
                  accessToken: paymentAccessToken,
                  paymentId,
                  packageId: item.id,
                }),
              });
              const result = await response.json().catch(() => ({}));
              if (!response.ok || !result.success) {
                console.error("[Votely Payments] Server approval failed:", response.status, result);
                throw new Error(result.error || "The payment could not be approved by the Votely server.");
              }
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "The payment could not be approved.");
              setPurchasingPackage(null);
              throw error;
            }
          },
          onReadyForServerCompletion: async (paymentId: string, txid: string) => {
            try {
              const response = await fetch("/api/votely/vt/purchase/complete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  uid: user.uid,
                  accessToken: paymentAccessToken,
                  paymentId,
                  txid,
                  packageId: item.id,
                }),
              });
              const result = await response.json().catch(() => ({}));
              if (!response.ok || !result.success || result.credited !== true) {
                console.error("[Votely Payments] Server completion is pending or failed:", response.status, result);
                throw new Error(result.error || "The payment is not yet confirmed. Please contact support if Pi was deducted.");
              }
              await refreshWallet();
              toast.success("VT purchase completed successfully.", {
                description: `${item.amount.toLocaleString()} VT has been credited to your Votely wallet.`,
              });
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "The payment could not be confirmed.");
              throw error;
            } finally {
              setPurchasingPackage(null);
            }
          },
          onCancel: (paymentId: string) => {
            console.info("[Votely Payments] Payment cancelled by the user:", paymentId);
            toast.info("Payment cancelled. No VT has been added.");
            setPurchasingPackage(null);
          },
          onError: (error: Error, payment?: PiPaymentDTO) => {
            logPiPaymentError("Pi payment failed (SDK onError)", error, payment);
            toast.error(describePiPaymentError(error));
            setPurchasingPackage(null);
          },
        },
      );
    } catch (error) {
      logPiPaymentError("Pi payment could not be started", error);
      toast.error(describePiPaymentError(error));
      setPurchasingPackage(null);
    }
  };

  // Recover a pending Pi payment in the same way as ChototPi. The package ID
  // comes from the original payment metadata; the backend still verifies all
  // payment details before crediting VT.
  useEffect(() => {
    if (!user?.uid || !accessToken || !/PiBrowser/i.test(navigator.userAgent)) return;
    if (pendingRecoveryStarted.current === user.uid) return;
    pendingRecoveryStarted.current = user.uid;

    void (async () => {
      try {
        await initializePiSDK();
        if (!window.Pi?.authenticate) {
          throw new Error("Pi authentication is unavailable while recovering a pending payment.");
        }
        const paymentAuth = await window.Pi.authenticate(
          ["username", "payments"],
          (incomplete) => console.warn("[Votely Payments] Incomplete Pi payment detected during recovery:", incomplete),
        );
        if (!paymentAuth?.accessToken || paymentAuth.user?.uid !== user.uid) {
          throw new Error("Unable to verify the Pi payment account for pending payment recovery.");
        }
        const paymentAccessToken = paymentAuth.accessToken;
        const payment = await window.Pi?.getCurrentPayment?.();
        if (!payment?.identifier) return;

        const metadata = payment.metadata ?? {};
        const packageId = typeof metadata.packageId === "string" ? metadata.packageId : "";
        const buyerUid = typeof metadata.buyerUid === "string" ? metadata.buyerUid : "";
        const validPackage = VT_PACKAGES.find((item) => item.id === packageId);
        if (!validPackage || buyerUid !== user.uid) {
          console.warn("[Votely Payments] Pending payment does not match this account or a known VT package.");
          return;
        }

        const txid = payment.transaction?.txid;
        if (txid) {
          const response = await fetch("/api/votely/vt/purchase/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uid: user.uid, accessToken: paymentAccessToken, paymentId: payment.identifier, txid, packageId }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.success || result.credited !== true) {
            throw new Error(result.error || "Pending payment completion is awaiting verification.");
          }
          await refreshWallet();
          toast.success("Your pending VT payment has been recovered.");
        } else {
          const response = await fetch("/api/votely/vt/purchase/approve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uid: user.uid, accessToken: paymentAccessToken, paymentId: payment.identifier, packageId }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.success) {
            throw new Error(result.error || "Pending payment approval could not be completed.");
          }
          toast.info("A pending Pi payment was found and its approval was checked.");
        }
      } catch (error) {
        console.error("[Votely Payments] Pending payment recovery failed:", error);
        toast.error(error instanceof Error ? error.message : "Unable to recover the pending Pi payment.");
      }
    })();
  }, [user?.uid, accessToken, refreshWallet]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 pb-8">
      <WalletEruda />
      <header className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <WalletIcon className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight">VT Wallet</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage your Votely points, rewards and purchases.</p>
        </div>
      </header>

      <section aria-label="VT balance" className="relative overflow-hidden rounded-3xl bg-accent p-6 text-accent-foreground sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-14 size-48 rounded-full border-[28px] border-white/10" />
        <div className="relative flex flex-col gap-5">
          <div className="flex items-center gap-2 text-sm font-medium text-accent-foreground/80">
            <Coins className="size-4" aria-hidden="true" /> Available balance
          </div>
          <div className="flex items-end gap-2">
            <span className="font-heading text-5xl font-extrabold tabular-nums tracking-tight sm:text-6xl">{walletLoading && !walletSnapshot ? "..." : walletSnapshot ? Number(walletSnapshot.balance).toLocaleString() : "—"}</span>
            <span className="pb-1 text-xl font-bold">VT</span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" onClick={handleOpenAd} disabled={Boolean(walletSnapshot && walletSnapshot.ads.remaining <= 0)} className="w-full sm:w-auto">
              <Tv className="mr-2 size-5" aria-hidden="true" /> Watch ad · Earn {AD_REWARD} VT
            </Button>
            <Button size="lg" variant="secondary" onClick={() => document.getElementById("buy-vt")?.scrollIntoView({ behavior: "smooth", block: "center" })} className="w-full sm:w-auto">
              <CreditCard className="mr-2 size-5" aria-hidden="true" /> Buy VT with Pi
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="earn-heading" className="rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Tv className="size-5" /></div>
            <div>
              <h2 id="earn-heading" className="font-heading text-base font-bold">Rewarded ads</h2>
              <p className="mt-1 text-sm text-muted-foreground">Earn {AD_REWARD} VT for each verified rewarded ad.</p>
            </div>
          </div>
          <div className="rounded-xl bg-secondary px-3 py-2 text-sm sm:text-right">
            <div className="font-semibold">Today: {walletSnapshot ? `${walletSnapshot.ads.watched}/${walletSnapshot.ads.dailyLimit}` : "—/5"} ads</div>
            <div className="text-xs text-muted-foreground">{walletSnapshot ? `${walletSnapshot.ads.remaining} rewards remaining today` : walletLoading ? "Loading daily usage..." : "Sign in to view your daily usage"}</div>
          </div>
        </div>
        {walletError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <span>{walletError}</span>
            <Button size="sm" variant="outline" onClick={() => void refreshWallet()}>Retry</Button>
          </div>
        )}
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          Rewarded ads are displayed by the Pi SDK in Pi Browser. Votely will credit VT only after the backend verifies the ad ID with Pi.
        </div>
      </section>

      <section id="buy-vt" aria-labelledby="buy-heading" className="flex flex-col gap-3 scroll-mt-6">
        <div>
          <h2 id="buy-heading" className="font-heading text-lg font-bold">Buy VT with Pi</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choose a package that fits your activity.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {VT_PACKAGES.map((item) => (
            <article key={item.id} className={`relative flex flex-col rounded-2xl border bg-card p-4 ${item.popular ? "border-primary ring-1 ring-primary/20" : ""}`}>
              {item.popular && <span className="mb-2 w-fit rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">Popular</span>}
              {!item.popular && <span className="mb-2 h-6" />}
              <div className="font-heading text-2xl font-extrabold tabular-nums">{item.amount.toLocaleString()} <span className="text-sm font-bold text-muted-foreground">VT</span></div>
              <div className="mt-1 text-sm text-muted-foreground">{item.price} Pi</div>
              <Button className="mt-4 w-full" variant={item.popular ? "default" : "outline"} onClick={() => void startPurchase(item)} disabled={purchasingPackage !== null || !VT_PURCHASES_ENABLED}>
                {purchasingPackage === item.id ? <Loader2 className="mr-2 size-4 animate-spin" /> : <CreditCard className="mr-2 size-4" />}
                {purchasingPackage === item.id ? "Preparing payment..." : VT_PURCHASES_ENABLED ? "Buy package" : "Coming soon"}
              </Button>
            </article>
          ))}
        </div>
        {!VT_PURCHASES_ENABLED && (
          <p className="rounded-xl bg-muted/70 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Pi payment interface is ready. Purchases will be enabled after server-side approval and completion APIs are deployed.
          </p>
        )}
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" /> Purchases will be credited only after the Pi payment is verified and completed by the server. VT cannot be transferred or withdrawn.</p>
      </section>

      <section aria-labelledby="how-heading" className="rounded-2xl border bg-card p-4 sm:p-5">
        <h2 id="how-heading" className="font-heading text-lg font-bold">How VT works</h2>
        <ul className="mt-4 flex flex-col gap-3 text-sm">
          <li className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Verified rewarded ad</span><span className="font-semibold text-primary">+{AD_REWARD} VT</span></li>
          <li className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Cast or change a vote</span><span className="font-semibold">{VOTE_COST === 0 ? "Free" : `${VOTE_COST} VT`}</span></li>
          <li className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Create a poll</span><span className="font-semibold">{POST_COST} VT</span></li>
          <li className="flex items-center justify-between gap-3"><span className="text-muted-foreground">Boost a poll</span><span className="font-semibold">1 VT each</span></li>
        </ul>
        <p className="mt-4 border-t pt-3 text-xs leading-relaxed text-muted-foreground">VT is an in-app utility point used within Votely. It is non-transferable and cannot be withdrawn or redeemed for cash.</p>
      </section>

      <section aria-labelledby="activity-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="activity-heading" className="font-heading text-lg font-bold">Recent activity</h2>
          <span className="text-xs text-muted-foreground">Latest transactions</span>
        </div>
        {(walletSnapshot?.entries ?? []).length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed bg-card px-4 py-8 text-center">
            <div className="flex size-11 items-center justify-center rounded-full bg-muted"><CheckCircle2 className="size-5 text-muted-foreground" /></div>
            <p className="mt-3 text-sm font-medium">No transactions yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Your VT rewards, purchases and spending will appear here.</p>
          </div>
        ) : (
          <ul className="flex flex-col divide-y rounded-2xl border bg-card">
            {(walletSnapshot?.entries ?? []).map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
                <span aria-hidden="true" className={entry.kind === "earn" ? "flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary" : "flex size-9 items-center justify-center rounded-full bg-secondary text-secondary-foreground"}>
                  {entry.kind === "earn" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                </span>
                <div className="flex min-w-0 flex-1 flex-col"><span className="truncate text-sm font-medium">{entry.label}</span><span className="text-xs text-muted-foreground">{timeAgo(entry.at)}</span></div>
                <span className="text-sm font-semibold tabular-nums">{entry.kind === "earn" ? "+" : "-"}{entry.amount} VT</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
