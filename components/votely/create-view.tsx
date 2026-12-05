"use client";
import { useState } from "react";
import { Coins, Minus, Plus, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useNav } from "@/lib/votely/nav";
import { POST_COST, useVotely } from "@/lib/votely/store";
import { CATEGORIES, LIMITS, type Category } from "@/lib/votely/types";

export function CreateView() {
  const { vt, status, createPoll } = useVotely();
  const { setTab, openPoll } = useNav();
  const [question, setQuestion] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [boost, setBoost] = useState(0);
  const [category, setCategory] = useState<Category | "">("");
  const [endsAtLocal, setEndsAtLocal] = useState(() => {
    const date = new Date(Date.now() + 7 * 86400000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const totalCost = POST_COST + boost;
  const canAfford = vt >= totalCost;
  const filledOptions = options.filter((option) => option.trim()).length;
  const isValid = question.trim().length >= 5 && filledOptions >= LIMITS.minOptions && Boolean(category);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await createPoll({ question, description, options, category: category || null, boost, endsAt: new Date(endsAtLocal).getTime() });
      if (!result.ok) { if (result.reason !== "Not enough VT.") toast.error(result.reason); return; }
      setQuestion(""); setDescription(""); setOptions(["", ""]); setBoost(0); setCategory("");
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
      <label htmlFor="poll-category" className="text-sm font-semibold">Poll category</label>
      <p className="text-xs text-muted-foreground">Choose the topic that best describes your poll.</p>
      <select id="poll-category" value={category} onChange={(event) => setCategory(event.target.value as Category | "")}
        className="h-10 rounded-md border bg-background px-3 text-sm" required>
        <option value="" disabled>Select a category</option>
        {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </section>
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
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-labelledby="boost-heading">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Rocket className="size-4" aria-hidden="true" />
        </span>
        <div>
          <h2 id="boost-heading" className="text-sm font-semibold">Boost visibility (optional)</h2>
          <p className="text-sm text-muted-foreground">Spend extra VT to increase your poll's visibility in the feed.</p>
        </div>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm">Extra boost</span>
        <div className="flex items-center gap-3">
          <Button type="button" variant="outline" size="icon" aria-label="Decrease boost" disabled={boost <= 0 || isSubmitting} onClick={() => setBoost((value) => Math.max(0, value - 1))}>
            <Minus className="size-4" />
          </Button>
          <span className="w-14 text-center font-semibold tabular-nums" aria-live="polite">{boost} VT</span>
          <Button type="button" variant="outline" size="icon" aria-label="Increase boost" disabled={boost >= LIMITS.maxBoost || isSubmitting || totalCost >= vt} onClick={() => setBoost((value) => Math.min(LIMITS.maxBoost, value + 1))}>
            <Plus className="size-4" />
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Choose from 0 to {LIMITS.maxBoost} extra VT. The backend checks your actual balance.</p>
    </section>
    <div className="flex flex-col gap-3 rounded-2xl bg-secondary p-4">
      <div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Coins className="size-4" /> Base posting cost</span><span className="font-semibold tabular-nums">{POST_COST} VT</span></div>
      <div className="flex items-center justify-between text-sm"><span>Extra boost</span><span className="font-semibold tabular-nums">{boost} VT</span></div>
      <div className="flex items-center justify-between border-t pt-3 text-sm"><span className="font-semibold">Total cost</span><span className="font-bold tabular-nums">{totalCost} VT</span></div>
      <div className="flex items-center justify-between text-sm text-muted-foreground"><span>Your displayed balance</span><span className="tabular-nums">{vt} VT</span></div>
      {!canAfford && <p className="text-xs text-destructive">You need {totalCost - vt} more VT before publishing.</p>}
    </div>
    <Button type="submit" size="lg" disabled={!isValid || !canAfford || isSubmitting || status !== "ready"}>{isSubmitting ? "Publishing..." : `Post poll for ${totalCost} VT`}</Button>
  </form>;
}
