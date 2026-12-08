import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signInOwner } from "../actions";
import { readEnv } from "../../../lib/env";
import { verifyOwnerSession } from "../../../lib/secret";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  "1": "That password did not match.",
  config: "Set OWNER_ACCESS_TOKEN before signing in.",
};

export default async function OwnerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const env = readEnv();
  const query = await searchParams;
  if (env.OWNER_ACCESS_TOKEN) {
    const jar = await cookies();
    const session = jar.get("collect_owner")?.value ?? "";
    if (verifyOwnerSession(session, env.OWNER_ACCESS_TOKEN)) redirect("/owner/pickup");
  }

  return (
    <main className="wrap">
      <article className="card">
        <p className="eyebrow">Collect</p>
        <h1>Shop owner</h1>
        <p className="lede">Sign in to mark a vehicle picked up.</p>
        {query.error && ERRORS[query.error] ? <p className="banner warn">{ERRORS[query.error]}</p> : null}
        <form action={signInOwner}>
          <label className="field" htmlFor="token">
            Password
          </label>
          <input id="token" name="token" type="password" autoComplete="current-password" required />
          <button type="submit">Sign in</button>
        </form>
      </article>
    </main>
  );
}
