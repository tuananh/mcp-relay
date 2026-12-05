import { Loader2, ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Box, Card, Flex, Heading, Text } from "@radix-ui/themes";
import { PageContainer } from "@/components/common/page-header";
import { ModelProviderForm } from "@/components/model-providers/provider-form";
import { useAuth } from "@/contexts/auth";
import { CAPABILITIES, useRBAC } from "@/contexts/rbac";

export default function ModelProvidersCreatePage() {
  const navigate = useNavigate();
  const { loading: authLoading } = useAuth();
  const { loading: rbacLoading, hasCapability } = useRBAC();

  if (authLoading || rbacLoading) {
    return (
      <PageContainer>
        <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
          <Loader2 className="size-5 animate-spin" />
          Loading...
        </div>
      </PageContainer>
    );
  }

  if (!hasCapability(CAPABILITIES.MANAGE_MODEL_PROVIDERS)) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
          <div className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
            <ShieldAlert className="size-6" />
          </div>
          <h3 className="text-lg font-semibold">Access Denied</h3>
          <p className="text-muted-foreground text-sm">
            You don&apos;t have permission to manage model providers.
          </p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Create Model Provider</h1>
        <p className="text-muted-foreground text-sm">
          Add a new AI model provider to your account to start using AI models in your MCP profiles.
        </p>
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Provider Configuration
          </Heading>
          <Text as="p" size="2" color="gray">
            Add a new AI model provider to your account.
          </Text>
        </Flex>
        <Box>
          <ModelProviderForm
            onSuccess={() => navigate("/model-providers/manage")}
            onCancel={() => navigate("/model-providers/manage")}
          />
        </Box>
      </Card>
    </PageContainer>
  );
}
