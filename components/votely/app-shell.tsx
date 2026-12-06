"use client";

import { Check, Coins, House, PlusCircle, Search, User, ChevronDown, LogOut, ArrowUp } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/votely/user";
import { CreateView } from "@/components/votely/create-view";
import { FeedView } from "@/components/votely/feed-view";
import { AdDialog, EarnPromptDrawer, VoteConfirmDrawer } from "@/components/votely/overlays";
import { PollDetail } from "@/components/votely/poll-detail";
import { ProfileView } from "@/components/votely/profile-view";
import { SearchView } from "@/components/votely/search-view";
import { WalletView } from "@/components/votely/wallet-view";
import { cn } from "@/lib/utils";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { NavProvider, useNav, type Tab } from "@/lib/votely/nav";
import { useVotely, VotelyProvider } from "@/lib/votely/store";

const TABS: { id: Tab; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "home", label: "Home", icon: House },
  { id: "search", label: "Search", icon: Search },
  { id: "create", label: "Create", icon: PlusCircle },
  { id: "wallet", label: "Wallet", icon: Coins },
  { id: "profile", label: "Profile", icon: User },
];

function Header() {
  const { setTab } = useNav();
  const [isHidden, setIsHidden] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const previousScrollY = useRef(0);

  useEffect(() => {
    previousScrollY.current = window.scrollY;

    const handleScroll = () => {
      const currentScrollY = Math.max(0, window.scrollY);
      const difference = currentScrollY - previousScrollY.current;

      setShowBackToTop(currentScrollY > 160);

      if (currentScrollY <= 80) {
        setIsHidden(false);
      } else if (difference > 4) {
        setIsHidden(true);
      } else if (difference < -4) {
        setIsHidden(false);
      }

      previousScrollY.current = currentScrollY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);
  const { user, isAuthenticated, isLoading, login, logout } = usePiAuth();
  const { vt } = useVotely();

  return (
    <header
      className={cn(
        "sticky top-0 z-30 border-b bg-background/90 backdrop-blur transition-transform duration-300 ease-in-out",
        isHidden ? "-translate-y-full" : "translate-y-0",
      )}
    >
      <div className="mx-auto flex h-14 w-full max-w-xl items-center justify-between gap-2 px-4">
        <button
          type="button"
          onClick={() => setTab("home")}
          className="flex items-center gap-2"
          aria-label="Votely home"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Check className="size-5" strokeWidth={3} aria-hidden="true" />
          </span>
          <span className="font-heading text-xl font-extrabold">Votely</span>
        </button>

        <div className="flex items-center gap-1">
          {showBackToTop && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 rounded-full"
              aria-label="Back to top"
              title="Back to top"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              <ArrowUp className="size-5" aria-hidden="true" />
            </Button>
          )}
          {isAuthenticated && user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 max-w-[190px] gap-2 rounded-full px-2.5"
                  aria-label={`Tài khoản ${user.username}, mở menu`}
                >
                  <UserAvatar name={user.username} size="sm" />
                  <span className="max-w-28 truncate text-sm font-semibold">@{user.username}</span>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={8} className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <span className="block text-sm font-semibold">@{user.username}</span>        
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setTab("profile")} className="gap-2">
                  <User className="size-4" aria-hidden="true" />
                  <span>Profile</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setTab("wallet")} className="gap-2">
                  <Coins className="size-4" aria-hidden="true" />
                  <span className="flex-1">Vote Point</span>
                  <span className="text-xs font-semibold text-muted-foreground">{vt} VT</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={logout}
                  className="gap-2 text-destructive focus:text-destructive"
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  <span>Logout</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              type="button"
              disabled={isLoading}
              onClick={() => void login()}
              className="rounded-full px-4 text-xs font-semibold"
            >
              {isLoading ? "Loading..." : "Pi Sign-In"}
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const { tab, route, setTab } = useNav();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto flex h-16 w-full max-w-xl items-center justify-around px-2">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id && !route;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-16 flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("size-6", id === "create" && "size-7")} />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function CurrentView() {
  const { tab, route } = useNav();
  const { me } = useVotely();

  if (route?.type === "poll") return <div className="mx-auto w-full max-w-xl"><PollDetail key={route.id} pollId={route.id} /></div>;
  if (route?.type === "user") return <div className="mx-auto w-full max-w-xl"><ProfileView key={route.name} name={route.name} showBack /></div>;

  switch (tab) {
    case "home":
      return <FeedView />;
    case "search":
      return <div className="mx-auto w-full max-w-xl"><SearchView /></div>;
    case "create":
      return <div className="mx-auto w-full max-w-xl"><CreateView /></div>;
    case "wallet":
      return <div className="mx-auto w-full max-w-xl"><WalletView /></div>;
    case "profile":
      return <div className="mx-auto w-full max-w-xl"><ProfileView name={me} /></div>;
  }
}

function Shell() {
  const { status, retryLoad } = useVotely();

  if (status === "error") {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-heading text-2xl font-bold">We couldn&apos;t load your data</h1>
        <p className="text-sm text-muted-foreground">
          Check your connection and try again. Your polls and VT are safe.
        </p>
        <Button onClick={retryLoad}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <Header />
      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
        <CurrentView />
      </main>
      <BottomNav />
      <VoteConfirmDrawer />
      <EarnPromptDrawer />
      <AdDialog />
      <Toaster position="top-center" />
    </div>
  );
}

export function VotelyApp() {
  return (
    <NavProvider>
      <VotelyProvider>
        <Shell />
      </VotelyProvider>
    </NavProvider>
  );
}
