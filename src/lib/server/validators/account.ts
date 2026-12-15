import { z } from 'zod';
import { formBoolean, requiredText } from './common';

export const renamePasskeySchema = z.object({
	nickname: requiredText('Passkey 名称', 1, 60)
});

export const anonymizeAccountSchema = z.object({
	handleConfirmation: requiredText('账户确认', 1, 64),
	understand: z.preprocess(formBoolean, z.boolean()).refine((value) => value, {
		message: '请确认你了解注销后不可恢复'
	})
});
