import { CircleAlert } from "lucide-react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/auth";
import { Callout } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { Box, Card, Flex, Text } from "@radix-ui/themes";
import { Spinner } from "@radix-ui/themes";

export default function LoginPage() {
  const { authenticated, loading, login } = useAuth();
  const [searchParams] = useSearchParams();
  const error = searchParams.get("error");
  const message = searchParams.get("message");

  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size="3" />
      </div>
    );
  if (authenticated) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card variant="classic" size="2" className="w-full max-w-md">
        <Flex direction="column" gap="2" className="items-center gap-4 text-center">
          <div className="flex items-center justify-center gap-3">
            <img src="/logo.png" alt="MCP Relay" className="h-16 w-auto" />
            <span className="text-3xl font-bold tracking-tight">RELAY</span>
          </div>
          <Text as="p" size="2" color="gray" className="text-center">
            Sign in to your MCP control plane
          </Text>
        </Flex>
        <Box className="space-y-4">
          {error && message ? (
            <Callout.Root role="alert" color="red" className="mb-4">
              <Callout.Icon>
                <CircleAlert className="size-4" />
              </Callout.Icon>
              <Callout.Text>{message}</Callout.Text>
            </Callout.Root>
          ) : null}
          <Button size="3" className="w-full" onClick={login}>
            Sign in with SSO
          </Button>
          <p className="text-muted-foreground text-center text-sm">
            © {new Date().getFullYear()}{" "}
            <a href="/" className="underline underline-offset-4">
              MCP Relay
            </a>
          </p>
        </Box>
      </Card>
    </div>
  );
}
