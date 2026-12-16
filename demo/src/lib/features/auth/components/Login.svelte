<script lang="ts">
	import { requestCode } from '../auth.remote.ts';
</script>

<main class="flex min-h-screen items-center justify-center">
	<form {...requestCode}>
		<fieldset class="flex flex-col gap-4" disabled={requestCode.pending > 0}>
			<label class="text-sm" for="email">
				Email
				<input
					class="block border p-1"
					placeholder="test@example.com"
					autocomplete="email"
					{...requestCode.fields.email.as('email')}
				/>
			</label>
			{#each requestCode.fields.allIssues() ?? [] as issue (issue.message)}
				<p class="text-sm text-red-600">{issue.message}</p>
			{/each}
			<button type="submit" class="bg-primary">Submit</button>
		</fieldset>
	</form>
</main>
