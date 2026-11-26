import { useState } from "react";
import { ArrowRight } from "lucide-react";

import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";

/** First launch: ask for the name the partner will see. */
export function NameGate() {
  const { chooseName } = useAppStore();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    const result = await chooseName(name);
    if (result.ok) return;
    setError(result.message);
    setBusy(false);
  };

  return (
    <main className="grid h-full place-items-center bg-canvas px-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="w-full max-w-[360px]"
      >
        <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-ink-secondary">
          Absolute Cinema
        </p>
        <h1 className="mt-3 text-[28px] font-[650] tracking-[-0.02em] text-ink">
          What should we call you?
        </h1>
        <div className="mt-6">
          <Field label="Your name" htmlFor="display-name" hint="Your partner sees this name.">
            <Input
              id="display-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-[12px] text-ink">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          pill
          fullWidth
          className="mt-5"
          loading={busy}
          trailingIcon={<ArrowRight size={15} />}
          disabled={!name.trim()}
        >
          {error ? "Try again" : "Continue"}
        </Button>
      </form>
    </main>
  );
}
