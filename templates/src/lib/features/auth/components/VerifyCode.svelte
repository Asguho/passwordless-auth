<script lang="ts">
  import { resolve } from "$app/paths";
  import { dev } from "$app/env";
  import { verifyOTPForm } from "../auth.remote.ts";
  import AuthFrame from "./AuthFrame.svelte";
</script>

<AuthFrame
  title="Check your email"
  description="Enter the code in this browser within five minutes."
>
  <form {...verifyOTPForm}>
    <label class="block text-sm font-medium" for="code">Sign-in code</label>
    <input
      {...verifyOTPForm.fields._code.as("text")}
      id="code"
      class="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center font-mono text-2xl tracking-[0.3em] focus:outline-2 focus:outline-indigo-600"
      inputmode="numeric"
      autocomplete="one-time-code"
      pattern={"[0-9]{6}"}
      maxlength="6"
      aria-describedby="code-errors"
      required
    />
    <div id="code-errors" role="alert" class="text-sm text-red-700">
      {#each verifyOTPForm.fields.allIssues() ?? [] as issue}
        <p class="mt-2">{issue.message}</p>
      {/each}
    </div>
    <button
      class="mt-5 w-full rounded-lg bg-indigo-700 px-4 py-3 font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
      type="submit"
      disabled={verifyOTPForm.pending > 0}
    >
      {verifyOTPForm.pending ? "Verifying…" : "Verify and sign in"}
    </button>
  </form>
  <a
    class="mt-5 block text-center text-sm font-medium text-indigo-700 hover:underline"
    href={resolve("/login")}
  >
    Request a new code or change email
  </a>
  {#if dev}
    <p class="mt-5 text-sm text-slate-600">
      Using local delivery? Find the code in the dev server terminal.
    </p>
  {/if}
</AuthFrame>
