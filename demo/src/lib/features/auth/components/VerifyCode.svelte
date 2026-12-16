<script lang="ts">
	import { verifyCode } from '../auth.remote.ts';
</script>

<main class="flex min-h-screen items-center justify-center">
	<form {...verifyCode}>
		<fieldset class="flex flex-col gap-4" disabled={verifyCode.pending > 0}>
			<label class="text-sm">
				One Time Password
				<input
					class="block border p-1"
					placeholder="000000"
					autocomplete="one-time-code"
					inputmode="numeric"
					pattern={"[0-9]{6}"}
					maxlength="6"
					{...verifyCode.fields._code.as('text')}
				/>
			</label>
			{#each verifyCode.fields.allIssues() ?? [] as issue (issue.message)}
				<p class="text-sm text-red-600">{issue.message}</p>
			{/each}
			<button type="submit" class="bg-primary">Submit</button>
		</fieldset>
	</form>
</main>
