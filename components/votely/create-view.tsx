"use client";
import { useState } from "react";
import { Coins, ImagePlus, Minus, Plus, Rocket, Youtube, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useNav } from "@/lib/votely/nav";
import { POST_COST, useVotely } from "@/lib/votely/store";
import { CATEGORIES, LIMITS, type Category } from "@/lib/votely/types";
import { usePiAuth } from "@/contexts/pi-auth-context";

export function CreateView() {
  const { vt, status, createPoll } = useVotely();
  const { user, accessToken } = usePiAuth();
  const { setTab, openPoll } = useNav();
  const [question, setQuestion] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [boostInput, setBoostInput] = useState("0");
  const boost = boostInput === "" ? 0 : Number(boostInput);
  const boostIsValid = /^\d+$/.test(boostInput) && Number.isSafeInteger(boost) && boost >= 0 && boost <= Number.MAX_SAFE_INTEGER - POST_COST;
  const [category, setCategory] = useState<Category | "">("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [endsAtLocal, setEndsAtLocal] = useState(() => {
    const date = new Date(Date.now() + 7 * 86400000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  // Derive date/time fields from the existing local datetime value.
  // Keep the value in local time so the browser picker and API timestamp agree.
  const minClosingDateTime = (() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  })();
  const minClosingDateValue = minClosingDateTime.slice(0, 10);
  const minClosingTimeValue = minClosingDateTime.slice(11, 16);
  const closingDateValue = endsAtLocal.slice(0, 10);
  const closingTimeValue = endsAtLocal.slice(11, 16);
  const endsAtTimestamp = new Date(endsAtLocal).getTime();
  const endsAtValid = Number.isFinite(endsAtTimestamp) && endsAtTimestamp >= Date.now() + 60 * 60 * 1000;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const totalCost = POST_COST + (boostIsValid ? boost : 0);
  const canAfford = vt >= totalCost;
  const filledOptions = options.filter((option) => option.trim()).length;
  const isValid = question.trim().length >= 5 && filledOptions >= LIMITS.minOptions && Boolean(category) && boostIsValid && endsAtValid;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    if (!endsAtValid) {
      toast.error("Please choose a closing date and time at least one hour in the future.");
      return;
    }
    setIsSubmitting(true);
    try {
      let coverImage: string | null = null;
      if (coverFile) {
        if (!user?.uid || !accessToken) {
          toast.error("Your Pi session is unavailable. Please sign in again.");
          return;
        }
        const form = new FormData();
        form.append("uid", user.uid);
        form.append("accessToken", accessToken);
        form.append("image", coverFile);
        const uploadResponse = await fetch("/api/votely/polls/image", { method: "POST", body: form, cache: "no-store" });
        const uploadResult = await uploadResponse.json().catch(() => ({}));
        if (!uploadResponse.ok || !uploadResult.success || !uploadResult.imageUrl) {
          toast.error(uploadResult.message || uploadResult.error || "Unable to upload the image.");
          return;
        }
        coverImage = uploadResult.imageUrl;
      }
      const result = await createPoll({ question, description, options, category: category || null, boost, endsAt: endsAtTimestamp, coverImage, youtubeUrl: youtubeUrl.trim() || null });
      if (!result.ok) { if (result.reason !== "Not enough VT.") toast.error(result.reason); return; }
      setQuestion(""); setDescription(""); setOptions(["", ""]); setBoostInput("0"); setCategory(""); setCoverFile(null); setCoverPreview(null); setYoutubeUrl("");
      setTab("home");
      if (result.id) openPoll(result.id);
    } finally { setIsSubmitting(false); }
  }

  return <form onSubmit={submit} className="flex flex-col gap-6">
    <div><h1 className="font-heading text-2xl font-bold">Create a poll</h1><p className="text-sm text-muted-foreground">Ask the community and see what they think.</p></div>
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4">
      <div>
        <h2 className="text-base font-semibold">Poll content</h2>
        <p className="mt-1 text-xs text-muted-foreground">Add your question, context, category, and answer choices.</p>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="question" className="text-sm font-semibold">Your question</label>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{question.length}/{LIMITS.question} characters</span>
        </div>
        <Textarea id="question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={LIMITS.question} rows={3} placeholder="What do you want to ask?" className="resize-none bg-background text-base" required />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="description" className="text-sm font-semibold">Description <span className="font-normal text-muted-foreground">(optional)</span></label>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{description.length}/2000 characters</span>
        </div>
        <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Add more context to your poll..." className="resize-none bg-background" />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="poll-category" className="text-sm font-semibold">Poll category</label>
        <p className="text-xs text-muted-foreground">Choose the topic that best describes your poll.</p>
        <select id="poll-category" value={category} onChange={(event) => setCategory(event.target.value as Category | "")}
          className="h-10 rounded-md border bg-background px-3 text-sm" required>
          <option value="" disabled>Select a category</option>
          {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold">Answer options</h3>
          <p className="mt-1 text-xs text-muted-foreground">Add between {LIMITS.minOptions} and {LIMITS.maxOptions} choices.</p>
        </div>
        {options.map((option, index) => <div key={index} className="flex items-center gap-2">
          <Input value={option} onChange={(e) => setOptions((current) => current.map((item, i) => i === index ? e.target.value : item))} maxLength={LIMITS.option} placeholder={`Option ${index + 1}`} aria-label={`Option ${index + 1}`} className="bg-background" required />
          {options.length > LIMITS.minOptions && <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${index + 1}`} onClick={() => setOptions((current) => current.filter((_, i) => i !== index))}>×</Button>}
        </div>)}
        {options.length < LIMITS.maxOptions && <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setOptions((current) => [...current, ""])}>Add option</Button>}
      </div>
    </section>

    <section className="w-full min-w-0 flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">Poll settings</h2>
        <p className="mt-1 text-xs text-muted-foreground">Choose when voting should close. The poll must remain open for at least one hour.</p>
      </div>

      <div className="grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex w-full min-w-0 flex-col gap-2">
          <label htmlFor="poll-closing-date" className="text-sm font-medium">Closing date</label>
          <input
            id="poll-closing-date"
            type="date"
            value={closingDateValue}
            min={minClosingDateValue}
            onChange={(e) => {
              const nextDate = e.target.value;
              if (!nextDate) return;
              const nextTime = nextDate === minClosingDateValue && closingTimeValue < minClosingTimeValue
                ? minClosingTimeValue
                : closingTimeValue;
              setEndsAtLocal(`${nextDate}T${nextTime}`);
            }}
            required
            className="block h-10 w-full min-w-0 max-w-full box-border rounded-md border border-input bg-background px-3 py-2 text-sm"
            style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}
          />
        </div>

        <div className="flex w-full min-w-0 flex-col gap-2">
          <label htmlFor="poll-closing-time" className="text-sm font-medium">Closing time</label>
          <input
            id="poll-closing-time"
            type="time"
            value={closingTimeValue}
            min={closingDateValue === minClosingDateValue ? minClosingTimeValue : undefined}
            onChange={(e) => {
              if (e.target.value) setEndsAtLocal(`${closingDateValue}T${e.target.value}`);
            }}
            required
            className="block h-10 w-full min-w-0 max-w-full box-border rounded-md border border-input bg-background px-3 py-2 text-sm"
            style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}
          />
        </div>
      </div>
      {!endsAtValid && <p className="text-xs text-destructive">Please choose a closing date and time at least one hour in the future.</p>}
    </section>

    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">Media <span className="font-normal text-muted-foreground">(optional)</span></h2>
        <p className="mt-1 text-xs text-muted-foreground">Add one image and/or a YouTube video.</p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="poll-cover-image" className="flex items-center gap-2 text-sm font-medium"><ImagePlus className="size-4" /> Cover image </label>
        <Input id="poll-cover-image" type="file" accept="image/jpeg,image/png,image/webp" disabled={isSubmitting}
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            if (!file) { setCoverFile(null); setCoverPreview(null); return; }
            if (file.size > 10 * 1024 * 1024) { toast.error("Image must be 10 MB or smaller."); event.currentTarget.value = ""; return; }
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { toast.error("Use a JPG, PNG, or WebP image."); event.currentTarget.value = ""; return; }
            setCoverFile(file);
            setCoverPreview(URL.createObjectURL(file));
          }} className="bg-background" />
        {coverPreview && <div className="relative overflow-hidden rounded-xl border">
          <img src={coverPreview} alt="Poll image preview" className="aspect-video w-full object-cover" />
          <Button type="button" size="icon" variant="secondary" className="absolute right-2 top-2" aria-label="Remove image" onClick={() => { setCoverFile(null); setCoverPreview(null); }}>
            <X className="size-4" />
          </Button>
        </div>}
        <p className="text-xs text-muted-foreground">The maximum file size is 10 MB.</p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="poll-youtube-url" className="flex items-center gap-2 text-sm font-medium"><Youtube className="size-4" /> YouTube video URL</label>
        <Input id="poll-youtube-url" type="url" value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." disabled={isSubmitting} className="bg-background" />
        <p className="text-xs text-muted-foreground">Only YouTube video links are accepted.</p>
      </div>
    </section>    
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4" aria-labelledby="boost-heading">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Rocket className="size-4" aria-hidden="true" />
        </span>
        <div>
          <h2 id="boost-heading" className="text-sm font-semibold">Boost poll (optional)</h2>
          <p className="text-sm text-muted-foreground">Spend extra VT to increase your poll's visibility.</p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="extra-boost" className="text-sm font-medium">Extra boost amount</label>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Decrease boost" disabled={boost <= 0 || isSubmitting} onClick={() => setBoostInput(String(Math.max(0, boost - 1)))}>
            <Minus className="size-4" />
          </Button>
          <Input id="extra-boost" type="number" inputMode="numeric" min="0" step="1" value={boostInput}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "" || /^\d+$/.test(value)) setBoostInput(value);
            }}
            disabled={isSubmitting} aria-describedby="boost-help" className="bg-background text-center font-semibold tabular-nums" />
          <Button type="button" variant="outline" size="icon" aria-label="Increase boost" disabled={!boostIsValid || boost >= Number.MAX_SAFE_INTEGER - POST_COST || isSubmitting} onClick={() => setBoostInput(String(boost + 1))}>
            <Plus className="size-4" />
          </Button>
          <span className="text-sm font-medium">VT</span>
        </div>        
        {!boostIsValid && <p className="text-xs text-destructive">Enter a valid whole number within the supported numeric range.</p>}
      </div>
    </section>
    <div className="flex flex-col gap-3 rounded-2xl bg-secondary p-4">
      <div className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Coins className="size-4" /> Base posting cost</span><span className="font-semibold tabular-nums">{POST_COST} VT</span></div>
      <div className="flex items-center justify-between text-sm"><span>Extra boost</span><span className="font-semibold tabular-nums">{boostIsValid ? boost : "—"} VT</span></div>
      <div className="flex items-center justify-between border-t pt-3 text-sm"><span className="font-semibold">Total cost</span><span className="font-bold tabular-nums">{totalCost} VT</span></div>
      <div className="flex items-center justify-between text-sm text-muted-foreground"><span>Your displayed balance</span><span className="tabular-nums">{vt} VT</span></div>
      {!canAfford && boostIsValid && <p className="text-xs text-destructive">You need {totalCost - vt} more VT before publishing.</p>}
    </div>
    <Button type="submit" size="lg" disabled={!isValid || !canAfford || isSubmitting || status !== "ready"}>{isSubmitting ? "Publishing..." : `Post poll for ${totalCost} VT`}</Button>
  </form>;
}
