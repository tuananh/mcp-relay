import { useState, type FormEvent } from "react";
import { AlertTriangle, Check, KeyRound, Loader2, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageContainer } from "@/components/common/page-header";
import { CopyButton, Switch } from "@/components/tasks/ui";
import { api } from "@/lib/api";
import type { ApiKey } from "@/lib/types";
import {
  Box,
  Button,
  Callout,
  Card,
  Checkbox,
  Dialog,
  Flex,
  Heading,
  Text,
  TextField,
} from "@radix-ui/themes";

interface FormErrors {
  name?: string;
  expirationDate?: string;
  api?: string;
}

export default function ApiKeysCreatePage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<{ read: boolean; write: boolean }>({
    read: true,
    write: false,
  });
  const [expirationDate, setExpirationDate] = useState("");
  const [neverExpires, setNeverExpires] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [successOpen, setSuccessOpen] = useState(false);
  const [apiKey, setApiKey] = useState<ApiKey | null>(null);

  const toggleScope = (scope: "read" | "write", checked: boolean) => {
    setScopes((previous) => ({ ...previous, [scope]: checked }));
  };

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    if (!name.trim()) next.name = "API Key name is required";
    if (!neverExpires) {
      if (!expirationDate) {
        next.expirationDate = "Expiration date is required when not set to never expire";
      } else {
        const expiry = new Date(expirationDate);
        if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
          next.expirationDate = "Expiration date must be in the future";
        }
      }
    }
    return next;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validate();
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.expirationDate) return;

    const selectedScopes = Object.entries(scopes)
      .filter(([, enabled]) => enabled)
      .map(([scope]) => scope);

    setSubmitting(true);
    try {
      const response = await api.post<{ api_key: ApiKey }>("/api/api-keys", {
        name: name.trim(),
        scopes: selectedScopes,
        expires_at: neverExpires || !expirationDate ? null : new Date(expirationDate).toISOString(),
      });
      setApiKey(response.api_key);
      setSuccessOpen(true);
    } catch (caught) {
      setErrors((previous) => ({
        ...previous,
        api: caught instanceof Error ? caught.message : "Failed to create API key",
      }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Create API Key</h1>
        <p className="text-muted-foreground text-sm">
          Generate a new API key for accessing your MCP Relay profiles from AI apps.
        </p>
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            API Key Details
          </Heading>
          <Text as="p" size="2" color="gray">
            Provide a name and expiration settings for your new API key.
          </Text>
        </Flex>
        <Box>
          <form className="space-y-6" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <label htmlFor="name">API Key Name</label>
              <TextField.Root
                id="name"
                value={name}
                placeholder="e.g., Production API Key"
                aria-invalid={Boolean(errors.name)}
                onChange={(event) => {
                  setName(event.target.value);
                  if (errors.name) setErrors((previous) => ({ ...previous, name: undefined }));
                }}
              />
              {errors.name ? <p className="text-destructive text-sm">{errors.name}</p> : null}
            </div>

            <div className="space-y-2">
              <label>Scopes</label>
              <div className="flex flex-wrap gap-6">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="scope-read"
                    aria-label="Read"
                    checked={scopes.read}
                    onCheckedChange={(checked) => toggleScope("read", checked === true)}
                  />
                  <label htmlFor="scope-read" className="font-normal">
                    Read
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="scope-write"
                    aria-label="Write"
                    checked={scopes.write}
                    onCheckedChange={(checked) => toggleScope("write", checked === true)}
                  />
                  <label htmlFor="scope-write" className="font-normal">
                    Write
                  </label>
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                Read keys can access data; write keys can also create and modify resources.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <label htmlFor="neverExpires">Never expires</label>
                  <p className="text-muted-foreground text-xs">
                    Leave enabled if this key should not expire automatically.
                  </p>
                </div>
                <Switch
                  id="neverExpires"
                  checked={neverExpires}
                  onCheckedChange={(checked) => {
                    setNeverExpires(checked);
                    if (checked)
                      setErrors((previous) => ({ ...previous, expirationDate: undefined }));
                  }}
                  aria-label="Never expires"
                />
              </div>

              {!neverExpires ? (
                <div className="space-y-2">
                  <label htmlFor="expirationDate">Expiration Date</label>
                  <TextField.Root
                    id="expirationDate"
                    type="datetime-local"
                    value={expirationDate}
                    aria-invalid={Boolean(errors.expirationDate)}
                    onChange={(event) => {
                      setExpirationDate(event.target.value);
                      if (errors.expirationDate) {
                        setErrors((previous) => ({ ...previous, expirationDate: undefined }));
                      }
                    }}
                  />
                  {errors.expirationDate ? (
                    <p className="text-destructive text-sm">{errors.expirationDate}</p>
                  ) : null}
                </div>
              ) : null}
            </div>

            {errors.api ? (
              <Callout.Root role="alert" color="red">
                <Callout.Icon>
                  <AlertTriangle className="size-4" />
                </Callout.Icon>
                <Callout.Text>{errors.api}</Callout.Text>
              </Callout.Root>
            ) : null}

            <div>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                {submitting ? "Creating..." : "Create API Key"}
              </Button>
            </div>
          </form>
        </Box>
      </Card>

      <Dialog.Root open={successOpen} onOpenChange={setSuccessOpen}>
        <Dialog.Content>
          <Flex direction="column" gap="2">
            <Dialog.Title className="flex items-center gap-2">
              <Check className="size-5" />
              API Key Created Successfully
            </Dialog.Title>
            <Dialog.Description>
              This is your new API key. Copy it now - you won&apos;t be able to see it again.
            </Dialog.Description>
          </Flex>

          <div className="space-y-2">
            <label htmlFor="new-api-key" className="sr-only">
              API Key
            </label>
            <div className="flex items-center gap-2">
              <TextField.Root
                id="new-api-key"
                readOnly
                value={apiKey?.key ?? ""}
                className="font-mono text-xs"
              />
              <CopyButton value={apiKey?.key ?? ""} label="" />
            </div>
            <div className="bg-muted/60 flex items-start gap-2 rounded-md p-3 text-xs">
              <KeyRound className="mt-0.5 size-4 shrink-0" />
              <span>
                Store this key securely. It cannot be shown again after you close this dialog.
              </span>
            </div>
          </div>

          <Flex justify="end" gap="3" mt="4" className="sm:justify-start">
            <Button
              variant="soft"
              onClick={() => {
                setSuccessOpen(false);
                navigate("/api-keys/manage");
              }}
            >
              Continue to Manage API Keys
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </PageContainer>
  );
}
