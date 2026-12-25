import { useId, useRef, useState } from "react";
import { Settings } from "lucide-react";

import { initial } from "../../lib/format";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { Input } from "../ui/Input";
import { Popover } from "../ui/Popover";

/** The profile avatar: hover or focus peeks at the name, a click edits it. */
export function ProfileMenu() {
  const { me, renameMe, navigate } = useAppStore();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const peekId = useId();
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!me) return null;

  const trimmed = name.trim();
  const changed = trimmed !== "" && trimmed !== me.displayName;

  const toggle = () => {
    setPeek(false);
    if (!open) {
      setName(me.displayName);
      setError(null);
    }
    setOpen(!open);
  };

  const save = async () => {
    if (busy || !changed) return;
    setBusy(true);
    setError(null);
    const result = await renameMe(name);
    setBusy(false);
    if (result.ok) {
      setOpen(false);
      anchorRef.current?.focus();
    } else setError(result.message);
  };

  return (
    <div className="relative">
      <button
        ref={anchorRef}
        type="button"
        onClick={toggle}
        onPointerEnter={() => setPeek(true)}
        onPointerLeave={() => setPeek(false)}
        onFocus={() => setPeek(true)}
        onBlur={() => setPeek(false)}
        aria-label="Profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={peek && !open ? peekId : undefined}
        className="grid size-8 place-items-center rounded-full bg-surface-3 text-[12px] font-medium text-ink transition-colors duration-100 hover:bg-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {initial(me.displayName)}
      </button>

      {peek && !open ? (
        <div
          id={peekId}
          role="tooltip"
          className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-max max-w-[260px] rounded-lg border border-line bg-surface-2 px-3 py-2 shadow-[0_16px_40px_rgba(0,0,0,0.6)]"
        >
          <p className="truncate text-[13px] font-medium text-ink">{me.displayName}</p>
          <p className="text-[11px] text-ink-secondary">Edit profile</p>
        </div>
      ) : null}

      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} label="Profile">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <h2 className="text-[14px] font-medium text-ink">Your profile</h2>
          <div className="mt-3">
            <Field label="Your name" htmlFor="profile-name" hint="Your partner sees this name.">
              <Input
                id="profile-name"
                data-autofocus
                autoComplete="off"
                maxLength={40}
                value={name}
                invalid={error !== null}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </div>
          {error ? (
            <p role="alert" className="mt-2 text-[12px] text-ink">
              {error}
            </p>
          ) : null}
          <div className="mt-4 flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              pill
              icon={<Settings size={14} />}
              onClick={() => {
                setOpen(false);
                navigate({ kind: "settings" });
              }}
            >
              All settings
            </Button>
            <Button type="submit" variant="primary" size="sm" pill loading={busy} disabled={!changed}>
              Save
            </Button>
          </div>
        </form>
      </Popover>
    </div>
  );
}
