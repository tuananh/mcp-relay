import { useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, Save, XCircle } from "lucide-react";
import { Callout } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { TextField } from "@radix-ui/themes";
import { Select } from "@radix-ui/themes";
import { Switch } from "@/components/tasks/ui";
import { api } from "@/lib/api";
import type { ModelProvider } from "@/lib/types";

export type ProviderType = ModelProvider["provider_type"];

export const PROVIDER_TYPE_LABELS: Record<ProviderType, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  bedrock: "AWS Bedrock",
  "openai-compatible": "OpenAI-Compatible",
};

export const MODEL_LABELS: Record<string, string> = {
  "claude-fable-5-2": "Claude Fable 5.2",
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-opus-5": "Claude Opus 5",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-haiku-5": "Claude Haiku 5",
  "claude-sonnet-4-6": "Claude Sonnet 4.6",
  "claude-opus-4-5": "Claude Opus 4.5",
  "claude-sonnet-4-5": "Claude Sonnet 4.5",
  "claude-haiku-4-5": "Claude Haiku 4.5",
  "claude-opus-4-1": "Claude Opus 4.1",
  "claude-sonnet-4-0": "Claude Sonnet 4",
  "gpt-6.2-astra": "GPT-6.2 Astra",
  "gpt-6.2-sol": "GPT-6.2 Sol",
  "gpt-6.1-sol": "GPT-6.1 Sol",
  "gpt-6.1-terra": "GPT-6.1 Terra",
  "gpt-6-astra": "GPT-6 Astra",
  "gpt-6-sol": "GPT-6 Sol",
  "gpt-6-luna": "GPT-6 Luna",
  "gpt-6-cyber": "GPT-6 Cyber",
  "gpt-5.6-terra": "GPT-5.6 Terra",
  "gpt-5.6-sol": "GPT-5.6 Sol",
  "gpt-5.6-luna": "GPT-5.6 Luna",
  "gpt-5.6-cyber": "GPT-5.6 Cyber",
  "gpt-5.5": "GPT-5.5",
  "gpt-5.5-pro": "GPT-5.5 Pro",
  "gpt-5.4": "GPT-5.4",
  "gpt-5.4-mini": "GPT-5.4 mini",
  "gpt-5.4-pro": "GPT-5.4 Pro",
  "gpt-5.2": "GPT-5.2",
  "gpt-5.2-pro": "GPT-5.2 Pro",
  "gpt-5.1": "GPT-5.1",
  "gpt-5": "GPT-5",
  "gpt-5-mini": "GPT-5 mini",
  "gpt-4.1": "GPT-4.1",
  o3: "o3",
  "o4-mini": "o4-mini",
  "gpt-4o": "GPT-4o",
  "gpt-4o-mini": "GPT-4o mini",
};

const ANTHROPIC_MODELS = [
  "claude-fable-5-2",
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-opus-5",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
  "claude-opus-4-5",
  "claude-sonnet-4-5",
  "claude-haiku-4-5",
];

const OPENAI_MODELS = [
  "gpt-6.2-astra",
  "gpt-6.2-sol",
  "gpt-6.1-sol",
  "gpt-6.1-terra",
  "gpt-6-astra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-6-cyber",
  "gpt-5.6-terra",
  "gpt-5.6-sol",
  "gpt-5.6-luna",
  "gpt-5.6-cyber",
  "gpt-5.5",
  "gpt-5.5-pro",
  "gpt-5.4",
  "gpt-5.4-mini",
  "gpt-5.4-pro",
  "gpt-5.2",
  "gpt-5.2-pro",
  "gpt-5.1",
  "gpt-5",
  "gpt-5-mini",
];

const REGIONS = [
  { value: "us-east-1", label: "US East (N. Virginia)" },
  { value: "us-west-2", label: "US West (Oregon)" },
  { value: "eu-west-1", label: "Europe (Ireland)" },
  { value: "eu-central-1", label: "Europe (Frankfurt)" },
  { value: "ap-southeast-1", label: "Asia Pacific (Singapore)" },
  { value: "ap-northeast-1", label: "Asia Pacific (Tokyo)" },
];

