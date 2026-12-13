<script lang="ts">
  import { loginWithEmail } from "../auth.remote.ts";
  import AuthFrame from "./AuthFrame.svelte";
</script>

<AuthFrame
  title="Sign in"
  description="Enter your email and we’ll send you a six-digit code. New here? Verifying your email creates an account."
>
  <form {...loginWithEmail}>
    <label class="block text-sm font-medium" for="email">Email address</label>
    <input
      {...loginWithEmail.fields.email.as("email")}
      id="email"
      class="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 focus:outline-2 focus:outline-indigo-600"
      autocomplete="email"
      placeholder="you@example.com"
      maxlength="254"
      aria-describedby="email-errors"
      required
    />
    <div id="email-errors" role="alert" class="text-sm text-red-700">
      {#each loginWithEmail.fields.allIssues() ?? [] as issue}
        <p class="mt-2">{issue.message}</p>
      {/each}
    </div>
    <button
      class="mt-5 w-full rounded-lg bg-indigo-700 px-4 py-3 font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
      type="submit"
      disabled={loginWithEmail.pending > 0}
    >
      {loginWithEmail.pending ? "Sending…" : "Send code"}
    </button>
  </form>
</AuthFrame>
