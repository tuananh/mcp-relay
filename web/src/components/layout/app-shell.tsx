import { useState, type ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { IconButton } from "@radix-ui/themes";
import { Separator } from "@radix-ui/themes";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen p-0 md:p-3">
      <div className="bg-background/85 supports-[backdrop-filter]:bg-background/75 flex min-h-screen overflow-hidden border-0 backdrop-blur-sm md:min-h-[calc(100vh-1.5rem)] md:rounded-xl md:border">
        {/* Mobile sidebar */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label="Close navigation"
              className="absolute inset-0 bg-black/40"
              onClick={() => setMobileOpen(false)}
            />
            <div className="bg-sidebar relative z-50 h-full w-72 shadow-xl">
              <AppSidebar collapsed={false} />
            </div>
          </div>
        ) : null}

        <div className="hidden md:block">
          <AppSidebar collapsed={collapsed} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center gap-2 border-b px-2 md:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <IconButton
                variant="ghost"
                aria-label="Toggle navigation"
                onClick={() => {
                  if (window.matchMedia("(min-width: 768px)").matches) {
                    setCollapsed((value) => !value);
                  } else {
                    setMobileOpen(true);
                  }
                }}
              >
                <PanelLeft className="size-4" />
              </IconButton>
              <Separator orientation="vertical" className="mr-2 h-4" />
              <Breadcrumbs />
            </div>
            <div className="ml-auto shrink-0">
              <ThemeToggle />
            </div>
          </header>

          <main className={cn("flex min-h-0 flex-1 flex-col")}>{children}</main>

          <footer className="mt-auto py-4">
            <p className="text-muted-foreground/60 text-center text-xs">
              ©{" "}
              <a href="/" className="hover:text-muted-foreground transition-colors">
                MCP Relay
              </a>
            </p>
          </footer>
        </div>
      </div>
    </div>
  );
}
