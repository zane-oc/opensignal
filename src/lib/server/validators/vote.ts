import { z } from 'zod';
import { VOTE_STANCES } from '../db/schema';
import { optionalText } from './common';

export const voteSchema = z.object({
	stance: z.enum(VOTE_STANCES, { error: '投票立场不合法' }),
	reason: optionalText(280)
});
