"use client";
import { useState } from "react";
import { Coins } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useNav } from "@/lib/votely/nav";
import { POST_COST, useVotely } from "@/lib/votely/store";
import { LIMITS } from "@/lib/votely/types";

export function CreateView() {
  const { vt, createPoll } = useVotely();
  const { setTab, openPoll } = useNav();
  const [question, setQuestion] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [endsAtLocal, setEndsAtLocal] = useState(() => {
    const date = new Date(Date.now() + 7 * 86400000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const filledOptions = options.filter((option) => option.trim()).length;
  const isValid = question.trim().length >= 5 && filledOptions >= LIMITS.minOptions;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await createPoll({ question, description, options, category: null, boost: 0, endsAt: new Date(endsAtLocal).getTime() });
      if (!result.ok) { if (result.reason !== "Not enough VT.") toast.error(result.reason); return; }
      setQuestion(""); setDescription(""); setOptions(["", ""]);
      setTab("home");
      if (result.id) openPoll(result.id);
    } finally { setIsSubmitting(false); }
  }

  return <form onSubmit={submit} className="flex flex-col gap-6">
    <div><h1 className="font-heading text-2xl font-bold">Create a poll</h1><p className="text-sm text-muted-foreground">Ask the community and see what they think.</p></div>
    <div className="flex flex-col gap-2">
      <label htmlFor="question" className="text-sm font-semibold">Your question</label>
      <Textarea id="question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={LIMITS.question} rows={3} placeholder="What do you want to ask?" className="resize-none bg-card text-base" required />
      <span className="self-end text-xs text-muted-foreground tabular-nums">{question.length}/{LIMITS.question}</span>
    </div>
    <div className="flex flex-col gap-2">
      <label htmlFor="description" className="text-sm font-semibold">Description <span className="font-normal text-muted-foreground">(optional)</span></label>
      <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Add more context to your poll..." className="resize-none bg-card" />
      <span className="self-end text-xs text-muted-foreground tabular-nums">{description.length}/2000</span>
    </div>
    <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
      <label htmlFor="poll-ends-at" className="text-sm font-semibold">Poll closing date and time</label>
      <p className="text-xs text-muted-foreground">Your poll will automatically close at this time.</p>
      <Input id="poll-ends-at" type="datetime-local" value={endsAtLocal} min={new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16)} onChange={(e) => setEndsAtLocal(e.target.value)} required className="bg-background" />
    </section>
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-2 text-sm font-semibold">Answer options</legend>
      {options.map((option, index) => <div key={index} className="flex items-center gap-2">
        <Input value={option} onChange={(e) => setOptions((current) => current.map((item, i) => i === index ? e.target.value : item))} maxLength={LIMITS.option} placeholder={`Option ${index + 1}`} aria-label={`Option ${index + 1}`} className="bg-card" required />
        {options.length > LIMITS.minOptions && <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${index + 1}`} onClick={() => setOptions((current) => current.filter((_, i) => i !== index))}>×</Button>}
      </div>)}
      {options.length < LIMITS.maxOptions && <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setOptions((current) => [...current, ""])}>Add option</Button>}
    </fieldset>
    <div className="flex flex-col gap-3 rounded-2xl bg-secondary p-4">
      <div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Coins className="size-4" /> Posting cost</span><span className="font-semibold tabular-nums">{POST_COST} VT</span></div>
      <div className="flex items-center justify-between text-sm text-muted-foreground"><span>Your displayed balance</span><span className="tabular-nums">{vt} VT</span></div>
      {vt < POST_COST && <p className="text-xs text-muted-foreground">You need at least 1 VT. The backend verifies your actual balance when publishing.</p>}
    </div>
    <Button type="submit" size="lg" disabled={!isValid || isSubmitting}>{isSubmitting ? "Publishing..." : "Post poll for 1 VT"}</Button>
  </form>;
}
