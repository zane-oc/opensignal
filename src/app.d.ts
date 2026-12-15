// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { AuthActor } from './lib/server/auth/policy';

declare global {
	namespace App {
		interface Locals {
			user: AuthActor | null;
			sessionId: string | null;
			credentialRecordId: string | null;
		}
	}
}

export {};
