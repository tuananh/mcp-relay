import { useState, type ReactNode } from "react";
import { AlertDialog, Button, Flex } from "@radix-ui/themes";

type ConfirmVariant = "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
type ConfirmSize = "default" | "sm" | "lg" | "icon";

function buttonVariant(variant: ConfirmVariant) {
  if (variant === "default" || variant === "destructive") return "solid" as const;
  if (variant === "secondary") return "soft" as const;
  if (variant === "link") return "ghost" as const;
  return variant;
}

function buttonSize(size: ConfirmSize) {
  if (size === "sm") return "1" as const;
  if (size === "lg") return "3" as const;
  return "2" as const;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Continue",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Content maxWidth="450px">
        <Flex direction="column" gap="4">
          <AlertDialog.Title>{title}</AlertDialog.Title>
          {description ? <AlertDialog.Description>{description}</AlertDialog.Description> : null}
          {children}
          <Flex gap="3" justify="end" mt="2">
            <AlertDialog.Cancel disabled={busy}>
              <Button variant="soft" color="gray" disabled={busy}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action disabled={busy}>
              <Button
                color={destructive ? "red" : undefined}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onConfirm();
                    onOpenChange(false);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Working…" : confirmLabel}
              </Button>
            </AlertDialog.Action>
          </Flex>
        </Flex>
      </AlertDialog.Content>
    </AlertDialog.Root>
  );
}

export function ConfirmButton({
  title,
  description,
  onConfirm,
  children,
  destructive = true,
  confirmLabel,
  variant = "ghost",
  size = "sm",
}: {
  title: string;
  description?: string;
  onConfirm: () => void | Promise<void>;
  children: ReactNode;
  destructive?: boolean;
  confirmLabel?: string;
  variant?: ConfirmVariant;
  size?: ConfirmSize;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={buttonVariant(variant)}
        size={buttonSize(size)}
        color={variant === "destructive" ? "red" : undefined}
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        destructive={destructive}
        confirmLabel={confirmLabel ?? (destructive ? "Delete" : "Continue")}
        onConfirm={onConfirm}
      />
    </>
  );
}
