import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Menu } from "lucide-react";
import { cities } from "@/data/hotels";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const VISIBLE_CITIES = 4;
const linkCls = "transition hover:text-foreground";
const active = { className: "text-foreground" };

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const shown = cities.slice(0, VISIBLE_CITIES);
  const more = cities.slice(VISIBLE_CITIES);
  return (
    <header className="sticky top-0 z-50 border-b border-border/70 bg-background/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-5">
        <Link to="/" className="flex min-w-0 items-center gap-3">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary" />
          <span className="truncate font-display text-xl font-semibold uppercase">Best Pool Hotels</span>
        </Link>
        <nav className="hidden items-center gap-7 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground lg:flex">
          <Link to="/" activeOptions={{ exact: true }} activeProps={active} className={linkCls}>Home</Link>
          <Link to="/rankings" activeProps={active} className={linkCls}>Rankings</Link>
          {shown.map((c) => (
            <Link key={c.slug} to="/$citySlug" params={{ citySlug: c.slug }} activeProps={active} className={linkCls}>
              {c.name}
            </Link>
          ))}
          {more.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger className="uppercase tracking-[0.18em] transition hover:text-foreground">
                More destinations ▾
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {more.map((c) => (
                  <DropdownMenuItem key={c.slug} asChild>
                    <Link to="/$citySlug" params={{ citySlug: c.slug }}>{c.name}</Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Link to="/about" activeProps={active} className={linkCls}>About</Link>
        </nav>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger aria-label="Open menu" className="shrink-0 rounded-md p-2 text-foreground lg:hidden">
            <Menu className="h-5 w-5" />
          </SheetTrigger>
          <SheetContent side="right" className="overflow-y-auto">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <nav className="mt-8 flex flex-col gap-4 text-base" onClick={() => setOpen(false)}>
              <Link to="/" activeOptions={{ exact: true }}>Home</Link>
              <Link to="/rankings">Rankings</Link>
              <p className="pt-2 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Destinations</p>
              {cities.map((c) => (
                <Link key={c.slug} to="/$citySlug" params={{ citySlug: c.slug }} className="pl-3 text-foreground/85">
                  {c.name}
                </Link>
              ))}
              <Link to="/about" className="pt-2">About</Link>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
