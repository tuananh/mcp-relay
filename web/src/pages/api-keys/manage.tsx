import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { Box, Card, Flex, Heading, Text } from "@radix-ui/themes";
import { Table } from "@radix-ui/themes";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { PageContainer } from "@/components/common/page-header";
import { api } from "@/lib/api";
import type { ApiKey } from "@/lib/types";

function formatDate(value?: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleDateString();
}

function keyStatus(key: ApiKey): {
  label: string;
  variant: "soft" | "outline";
} {
  if (key.is_expired) return { label: "Expired", variant: "soft" };
  if (key.expires_at) {
    const days = Math.ceil((new Date(key.expires_at).getTime() - Date.now()) / 86400000);
    if (days <= 30) return { label: "Expires Soon", variant: "soft" };
  }
  return { label: "Active", variant: "outline" };
}

export default function ApiKeysManagePage() {
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiKey | null>(null);

  const fetchApiKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<{ api_keys: ApiKey[] }>("/api/api-keys");
      setApiKeys(response.api_keys ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load API keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchApiKeys();
  }, [fetchApiKeys]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/api/api-keys/${deleteTarget.id}`);
      setApiKeys((previous) => previous.filter((key) => key.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to delete API key");
    }
  };

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold tracking-tight">API Keys</h2>
        <p className="text-muted-foreground text-sm">
          Manage your API keys for accessing your MCP Relay profiles from AI apps.
        </p>
      </div>
      <Button asChild>
        <Link to="/api-keys/create">
          <Plus className="size-4" />
          Create API Key
        </Link>
      </Button>
    </div>
  );

  if (loading) {
    return (
      <PageContainer>
        {header}
        <p className="text-muted-foreground py-16 text-center text-sm">Loading...</p>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      {header}

      {error ? (
        <div className="text-destructive flex items-center justify-center gap-2 py-8 text-sm">
          <span>Error: {error}</span>
          <Button variant="outline" size="1" onClick={() => void fetchApiKeys()}>
            Retry
          </Button>
        </div>
      ) : null}

      {!error ? (
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Heading as="h3" size="3">
              Your API Keys
            </Heading>
            <Text as="p" size="2" color="gray">
              {apiKeys.length === 0
                ? "You don't have any API keys yet. Create one to get started."
                : `You have ${apiKeys.length} API key${apiKeys.length !== 1 ? "s" : ""}.`}
            </Text>
          </Flex>
          <Box>
            {apiKeys.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                <p className="text-muted-foreground text-sm">No API keys found</p>
                <Button asChild variant="outline" size="1">
                  <Link to="/api-keys/create">Create your first API key</Link>
                </Button>
              </div>
            ) : (
              <Table.Root>
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>Name</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Scopes</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Created</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Last Used</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Expires</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell className="text-right">Actions</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {apiKeys.map((key) => {
                    const status = keyStatus(key);
                    return (
                      <Table.Row key={key.id}>
                        <Table.Cell className="font-medium">{key.name}</Table.Cell>
                        <Table.Cell>
                          <div className="flex flex-wrap gap-1">
                            {(key.scopes ?? []).length > 0 ? (
                              key.scopes.map((scope) => (
                                <Badge key={scope} variant="soft">
                                  {scope}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-muted-foreground text-xs">None</span>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="text-muted-foreground">
                          {formatDate(key.created_at)}
                        </Table.Cell>
                        <Table.Cell className="text-muted-foreground">
                          {formatDate(key.last_used_at)}
                        </Table.Cell>
                        <Table.Cell className="text-muted-foreground">
                          {formatDate(key.expires_at)}
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <Button
                            variant="soft"
                            color="red"
                            size="1"
                            aria-label={`Delete ${key.name}`}
                            onClick={() => setDeleteTarget(key)}
                          >
                            <Trash2 />
                            Delete
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            )}
          </Box>
        </Card>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete API Key"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}"? This action cannot be undone and will immediately revoke access for any applications using this key.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
      />
    </PageContainer>
  );
}
