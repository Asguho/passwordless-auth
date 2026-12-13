<script lang="ts">
  import { deleteSession, profile, signOut } from "../auth.remote.ts";
  import AuthFrame from "./AuthFrame.svelte";

  const account = $derived(await profile());
</script>

<AuthFrame title="Your profile" description={account.user.email}>
  <h2 class="font-semibold">Active sessions</h2>
  <ul class="mt-2 divide-y divide-slate-200">
    {#each account.sessions as session (session.id)}
      <li class="py-4">
        {#if session.id === account.user.sessionId}
          <strong class="text-sm font-medium text-indigo-700">This device</strong>
        {/if}
        <p class="mt-1 text-sm break-words">{session.userAgent}</p>
        <time class="text-xs text-slate-600" datetime={new Date(session.createdAt).toISOString()}>
          {new Date(session.createdAt).toUTCString()}
        </time>
        {#if session.id !== account.user.sessionId}
          {@const revoke = deleteSession.for(session.id)}
          <form {...revoke}>
            <input {...revoke.fields.id.as("hidden", session.id)} />
            <button
              type="submit"
              class="mt-2 py-2 text-sm font-medium text-red-700 hover:underline"
              disabled={revoke.pending > 0}
            >
              Revoke session
            </button>
          </form>
        {/if}
      </li>
    {/each}
  </ul>
  <form {...signOut}>
    <button
      class="mt-5 w-full rounded-lg border border-slate-300 px-4 py-3 font-medium hover:bg-slate-50"
      type="submit"
      disabled={signOut.pending > 0}
    >
      Sign out
    </button>
  </form>
</AuthFrame>
