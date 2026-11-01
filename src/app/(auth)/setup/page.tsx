import { redirect } from "next/navigation";
import { setupAction } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Field, Input } from "@/components/ui";
import { MIN_PASSPHRASE, isSetUp } from "@/lib/auth";

export const metadata = { title: "Set up" };

export default function SetupPage() {
  if (isSetUp()) redirect("/login");
  return (
    <>
      <h1 className="text-[1.9rem] font-semibold tracking-[-0.025em]">Set a passphrase</h1>
      <p className="mt-2 text-muted">
        This protects your CV, personal details and API keys. Everything is stored encrypted on this server, and only reachable over your
        tailnet.
      </p>
      <ActionForm action={setupAction} className="mt-8 flex flex-col gap-4">
        <Field label="Passphrase" htmlFor="passphrase" hint={`At least ${MIN_PASSPHRASE} characters. A few random words works well.`}>
          <Input id="passphrase" name="passphrase" type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE} required autoFocus />
        </Field>
        <Field label="Confirm passphrase" htmlFor="confirm">
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE} required />
        </Field>
        <SubmitButton pendingText="Setting up…" className="w-full">
          Continue
        </SubmitButton>
      </ActionForm>
    </>
  );
}
