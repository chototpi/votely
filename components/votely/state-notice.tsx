import { AlertCircle, Inbox } from "lucide-react";

export function StateNotice({ type, title, message }: { type: "error" | "empty"; title: string; message: string }) {
  const Icon = type === "error" ? AlertCircle : Inbox;
  return (
    <section className="mx-auto flex max-w-md flex-col items-center gap-3 px-5 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h1 className="font-heading text-xl font-bold">{title}</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">{message}</p>
    </section>
  );
}
