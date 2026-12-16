<script lang="ts">
  import { register } from "../auth.remote.ts";
</script>

<main class="flex min-h-screen items-center justify-center">
  <form {...register}>
    <fieldset class="flex flex-col gap-4" disabled={register.pending > 0}>
      <legend class="mb-4 text-2xl">Complete your profile</legend>
      <label class="text-sm">
        Name
        <input class="block border p-1" autocomplete="name" required maxlength="100"
          {...register.fields.name.as("text")} />
      </label>
      {#each register.fields.allIssues() as issue (issue.message)}
        <p class="text-sm text-red-600">{issue.message}</p>
      {/each}
      <button type="submit">Create account</button>
    </fieldset>
  </form>
</main>
