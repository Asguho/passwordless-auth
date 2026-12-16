<script lang="ts">
	import { loginWithEmail } from '../auth.remote.ts';
</script>

<main class="flex min-h-screen items-center justify-center">
	<form {...loginWithEmail}>
		<fieldset class="flex flex-col gap-4" disabled={loginWithEmail.pending > 0}>
			<label class="text-sm" for="email">
				Email
				<input
					class="block border p-1"
					placeholder="test@example.com"
					autocomplete="email"
					{...loginWithEmail.fields.email.as('email')}
				/>
			</label>
			{#each loginWithEmail.fields.allIssues() ?? [] as issue (issue.message)}
				<p class="text-sm text-red-600">{issue.message}</p>
			{/each}
			<button type="submit" class="bg-primary">Submit</button>
		</fieldset>
	</form>
</main>
