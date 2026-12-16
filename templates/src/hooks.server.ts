import { sequence, type Handle } from "@sveltejs/kit/hooks";
import { authenticate } from "#lib/features/auth/server/index.ts";

const handleAuth: Handle = async ({ event, resolve }: Readonly<Parameters<Handle>[0]>) => {
  event.locals.user = await authenticate(event.cookies);
  return resolve(event);
};

export const handle = sequence(handleAuth);