interface TypePreset {
  model: string;
  max_tokens: number;
  region?: string;
}

const PRESETS: Record<ProviderType, TypePreset> = {
  anthropic: { model: "claude-opus-5-5", max_tokens: 4096 },
  openai: { model: "gpt-5.5", max_tokens: 4096 },
  bedrock: {
    model: "anthropic.claude-sonnet-4-20250514-v1:0",
    max_tokens: 4096,
    region: "us-east-1",
  },
  "openai-compatible": { model: "gpt-4o", max_tokens: 4096 },
};

interface ValidationResult {
  valid: boolean;
  message: string;
  provider_response?: string;
  models?: string[];
}

function SecretInput({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor={id}>{label}</label>
      <TextField.Root
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      >
        <TextField.Slot side="right">
          <button
            type="button"
            aria-label={visible ? `Hide ${label}` : `Show ${label}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={() => setVisible((previous) => !previous)}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </TextField.Slot>
      </TextField.Root>
    </div>
  );
}

export function ModelProviderForm({
  provider,
  onSuccess,
  onCancel,
}: {
  provider?: ModelProvider | null;
  onSuccess: (provider: ModelProvider) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(provider);
  const initialType = provider?.provider_type ?? "anthropic";
  const preset = PRESETS[initialType];

  const [name, setName] = useState(provider?.name ?? "");
  const [providerType, setProviderType] = useState<ProviderType>(initialType);
  const [baseUrl, setBaseUrl] = useState(provider?.base_url ?? "");
  const [region, setRegion] = useState(provider?.settings?.region ?? preset.region ?? "us-east-1");
  const [model, setModel] = useState(provider?.settings?.model ?? preset.model);
  const [maxTokens, setMaxTokens] = useState(
    String(provider?.settings?.max_tokens ?? preset.max_tokens),
  );
  const [apiKey, setApiKey] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [updateSecrets, setUpdateSecrets] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const secretsRequired = !isEdit || updateSecrets;
  const usesApiKey = providerType !== "bedrock";
  const defaultModelOptions =
    providerType === "anthropic"
      ? ANTHROPIC_MODELS
      : providerType === "openai"
        ? OPENAI_MODELS
        : [];
  const modelOptions = discoveredModels.length > 0 ? discoveredModels : defaultModelOptions;

  const changeType = (nextType: ProviderType) => {
    setProviderType(nextType);
    const nextPreset = PRESETS[nextType];
    setModel(nextPreset.model);
    setMaxTokens(String(nextPreset.max_tokens));
    setRegion(nextPreset.region ?? "us-east-1");
    setBaseUrl("");
    setApiKey("");
    setAccessKey("");
    setSecretKey("");
    setSessionToken("");
    setUpdateSecrets(false);
    setValidation(null);
    setDiscoveredModels([]);
    setError(null);
  };

  const buildSettings = () => ({
    model: model.trim(),
    max_tokens: Number(maxTokens) || 4096,
    ...(providerType === "bedrock" && region ? { region } : {}),
  });

  const validateConfiguration = async () => {
    if (isEdit && !updateSecrets) {
      setValidation({ valid: true, message: "Validation skipped - not updating secrets" });
      return;
    }
    if (usesApiKey && !apiKey.trim()) {
      setValidation({ valid: false, message: "API key is required" });
      return;
    }
    if (providerType === "openai-compatible" && !baseUrl.trim()) {
      setValidation({ valid: false, message: "Base URL is required" });
      return;
    }
    if (providerType === "bedrock" && !region.trim()) {
      setValidation({ valid: false, message: "Region is required" });
      return;
    }
    if (!model.trim()) {
      setValidation({ valid: false, message: "Model is required" });
      return;
    }

    setValidating(true);
    try {
      const response = await api.post<ValidationResult>("/api/model-providers/validate", {
        provider_type: providerType,
        ...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
        settings: buildSettings(),
        secrets: {
          key: apiKey,
          access_key: accessKey,
          secret_key: secretKey,
          session_token: sessionToken,
        },
      });
      setValidation(response);
      if (response.valid && response.models && response.models.length > 0) {
        setDiscoveredModels(response.models);
        if (!response.models.includes(model.trim())) {
          setModel(response.models[0]);
        }
      } else if (!response.valid) {
        setDiscoveredModels([]);
      }
    } catch (caught) {
      setValidation({
        valid: false,
        message: caught instanceof Error ? caught.message : "Validation failed",
      });
    } finally {
      setValidating(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!name.trim() || !model.trim()) return;
    if (secretsRequired && usesApiKey && !apiKey.trim()) {
      setError("API key is required");
      return;
    }
    if (providerType === "openai-compatible" && !baseUrl.trim()) {
      setError("Base URL is required for OpenAI-compatible providers");
      return;
    }
    if (providerType === "bedrock" && !region.trim()) {
      setError("Region is required for Bedrock");
      return;
    }

    const body: Record<string, unknown> = {
      name: name.trim(),
      provider_type: providerType,
      ...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
      settings: buildSettings(),
    };
    if (secretsRequired) {
      body.secrets = usesApiKey
        ? { key: apiKey }
        : { access_key: accessKey, secret_key: secretKey, session_token: sessionToken };
    }

    setSubmitting(true);
    try {
      const response = isEdit
        ? await api.put<{ provider: ModelProvider }>(`/api/model-providers/${provider?.id}`, body)
        : await api.post<{ provider: ModelProvider }>("/api/model-providers", body);
      onSuccess(response.provider);
    } catch (caught) {
      const fallback = isEdit
        ? "Failed to update model provider"
        : "Failed to create model provider";
      setError(caught instanceof Error ? caught.message : fallback);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="space-y-5" onSubmit={(event) => void handleSubmit(event)}>
      {error ? (
        <Callout.Root role="alert" color="red">
          <Callout.Icon>
            <XCircle className="size-4" />
          </Callout.Icon>
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      ) : null}

      <div className="space-y-2">
        <label htmlFor="name">Provider Name</label>
        <TextField.Root
          id="name"
          value={name}
          disabled={isEdit || submitting}
          placeholder="e.g., my-anthropic-provider"
          onChange={(event) => setName(event.target.value)}
        />
        <p className="text-muted-foreground text-xs">
          {isEdit
            ? "Provider name cannot be changed after creation."
            : "A unique name for this provider."}
        </p>
      </div>

      <div className="space-y-2">
        <label htmlFor="provider-type">Provider Type</label>
        <Select.Root
          value={providerType}
          onValueChange={(value) => changeType(value as ProviderType)}
          disabled={isEdit || submitting}
        >
          <Select.Trigger id="provider-type" className="w-full" />
          <Select.Content>
            {(Object.entries(PROVIDER_TYPE_LABELS) as [ProviderType, string][]).map(
              ([value, label]) => (
                <Select.Item key={value} value={value}>
                  {label}
                </Select.Item>
              ),
            )}
          </Select.Content>
        </Select.Root>
        {isEdit ? (
          <p className="text-muted-foreground text-xs">
            Provider type cannot be changed after creation.
          </p>
        ) : null}
      </div>

      {isEdit ? (
        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="space-y-1">
            <p className="text-sm font-medium">Update API keys and secrets</p>
            <p className="text-muted-foreground text-xs">
              Check this box only if you need to change your API credentials. Your existing
              credentials will be kept if unchecked.
            </p>
          </div>
          <Switch
            checked={updateSecrets}
            onCheckedChange={setUpdateSecrets}
            aria-label="Update API keys and secrets"
          />
        </div>
      ) : null}

      {providerType === "openai-compatible" ? (
        <div className="space-y-2">
          <label htmlFor="base-url">Base URL</label>
          <TextField.Root
            id="base-url"
            value={baseUrl}
            placeholder="https://api.example.com/v1"
            onChange={(event) => setBaseUrl(event.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            The base URL for your OpenAI-compatible API endpoint.
          </p>
        </div>
      ) : null}

      {providerType === "bedrock" ? (
        <div className="space-y-2">
          <label htmlFor="region">AWS Region</label>
          <Select.Root value={region || undefined} onValueChange={setRegion}>
            <Select.Trigger id="region" placeholder="Select a region" className="w-full" />
            <Select.Content>
              {REGIONS.map((option) => (
                <Select.Item key={option.value} value={option.value}>
                  {option.label}
                </Select.Item>
              ))}
              {region && !REGIONS.some((option) => option.value === region) ? (
                <Select.Item value={region}>{region}</Select.Item>
              ) : null}
            </Select.Content>
          </Select.Root>
        </div>
      ) : null}

      {usesApiKey && secretsRequired ? (
        <SecretInput
          id="api-key"
          label="API Key"
          value={apiKey}
          placeholder={`Enter your ${PROVIDER_TYPE_LABELS[providerType]} API key`}
          onChange={setApiKey}
        />
      ) : null}

      {providerType === "bedrock" && secretsRequired ? (
        <div className="grid gap-4">
          <SecretInput
            id="access-key"
            label="Access Key ID"
            value={accessKey}
            placeholder="AKIA..."
            onChange={setAccessKey}
          />
          <SecretInput
            id="secret-key"
            label="Secret Access Key"
            value={secretKey}
            placeholder="Enter your AWS secret access key"
            onChange={setSecretKey}
          />
          <div className="space-y-2">
            <label htmlFor="session-token">Session Token (Optional)</label>
            <TextField.Root
              id="session-token"
              value={sessionToken}
              placeholder="For temporary credentials"
              onChange={(event) => setSessionToken(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <label htmlFor="model">Model</label>
        {providerType === "anthropic" || providerType === "openai" ? (
          <Select.Root value={model || undefined} onValueChange={setModel}>
            <Select.Trigger id="model" placeholder="Select a model" className="w-full" />
            <Select.Content>
              {model && !modelOptions.includes(model) ? (
                <Select.Item value={model}>{MODEL_LABELS[model] ?? model}</Select.Item>
              ) : null}
              {modelOptions.map((value) => (
                <Select.Item key={value} value={value}>
                  {MODEL_LABELS[value] ?? value}
                </Select.Item>
              ))}
            </Select.Content>
          </Select.Root>
        ) : (
          <TextField.Root
            id="model"
            value={model}
            placeholder={
              providerType === "bedrock"
                ? "e.g., anthropic.claude-sonnet-4-20250514-v1:0"
                : "e.g., gpt-4o"
            }
            onChange={(event) => setModel(event.target.value)}
          />
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor="max-tokens">Max Tokens</label>
        <TextField.Root
          id="max-tokens"
          type="number"
          min={1}
          max={100000}
          value={maxTokens}
          placeholder="4096"
          onChange={(event) => setMaxTokens(event.target.value)}
        />
      </div>

      <Button
        type="button"
        variant="outline"
        disabled={validating}
        onClick={() => void validateConfiguration()}
      >
        {validating ? <Loader2 className="size-4 animate-spin" /> : null}
        {validating ? "Testing..." : "Test Configuration"}
      </Button>

      {validation ? (
        <div
          className={`flex items-start gap-2 rounded-md border p-3 text-sm ${
            validation.valid
              ? "border-green-200 bg-green-50 text-green-800"
              : "border-destructive/30 bg-destructive/5 text-destructive"
          }`}
          role="status"
        >
          {validation.valid ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0" />
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="whitespace-pre-wrap break-words">{validation.message}</p>
            {validation.provider_response ? (
              <details>
                <summary className="cursor-pointer text-xs font-medium select-none hover:underline">
                  Show provider response
                </summary>
                <pre className="bg-background text-foreground border-border mt-2 max-h-64 overflow-auto rounded-md border p-2 font-mono text-xs whitespace-pre-wrap break-words">
                  {validation.provider_response}
                </pre>
              </details>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting || !name.trim() || !model.trim()}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {submitting
            ? isEdit
              ? "Updating..."
              : "Creating..."
            : isEdit
              ? "Update Provider"
              : "Create Provider"}
        </Button>
      </div>
    </form>
  );
}
