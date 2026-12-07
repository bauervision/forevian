"use client";
import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X, User as UserIcon } from "lucide-react";
import { useAuth } from "@/app/providers/AuthProvider";
import { NAV_LINKS } from "@/lib/nav";
import ForevianLogo from "@/components/ForevianLogo";
import pkg from "../../package.json";

/* Helper: active link style */
function NavLink({
  href,
  children,
  onClick,
  active,
  className = "",
}: {
  href: string;
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  const base = "px-3 py-1.5 rounded-md transition-colors";
  const activeCls = "bg-cyan-500 text-gray-900";
  const normalCls = "text-white/90 hover:bg-white/10";

  return (
    <Link
      href={href}
      onClick={onClick}
      className={[base, active ? activeCls : normalCls, className].join(" ")}
    >
      {children}
    </Link>
  );
}

export default function Navbar() {
  const pathname = usePathname();
  const { user, loading, signOut } = useAuth();
  const [open, setOpen] = React.useState(false);
  const [hidden, setHidden] = React.useState(false);

  // Hide on scroll down, show on scroll up
  React.useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setHidden(y > lastY && y > 8);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close mobile menu when route changes
  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const visibleLinks = React.useMemo(
    () => NAV_LINKS.filter((l) => (l.requiresAuth ? !!user : true)),
    [user]
  );

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/dashboard") {
      return (
        pathname === "/dashboard" ||
        (pathname?.startsWith("/dashboard/spender") ?? false)
      );
    }
    return pathname?.startsWith(href) ?? false;
  };

  return (
    <>
      {/* Top bar */}
      <nav
        className={`fixed top-0 left-0 right-0 z-40 transition-transform duration-200 ${
          hidden ? "-translate-y-full" : "translate-y-0"
        }`}
      >
        <div className="w-full bg-gray-950/80 backdrop-blur border-b border-gray-800 pt-[env(safe-area-inset-top)]">
          <div className="mx-auto max-w-6xl h-14 px-4 flex items-center justify-between">
            {/* Brand */}
            <Link href="/" className="flex items-center gap-2 group">
              <ForevianLogo className="h-7 w-7 shrink-0" />
              <span className="font-semibold tracking-tight text-white">
                Forevian<span className="text-cyan-400"> Finance </span>
              </span>
              <span className="text-xs text-cyan-400/70">v{pkg.version}</span>
            </Link>

            {/* Desktop nav */}
            <div className="hidden md:flex items-center gap-1">
              {visibleLinks.map(({ href, label }) => (
                <NavLink key={href} href={href} active={isActive(href)}>
                  {label}
                </NavLink>
              ))}

              {/* Right side auth */}
              <div className="ml-2">
                {loading ? null : user ? (
                  <div className="flex items-center gap-2">
                    <Link
                      href="/profile"
                      className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 transition-colors"
                      title="Household & Profile"
                    >
                      <UserIcon className="h-4 w-4 text-cyan-300" />
                      <span className="text-sm text-white/90">
                        {user.email ?? "Account"}
                      </span>
                    </Link>
                    <button
                      onClick={() => signOut()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-red-500/40 text-red-300 hover:bg-red-900/20 cursor-pointer"
                      title="Sign out"
                    >
                      <LogOut className="h-4 w-4" />
                      <span className="text-sm">Sign out</span>
                    </button>
                  </div>
                ) : (
                  <Link
                    href="/login"
                    className="px-3 py-1.5 rounded-md bg-cyan-500 text-gray-900 font-semibold hover:bg-cyan-400"
                  >
                    Sign in / Join
                  </Link>
                )}
              </div>
            </div>

            {/* Mobile hamburger */}
            <button
              className="md:hidden inline-flex items-center justify-center h-9 w-9 rounded-md border border-white/20 text-white hover:bg-white/10"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile sheet + overlay */}
      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/70"
            onClick={() => setOpen(false)}
          />
          <div className="fixed top-0 left-0 right-0 z-50 h-screen w-full bg-gray-950/95 border-b border-gray-800 px-6 py-6 pt-[calc(1.5rem+env(safe-area-inset-top))]">
            <div className="flex items-center justify-between">
              <Link
                href="/"
                className="flex items-center gap-2"
                onClick={() => setOpen(false)}
              >
                <ForevianLogo className="h-7 w-7 shrink-0" />
                <span className="font-semibold tracking-tight text-white">
                  Forevian<span className="text-cyan-400"> Finance</span>
                </span>
              </Link>
              <button
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/20 text-white hover:bg-white/10"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="mt-8 flex flex-col items-end gap-4">
              {visibleLinks.map(({ href, label }) => (
                <NavLink
                  key={href}
                  href={href}
                  active={isActive(href)}
                  onClick={() => setOpen(false)}
                  className="text-lg px-4 py-2"
                >
                  {label}
                </NavLink>
              ))}

              {/* Auth area */}
              <div className="pt-4 flex flex-col items-end gap-3">
                {loading ? null : user ? (
                  <>
                    <NavLink
                      href="/profile"
                      active={isActive("/profile")}
                      onClick={() => setOpen(false)}
                      className="text-lg px-4 py-2 inline-flex items-center gap-2"
                    >
                      <UserIcon className="h-5 w-5" />
                      Household &amp; Profile
                    </NavLink>
                    <button
                      onClick={() => {
                        setOpen(false);
                        signOut();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-red-500/40 text-red-300 hover:bg-red-900/20"
                    >
                      <LogOut className="h-5 w-5" />
                      <span className="text-lg">Sign out</span>
                    </button>
                  </>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-cyan-500 text-gray-900 font-semibold hover:bg-cyan-400"
                  >
                    <UserIcon className="h-5 w-5" />
                    <span className="text-lg">Sign in / Join</span>
                  </Link>
                )}
              </div>
            </nav>
          </div>
        </>
      )}

      {/* Spacer under fixed bar */}
      <div className="h-[calc(3.5rem+env(safe-area-inset-top))]" />
    </>
  );
}
