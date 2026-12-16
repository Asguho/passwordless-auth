<script lang="ts">
	import { verifyOTPForm } from '../auth.remote.ts';
</script>

<main class="flex min-h-screen items-center justify-center">
	<form {...verifyOTPForm}>
		<fieldset class="flex flex-col gap-4" disabled={verifyOTPForm.pending > 0}>
			<label class="text-sm">
				One Time Password
				<input
					class="block border p-1"
					placeholder="000000"
					autocomplete="one-time-code"
					inputmode="numeric"
					pattern={"[0-9]{6}"}
					maxlength="6"
					{...verifyOTPForm.fields._code.as('text')}
				/>
			</label>
			{#each verifyOTPForm.fields.allIssues() ?? [] as issue (issue.message)}
				<p class="text-sm text-red-600">{issue.message}</p>
			{/each}
			<button type="submit" class="bg-primary">Submit</button>
		</fieldset>
	</form>
</main>
