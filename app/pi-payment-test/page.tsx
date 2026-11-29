"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, Loader2, Wallet } from "lucide-react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { initializePiSDK } from "@/lib/pi-sdk";

type StepStatus = "idle" | "working" | "success" | "error";

export default function PiPaymentTestPage() {
  const { user, accessToken, isAuthenticated, isLoading: authLoading, login } = usePiAuth();
  const [status, setStatus] = useState<StepStatus>("idle");
  const [message, setMessage] = useState("Ready to test a 0.1 Pi Mainnet payment.");
  const [paymentId, setPaymentId] = useState("");
  const [txid, setTxid] = useState("");
  const [busy, setBusy] = useState(false);

  const isPiBrowser =
    typeof navigator !== "undefined" && /PiBrowser|Pi Browser/i.test(navigator.userAgent);

  async function postJson(
    endpoint: string,
    payload: Record<string, string>,
  ): Promise<{ success?: boolean; error?: string; txid?: string }> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || `Request failed (${response.status}).`);
    }
    return data;
  }

  async function startPayment() {
    if (busy) return;

    if (!isPiBrowser) {
      setStatus("error");
      setMessage("Please open this page in Pi Browser. Pi payments require the native Pi SDK.");
      return;
    }

    if (!isAuthenticated || !user || !accessToken) {
      setStatus("error");
      setMessage("Please sign in with your Pi account first, then try again.");
      return;
    }

    setBusy(true);
    setStatus("working");
    setMessage("Initializing the official Pi Mainnet SDK...");
    setPaymentId("");
    setTxid("");

    try {
      await initializePiSDK();
      if (!window.Pi) throw new Error("Pi SDK is unavailable. Please refresh Pi Browser.");

      setMessage("Confirm your Pi account authorization...");
      const auth = await window.Pi.authenticate(
        ["username", "payments"],
        (payment) => console.warn("[Votely test] Incomplete payment:", payment),
      );

      if (auth.user.uid !== user.uid) {
        throw new Error("The Pi account in Pi Browser does not match the signed-in Votely account. Please sign out and sign in again.");
      }

      const currentAccessToken = auth.accessToken;
      let settled = false;

      setMessage("Waiting for you to confirm the 0.1 Pi payment in Pi Wallet...");

      await new Promise<void>((resolve, reject) => {
        window.Pi!.createPayment(
          {
            amount: 0.1,
            memo: "Votely Mainnet payment test - no VT credit",
            metadata: {
              app: "votely",
              purpose: "pi_payment_test",
              buyerUid: user.uid,
            },
          },
          {
            onReadyForServerApproval: async (id) => {
              setPaymentId(id);
              setMessage("Payment created. Verifying and approving it with Votely server...");
              try {
                await postJson("/api/votely/pi-test/approve", {
                  uid: user.uid,
                  accessToken: currentAccessToken,
                  paymentId: id,
                });
                setMessage("Payment approved by the server. Waiting for Pi transaction confirmation...");
              } catch (error) {
                if (!settled) {
                  settled = true;
                  reject(error);
                }
                throw error;
              }
            },

            onReadyForServerCompletion: async (id, transactionId) => {
              setPaymentId(id);
              setTxid(transactionId);
              setMessage("Blockchain transaction received. Verifying completion with Pi Mainnet...");
              try {
                await postJson("/api/votely/pi-test/complete", {
                  uid: user.uid,
                  accessToken: currentAccessToken,
                  paymentId: id,
                  txid: transactionId,
                });
                if (!settled) {
                  settled = true;
                  resolve();
                }
              } catch (error) {
                if (!settled) {
                  settled = true;
                  reject(error);
                }
                throw error;
              }
            },

            onCancel: (id) => {
              setPaymentId(id);
              if (!settled) {
                settled = true;
                reject(new Error("You cancelled the Pi payment."));
              }
            },

            onError: (error, payment) => {
              if (payment?.identifier) setPaymentId(payment.identifier);
              if (!settled) {
                settled = true;
                reject(error instanceof Error ? error : new Error("Pi payment failed."));
              }
            },
          },
        );
      });

      setStatus("success");
      setMessage("Payment completed and verified by Pi Mainnet. No VT was credited.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "The Pi payment test failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f8fb] px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-2xl">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950">
          <ArrowLeft size={16} /> Back to Votely
        </Link>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="bg-slate-950 px-6 py-8 text-white sm:px-8">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
              <Wallet size={24} />
            </div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">Pi Mainnet · Live transaction</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Payment test</h1>
            <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">
              A real 0.1 Pi payment to verify Votely&apos;s Pi payment integration.
            </p>
          </div>

          <div className="space-y-6 p-6 sm:p-8">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <p className="text-sm text-slate-500">Test amount</p>
              <p className="mt-1 text-4xl font-bold tracking-tight">0.1 <span className="text-xl text-slate-500">π</span></p>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                This is a real Mainnet payment. Only continue if you agree to spend 0.1 Pi.
              </p>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Pi account</span>
                <span className="font-semibold">{authLoading ? "Checking..." : user ? `@${user.username}` : "Not signed in"}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Network</span>
                <span className="font-semibold">Mainnet</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">VT credit</span>
                <span className="font-semibold text-emerald-700">None</span>
              </div>
            </div>

            {!isPiBrowser && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
                Open Votely in Pi Browser to make this payment. A standard browser can display this page but cannot complete the native Pi Wallet payment flow.
              </div>
            )}

            {!isAuthenticated && !authLoading && (
              <button
                type="button"
                onClick={() => void login()}
                className="w-full rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
                disabled={busy}
              >
                Sign in with Pi
              </button>
            )}

            <button
              type="button"
              onClick={() => void startPayment()}
              disabled={busy || authLoading || !isAuthenticated || !isPiBrowser}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#6d4aff] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#5938e8] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Wallet size={18} />}
              {busy ? "Processing payment..." : "Pay 0.1 Pi"}
            </button>

            <div className={`rounded-xl border p-4 ${
              status === "success" ? "border-emerald-200 bg-emerald-50" :
              status === "error" ? "border-rose-200 bg-rose-50" :
              status === "working" ? "border-blue-200 bg-blue-50" :
              "border-slate-200 bg-slate-50"
            }`}>
              <div className="flex items-start gap-3">
                {status === "working" ? <Loader2 className="mt-0.5 animate-spin text-blue-600" size={18} /> :
                 status === "success" ? <CheckCircle2 className="mt-0.5 text-emerald-600" size={18} /> :
                 status === "error" ? <CircleAlert className="mt-0.5 text-rose-600" size={18} /> :
                 <Wallet className="mt-0.5 text-slate-500" size={18} />}
                <div>
                  <p className="text-sm font-semibold">Transaction status</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{message}</p>
                </div>
              </div>
            </div>

            {paymentId && (
              <div className="space-y-1 rounded-xl border border-slate-200 p-4 text-xs">
                <p className="font-semibold text-slate-500">Pi Payment ID</p>
                <p className="break-all font-mono text-slate-800">{paymentId}</p>
              </div>
            )}

            {txid && (
              <div className="space-y-1 rounded-xl border border-slate-200 p-4 text-xs">
                <p className="font-semibold text-slate-500">Blockchain Transaction ID</p>
                <p className="break-all font-mono text-slate-800">{txid}</p>
              </div>
            )}

            <p className="text-center text-xs leading-5 text-slate-400">
              Test mode only · No VT, wallet balance, or database records are modified.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
