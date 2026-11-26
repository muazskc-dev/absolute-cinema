import { useState, type FormEvent } from "react";
import { ClipboardPaste, Link2, Loader2, LogIn } from "lucide-react";

import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";

export function JoinRoomDialog() {
  const { closeDialog, joinByInvite } = useAppStore();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!value.trim()) {
      setError("Paste the invitation link.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);
    const outcome = await joinByInvite(value);
    if (!outcome.ok) {
      setError(outcome.message);
      setBusy(false);
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("The clipboard is empty.");
        return;
      }
      setValue(text.trim());
      setError(null);
    } catch {
      setError("Clipboard access was denied. Use Ctrl+V instead.");
    }
  };

  return (
    <Dialog
      title="Join a room"
      description="Paste the invitation link from the other participant."
      onClose={closeDialog}
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="join-code-form"
            variant="primary"
            disabled={busy}
            icon={
              busy ? (
                <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />
              ) : (
                <LogIn size={15} />
              )
            }
          >
            Join room
          </Button>
        </>
      }
    >
      <form
        id="join-code-form"
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        <Field
          label="Invitation link"
          htmlFor="join-code"
          error={error ?? undefined}
          hint="Looks like absolute-cinema://join?room=…&token=…"
        >
          <Input
            id="join-code"
            data-autofocus
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            placeholder="absolute-cinema://join?room=…"
            leading={<Link2 size={14} />}
            autoComplete="off"
            spellCheck={false}
            trailing={
              <button
                type="button"
                onClick={() => void pasteFromClipboard()}
                title="Paste from clipboard"
                aria-label="Paste from clipboard"
                className="grid size-7 place-items-center rounded text-ink-muted transition-colors duration-100 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <ClipboardPaste size={14} />
              </button>
            }
          />
        </Field>
      </form>
    </Dialog>
  );
}
