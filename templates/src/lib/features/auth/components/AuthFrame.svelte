<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, description, children }: { title: string; description: string; children: Snippet } =
    $props();
</script>

<main class="grid min-h-svh place-items-center bg-slate-50 px-5 py-12 text-slate-950">
  <section class="w-full max-w-md rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-200 sm:p-10">
    <svg
      aria-hidden="true"
      class="mb-7 size-11 rounded-xl bg-indigo-50 p-2.5 text-indigo-700"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      viewBox="0 0 24 24"
    >
      <rect x="2" y="5" width="20" height="14" rx="3"></rect>
      <path d="m3 7 9 6 9-6"></path>
    </svg>
    <h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
    <p class="mt-2 mb-7 text-sm leading-6 break-words text-slate-600">{description}</p>
    {@render children()}
  </section>
</main>
