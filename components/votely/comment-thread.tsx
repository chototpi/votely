"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CornerDownRight, Send, X, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar, UserLink } from "@/components/votely/user";
import { pluralize, timeAgo } from "@/lib/votely/format";
import { useVotely } from "@/lib/votely/store";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { LIMITS, type PollComment } from "@/lib/votely/types";

type ApiComment = PollComment & { status: "active" | "hidden" | "deleted"; isMine: boolean };

function CommentItem({
  comment,
  isReply,
  onReply,
  onDelete,
  deleting,
}: {
  comment: ApiComment;
  isReply?: boolean;
  onReply: (comment: ApiComment) => void;
  onDelete: (comment: ApiComment) => void;
  deleting: boolean;
}) {
  const active = comment.status === "active";
  return (
    <div className="flex gap-3">
      <UserAvatar name={comment.authorName} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <UserLink name={comment.authorName} showAvatar={false} className="text-foreground" />
          <span aria-hidden="true">·</span>
          <time dateTime={new Date(comment.createdAt).toISOString()}>{timeAgo(comment.createdAt)}</time>
        </div>
        <p className={`text-sm leading-relaxed text-pretty break-words ${!active ? "italic text-muted-foreground" : ""}`}>{comment.text}</p>
        {active && (
          <div className="flex items-center gap-4">
            {!isReply && (
              <button type="button" onClick={() => onReply(comment)} className="flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary">
                <CornerDownRight className="size-3" aria-hidden="true" /> Reply
              </button>
            )}
            {comment.isMine && (
              <button type="button" disabled={deleting} onClick={() => onDelete(comment)} className="flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-destructive disabled:opacity-50">
                {deleting ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />} Delete
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function CommentThread({ pollId }: { pollId: string }) {
  const { comments: seedComments, me } = useVotely();
  const { user, accessToken, login } = usePiAuth();
  const [remoteComments, setRemoteComments] = useState<ApiComment[]>([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ApiComment | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isDatabasePoll = /^\d{1,20}$/.test(pollId);
  const loadComments = useCallback(async () => {
    if (!isDatabasePoll) return;
    setLoading(true);
    try {
      const response = await fetch("/api/votely/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list", pollId, uid: user?.uid ?? "" }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to load comments.");
      setRemoteComments(Array.isArray(result.comments) ? result.comments : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load comments.");
    } finally {
      setLoading(false);
    }
  }, [isDatabasePoll, pollId, user?.uid]);

  useEffect(() => { void loadComments(); }, [loadComments]);

  const comments = useMemo(() => {
    if (isDatabasePoll) return remoteComments;
    return seedComments.filter((comment) => comment.pollId === pollId).map((comment) => ({ ...comment, status: "active" as const, isMine: false }));
  }, [isDatabasePoll, remoteComments, seedComments, pollId]);

  const { topLevel, repliesByParent } = useMemo(() => {
    const replies = new Map<string, ApiComment[]>();
    comments.filter((comment) => comment.parentId).sort((a, b) => a.createdAt - b.createdAt).forEach((comment) => {
      const parentId = comment.parentId!;
      replies.set(parentId, [...(replies.get(parentId) ?? []), comment]);
    });
    return {
      topLevel: comments.filter((comment) => !comment.parentId).sort((a, b) => b.createdAt - a.createdAt),
      repliesByParent: replies,
    };
  }, [comments]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || !accessToken) {
      toast("Sign in with Pi to comment.");
      await login();
      return;
    }
    const content = text.trim();
    if (!content) return;
    if (!isDatabasePoll) {
      toast.error("Comments for this demo poll are read-only.");
      return;
    }
    setSending(true);
    try {
      const response = await fetch("/api/votely/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", uid: user.uid, accessToken, pollId, content, parentId: replyTo?.id ?? null }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to post comment.");
      setText("");
      setReplyTo(null);
      await loadComments();
      toast.success(replyTo ? "Reply posted." : "Comment posted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to post comment.");
    } finally {
      setSending(false);
    }
  }

  async function deleteComment(comment: ApiComment) {
    if (!user || !accessToken) return;
    setDeletingId(comment.id);
    try {
      const response = await fetch("/api/votely/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", uid: user.uid, accessToken, commentId: comment.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to delete comment.");
      await loadComments();
      toast.success("Comment deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete comment.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-labelledby="comments-heading" className="flex flex-col gap-4">
      <h2 id="comments-heading" className="font-heading text-lg font-bold">
        {pluralize(comments.length, "comment")}
      </h2>

      <form onSubmit={submit} className="flex flex-col gap-2 rounded-2xl border bg-card p-3">
        {replyTo && (
          <div className="flex items-center justify-between rounded-lg bg-secondary px-3 py-1.5 text-xs">
            <span>Replying to <strong>{replyTo.authorName}</strong></span>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X className="size-4" /></button>
          </div>
        )}
        <div className="flex items-start gap-3">
          <UserAvatar name={me} size="sm" className="mt-1" />
          <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={LIMITS.comment} rows={2}
            placeholder={replyTo ? "Write a reply" : "Add to the discussion"}
            aria-label={replyTo ? "Write a reply" : "Write a comment"}
            className="min-h-0 resize-none border-0 px-0 shadow-none focus-visible:ring-0" />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground tabular-nums">{text.length}/{LIMITS.comment}</span>
          <Button type="submit" size="sm" disabled={!text.trim() || sending || !isDatabasePoll}>
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" aria-hidden="true" />}
            {replyTo ? "Reply" : "Comment"}
          </Button>
        </div>
      </form>

      {loading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading comments…</p> : topLevel.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No comments yet. Start the conversation.</p>
      ) : (
        <ul className="flex flex-col gap-5">
          {topLevel.map((comment) => (
            <li key={comment.id} className="flex flex-col gap-4">
              <CommentItem comment={comment} onReply={setReplyTo} onDelete={deleteComment} deleting={deletingId === comment.id} />
              {(repliesByParent.get(comment.id) ?? []).length > 0 && (
                <ul className="ml-4 flex flex-col gap-4 border-l-2 pl-4">
                  {(repliesByParent.get(comment.id) ?? []).map((reply) => (
                    <li key={reply.id}><CommentItem comment={reply} isReply onReply={setReplyTo} onDelete={deleteComment} deleting={deletingId === reply.id} /></li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
