<script lang="ts">
	import { deleteSession, getAllSessions, getUserOrLogin, signOut } from '../auth.remote.ts';

	const sessions = $derived(await getAllSessions());
	const user = $derived(await getUserOrLogin());
</script>

<main class="mx-auto max-w-3xl *:mt-8">
	<section>
		<h1 class="text-4xl">Profile</h1>
		{#each Object.entries(user) as [key, value] (key)}
			<p>
				<strong>{key}:</strong>
				{value}
			</p>
		{/each}
	</section>
	<section>
		<h2 class="text-2xl">Sessions</h2>
		<ul>
			{#each sessions as session (session.id)}
				<li class="flex">
					{session.userAgent} - {session.issuedAt.toUTCString()}
					{#if session.id === user.sessionId}
						<strong>(current)</strong>
					{:else}
						{@const revoke = deleteSession.for(session.id)}
						<form {...revoke}>
							<input {...revoke.fields.sessionId.as('number')} value={session.id} hidden />
							<button type="submit" aria-label="Revoke session">❌</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
	<form {...signOut}><button type="submit">Sign out</button></form>
</main>
