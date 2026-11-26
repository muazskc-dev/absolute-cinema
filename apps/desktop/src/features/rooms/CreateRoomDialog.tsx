import { useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";

import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { Notice } from "../../components/ui/Notice";

const NAME_MIN = 2;
const NAME_MAX = 48;

export function CreateRoomDialog() {
  const { closeDialog, createRoom } = useAppStore();
  const [name, setName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const trimmedName = name.trim();
  const nameInvalid =
    trimmedName.length < NAME_MIN || trimmedName.length > NAME_MAX;
  const nameError =
    submitted && nameInvalid
      ? `Enter a room name between ${NAME_MIN} and ${NAME_MAX} characters.`
      : undefined;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (nameInvalid || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await createRoom({ name: trimmedName });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Could not create the room.");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Create a room"
      description="A private two-person space. Share its invitation link with the other participant."
      onClose={closeDialog}
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-room-form"
            variant="primary"
            disabled={busy}
            icon={
              busy ? (
                <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Plus size={15} />
              )
            }
          >
            Create room
          </Button>
        </>
      }
    >
      <form
        id="create-room-form"
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-5"
      >
        <Field
          label="Room name"
          htmlFor="create-room-name"
          error={nameError}
          hint={`${NAME_MIN}–${NAME_MAX} characters.`}
        >
          <Input
            id="create-room-name"
            data-autofocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Private Cinema"
            maxLength={NAME_MAX}
            autoComplete="off"
          />
        </Field>

        <div className="flex items-center justify-between gap-4 rounded-md border border-line-subtle bg-surface-1 px-3 py-2.5">
          <div>
            <p className="text-[12px] font-medium text-ink">Participants</p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              Two people per room.
            </p>
          </div>
          <span className="font-mono text-[11px] text-ink-secondary">2 max</span>
        </div>

        {failure ? <Notice title="Could not create the room">{failure}</Notice> : null}
      </form>
    </Dialog>
  );
}
