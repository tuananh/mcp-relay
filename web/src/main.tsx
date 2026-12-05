import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { router } from "@/app";
import { AuthProvider } from "@/contexts/auth";
import { RBACProvider } from "@/contexts/rbac";
import { OAuthClientCredentialsProvider } from "@/contexts/oauth-credentials";
import { Theme } from "@radix-ui/themes";
import { ThemeProvider } from "@/contexts/theme";
import "@/index.css";
import "@radix-ui/themes/styles.css";
import "@/radix.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

createRoot(rootElement).render(
  <StrictMode>
    <Theme
      appearance="inherit"
      accentColor="gray"
      hasBackground={false}
      style={{ minHeight: 0, fontFamily: "inherit" }}
    >
      <ThemeProvider>
        <AuthProvider>
          <RBACProvider>
            <OAuthClientCredentialsProvider>
              <RouterProvider router={router} />
            </OAuthClientCredentialsProvider>
          </RBACProvider>
        </AuthProvider>
      </ThemeProvider>
    </Theme>
  </StrictMode>,
);
