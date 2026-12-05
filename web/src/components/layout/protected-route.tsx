import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/auth";
import { Spinner } from "@radix-ui/themes";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { authenticated, loading } = useAuth();
  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size="3" />
      </div>
    );
  return authenticated ? <>{children}</> : <Navigate to="/login" replace />;
}
