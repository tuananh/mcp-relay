import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Loader2, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { PageContainer } from "@/components/common/page-header";
import {
  MODEL_LABELS,
  ModelProviderForm,
  PROVIDER_TYPE_LABELS,
} from "@/components/model-providers/provider-form";
import { useAuth } from "@/contexts/auth";
import { CAPABILITIES, useRBAC } from "@/contexts/rbac";
import { api } from "@/lib/api";
import type { ModelProvider } from "@/lib/types";
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Dialog,
  Flex,
  Heading,
  Table,
  Text,
} from "@radix-ui/themes";

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString();
}

export default function ModelProvidersManagePage() {
  const { loading: authLoading } = useAuth();
  const { loading: rbacLoading, hasCapability } = useRBAC();
  const allowed = hasCapability(CAPABILITIES.MANAGE_MODEL_PROVIDERS);

  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ModelProvider | null>(null);
  const [deleting, setDeleting] = useState<ModelProvider | null>(null);

  const fetchProviders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<{ providers: ModelProvider[] }>("/api/model-providers");
      setProviders(response.providers ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load model providers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || rbacLoading || !allowed) {
      if (!allowed && !authLoading && !rbacLoading) setLoading(false);
      return;
    }
    void fetchProviders();
  }, [authLoading, rbacLoading, allowed, fetchProviders]);

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await api.del(`/api/model-providers/${deleting.id}`);
      setDeleting(null);
      await fetchProviders();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to delete model provider");
    }
  };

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

  if (!allowed) {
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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="text-2xl font-bold tracking-tight">Model Providers</h2>
        <Button asChild>
          <Link to="/model-providers/create">
            <Plus className="size-4" />
            Add Provider
          </Link>
        </Button>
      </div>

      {loading ? (
        <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
          <Loader2 className="size-5 animate-spin" />
          Loading providers...
        </div>
      ) : (
        <div className="space-y-4">
          {error ? (
            <Callout.Root role="alert" color="red">
              <Callout.Icon>
                <AlertCircle className="size-4" />
              </Callout.Icon>
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          {!error && providers.length === 0 ? (
            <Card variant="classic" size="2">
              <Box className="flex flex-col items-center gap-3 py-10 text-center">
                <p className="text-muted-foreground text-sm">No model providers configured yet.</p>
                <Button asChild>
                  <Link to="/model-providers/create">
                    <Plus className="size-4" />
                    Add Your First Provider
                  </Link>
                </Button>
              </Box>
            </Card>
          ) : (
            <Card variant="classic" size="2">
              <Flex direction="column" gap="2">
                <Heading as="h3" size="3">
                  Configured Providers
                </Heading>
                <Text as="p" size="2" color="gray">
                  Manage the AI model providers available to your profiles and tasks.
                </Text>
              </Flex>
              <Box>
                <Table.Root>
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>Name</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Model</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Base URL</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Max Tokens</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>Created</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell className="text-right">
                        Actions
                      </Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {providers.map((provider) => {
                      const modified =
                        provider.modified_at && provider.modified_at !== provider.created_at;
                      return (
                        <Table.Row key={provider.id}>
                          <Table.Cell className="font-medium">{provider.name}</Table.Cell>
                          <Table.Cell>
                            <Badge variant="outline">
                              {PROVIDER_TYPE_LABELS[provider.provider_type]}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell>
                            <Badge variant="soft" color="gray">
                              {provider.settings?.model
                                ? (MODEL_LABELS[provider.settings.model] ?? provider.settings.model)
                                : "—"}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell className="text-muted-foreground max-w-[220px] truncate text-xs">
                            {provider.base_url || "Default endpoint"}
                          </Table.Cell>
                          <Table.Cell className="text-muted-foreground text-xs">
                            {typeof provider.settings?.max_tokens === "number"
                              ? provider.settings.max_tokens
                              : "—"}
                          </Table.Cell>
                          <Table.Cell className="text-muted-foreground text-xs">
                            <div>{formatDate(provider.created_at)}</div>
                            {modified ? (
                              <div>Modified: {formatDate(provider.modified_at)}</div>
                            ) : null}
                          </Table.Cell>
                          <Table.Cell className="text-right">
                            <div className="flex flex-wrap items-center justify-end gap-5">
                              <Button
                                variant="soft"
                                color="gray"
                                size="1"
                                aria-label={`Edit ${provider.name}`}
                                onClick={() => setEditing(provider)}
                              >
                                <Pencil />
                                Edit
                              </Button>
                              <Button
                                variant="soft"
                                color="red"
                                size="1"
                                aria-label={`Delete ${provider.name}`}
                                onClick={() => setDeleting(provider)}
                              >
                                <Trash2 />
                                Delete
                              </Button>
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Root>
              </Box>
            </Card>
          )}
        </div>
      )}

      <Dialog.Root open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <Dialog.Content className="max-h-[85vh] max-w-lg overflow-y-auto">
          {editing ? (
            <>
              <Flex direction="column" gap="2">
                <Dialog.Title>Edit Model Provider</Dialog.Title>
                <Dialog.Description>Update your model provider configuration.</Dialog.Description>
              </Flex>
              <ModelProviderForm
                key={editing.id}
                provider={editing}
                onCancel={() => setEditing(null)}
                onSuccess={() => {
                  setEditing(null);
                  void fetchProviders();
                }}
              />
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Root>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete Model Provider"
        description={
          deleting
            ? `Are you sure you want to delete "${deleting.name}"? This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
      />
    </PageContainer>
  );
}
