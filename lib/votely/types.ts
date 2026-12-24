export const CATEGORIES = [
  "Pi Network",
  "Technology",
  "Business",
  "Economy",
  "Finance",
  "Politics",
  "Society",
  "Lifestyle",
  "Food",
  "Gaming",
  "Entertainment",
  "Sports",
  "Education",
  "Other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const LIMITS = {
  question: 140,
  option: 60,
  minOptions: 2,
  comment: 280,
  maxOwnPolls: 30,
  maxOwnComments: 120,
  maxLedger: 20,
} as const;

export interface PollOption {
  id: string;
  text: string;
  votes: number;
  booster?: number;
}

export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  category: Category | null;
  authorName: string;
  authorUid?: string | null;
  allowUserOptions?: boolean;
  createdAt: number;
  endsAt: number;
  boost: number;
  coverImage?: string | null;
  youtubeUrl?: string | null;
  galleryImages?: string[];
  description?: string | null;
  commentCount?: number;
  resultsVisible?: boolean;
  /** Public aggregate count; option-level results are hidden during active polls until the viewer votes, then public after closure. */
  totalVotes?: number;
  /** Number of distinct accounts that have submitted a vote in this poll. */
  uniqueVoters?: number;
}

export interface PollComment {
  id: string;
  pollId: string;
  parentId: string | null;
  authorName: string;
  text: string;
  createdAt: number;
  status?: "active" | "hidden" | "deleted";
  isMine?: boolean;
}

export interface LedgerEntry {
  id: string;
  kind: "earn" | "spend";
  amount: number;
  label: string;
  at: number;
}

export interface OptionView extends PollOption {
  percent: number;
}

export interface PollView extends Omit<Poll, "options"> {
  options: OptionView[];
  total: number;
  myVote: string | null;
  commentCount: number;
  score: number;
  isClosed: boolean;
  daysRemaining: number;
}

export interface NewPollInput {
  question: string;
  description?: string;
  options: string[];
  category: Category | null;
  boost: number;
  coverImage?: string | null;
  youtubeUrl?: string | null;
  galleryImages?: string[];
  endsAt: number;
  allowUserOptions: boolean;
}

export type ActionResult = { ok: true; id?: string } | { ok: false; reason: string };
