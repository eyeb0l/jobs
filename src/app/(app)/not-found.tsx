import { LinkButton } from "@/components/ui";

export default function MissingRecord() {
  return (
    <section className="panel mx-auto mt-8 max-w-lg px-5 py-8 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Item not found</h1>
      <p className="mt-2 text-muted">This job or document may have been deleted. You can find saved documents on their job pages.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <LinkButton href="/jobs?view=all" variant="primary">All jobs</LinkButton>
        <LinkButton href="/applications">Applications</LinkButton>
      </div>
    </section>
  );
}
