import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Eye,
  Globe,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, parseError } from "@/lib/utils";
import { PageContainer, PageHeader } from "@/components/common/page-header";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import type { McpServer, Profile } from "@/lib/types";
import {
  Badge,
  Box,
  Button,
  Card,
  DropdownMenu,
  Flex,
  Heading,
  IconButton,
  Table,
  Text,
} from "@radix-ui/themes";

export default function ProfilesManagePage() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Profile | null>(null);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [profileResponse] = await Promise.all([
        api.get<{ profiles: Profile[] }>("/api/profiles"),
        api.get<{ profiles: Profile[] }>("/api/profiles/public"),
        api.get<{ servers: McpServer[] }>("/api/mcp/servers", { status: "published" }),
      ]);
      setProfiles(profileResponse.profiles ?? []);
    } catch (err) {
      setError(parseError(err) || "Failed to fetch data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  async function deleteProfile(profile: Profile) {
    try {
      await api.del(`/api/profiles/${profile.id}`);
      await loadProfiles();
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    } finally {
      setPendingDelete(null);
    }
  }

  async function toggleProfileState(profile: Profile) {
    const shouldReactivate = Number(profile.enabled_server_count ?? 0) === 0;
    try {
      setError("");
      await api.post(
        `/api/profiles/${profile.id}/${shouldReactivate ? "reactivate" : "deactivate"}`,
      );
      await loadProfiles();
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Manage Profiles"
        description="Organize your MCP server configurations into profiles"
        actions={
          <>
            <Button variant="outline" onClick={() => void loadProfiles()} disabled={loading}>
              <RefreshCw />
              Refresh
            </Button>
            <Button asChild>
              <Link to="/profiles/create">
                <Plus />
                Create Profile
              </Link>
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
          <Loader2 className="size-6 animate-spin" />
          Loading profiles...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-destructive/15 border-destructive/20 text-destructive rounded-md border p-4 text-sm"
        >
          {error}
        </div>
      ) : (
        <Card variant="classic" size="2">
          <div className="border-b px-6">
            <nav className="flex gap-4">
              <button
                type="button"
                className="border-primary text-primary -mb-px border-b-2 px-1 py-3 text-sm font-medium"
              >
                My Profiles ({profiles.length})
              </button>
            </nav>
          </div>
          <Flex direction="column" gap="2">
            <Heading as="h3" size="3">
              Your Profiles
            </Heading>
            <Text as="p" size="2" color="gray">
              Manage your profile configurations and server installations
            </Text>
          </Flex>
          <Box>
            {profiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-4 py-10 text-center">
                <Users className="text-muted-foreground mx-auto mb-1 h-12 w-12" />
                <div className="space-y-1">
                  <h3 className="font-semibold">No profiles yet</h3>
                  <p className="text-muted-foreground text-sm">
                    Create your first profile to organize your MCP server configurations.
                  </p>
                </div>
                <Button asChild>
                  <Link to="/profiles/create">
                    <Plus />
                    Create Profile
                  </Link>
                </Button>
              </div>
            ) : (
              <Table.Root>
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>Profile</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Servers</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Visibility</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Created</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell className="w-[70px]" />
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {profiles.map((profile) => {
                    const total = Number(profile.server_count ?? 0);
                    const active = Number(profile.enabled_server_count ?? 0);
                    return (
                      <Table.Row key={profile.id}>
                        <Table.Cell>
                          <Link
                            to={`/profiles/${profile.id}`}
                            className="text-primary cursor-pointer font-medium hover:underline"
                          >
                            {profile.name}
                          </Link>
                          {profile.description ? (
                            <p className="text-muted-foreground text-sm">{profile.description}</p>
                          ) : null}
                        </Table.Cell>
                        <Table.Cell>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="soft" color="gray">
                              {total} total
                            </Badge>
                            {active > 0 ? <Badge variant="solid">{active} active</Badge> : null}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <span className="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
                            {profile.is_public ? (
                              <>
                                <Globe className="size-4" />
                                Public
                              </>
                            ) : (
                              <>
                                <Lock className="size-4" />
                                Private
                              </>
                            )}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="text-muted-foreground text-sm">
                          {formatDate(profile.created_at)}
                        </Table.Cell>
                        <Table.Cell>
                          <DropdownMenu.Root>
                            <DropdownMenu.Trigger>
                              <IconButton variant="ghost" aria-label="Profile actions">
                                <MoreHorizontal />
                              </IconButton>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Content align="end">
                              <DropdownMenu.Item asChild>
                                <Link to={`/profiles/${profile.id}`}>
                                  <Eye />
                                  View Details
                                </Link>
                              </DropdownMenu.Item>
                              <DropdownMenu.Item asChild>
                                <Link to={`/profiles/${profile.id}/edit`}>
                                  <Pencil />
                                  Edit Profile
                                </Link>
                              </DropdownMenu.Item>
                              <DropdownMenu.Item onClick={() => void toggleProfileState(profile)}>
                                {Number(profile.enabled_server_count ?? 0) === 0 ? (
                                  <>
                                    <Power />
                                    Reactivate
                                  </>
                                ) : (
                                  <>
                                    <PowerOff />
                                    Deactivate
                                  </>
                                )}
                              </DropdownMenu.Item>
                              {profile.name !== "default" ? (
                                <>
                                  <DropdownMenu.Separator />
                                  <DropdownMenu.Item
                                    className="text-destructive"
                                    onClick={() => setPendingDelete(profile)}
                                  >
                                    <Trash2 />
                                    Delete
                                  </DropdownMenu.Item>
                                </>
                              ) : null}
                            </DropdownMenu.Content>
                          </DropdownMenu.Root>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            )}
          </Box>
        </Card>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete Profile"
        description={
          pendingDelete
            ? `Are you sure you want to delete the profile "${pendingDelete.name}"? This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (pendingDelete) await deleteProfile(pendingDelete);
        }}
      />
    </PageContainer>
  );
}
