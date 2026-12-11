import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions/auth";
import { ActionForm, PassphraseInput, SubmitButton } from "@/components/forms";
import { Field } from "@/components/ui";
import { hasValidSession, isSetUp } from "@/lib/auth";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (!isSetUp()) redirect("/setup");
  if (await hasValidSession()) redirect("/");
  return (
    <>
      <h1 className="text-[1.9rem] font-semibold tracking-[-0.025em]">Welcome back</h1>
      <p className="mt-2 text-muted">Enter your passphrase to continue.</p>
      <ActionForm action={loginAction} className="mt-8 flex flex-col gap-4">
        <Field label="Passphrase" htmlFor="passphrase">
          <PassphraseInput id="passphrase" name="passphrase" autoComplete="current-password" required autoFocus />
        </Field>
        <SubmitButton pendingText="Signing in…" className="w-full">
          Sign in
        </SubmitButton>
      </ActionForm>
    </>
  );
}
